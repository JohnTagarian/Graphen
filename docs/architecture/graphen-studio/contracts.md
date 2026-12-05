# Graphen Studio — Contracts

Date: 2026-12-05 · Status: Draft private API v1 / additive SDK proposals · Source: `0286018`.

Contracts คือข้อมูลและพฤติกรรมที่ UI, API, worker และ SDK ต้องเข้าใจตรงกัน เอกสารนี้เป็นเจ้าของ contract ของ Studio; existing SDK model definitions remain authoritative for SDK records. [HLD](hld.md) owns component boundaries; [LLD](lld.md) owns algorithms/storage.

## K-01 — Common HTTP/session/error contract

Producer: FastAPI. Consumer: same-origin React UI. Owner: Studio API.

- Base `/api/v1`; JSON UTF-8; unknown fields rejected. All times UTC ISO-8601; offsets are Unicode code points; durations integer milliseconds; sizes integer bytes. UUIDs server-generated except UI idempotency keys. SDK document/version strings remain NFC nonblank strings, not URLs or filesystem paths.
- Lists return `{items: [...], limit: int, offset: int}`, defaults 50/0, limit 1..100. Stable ordering: operational rows `(created_at DESC,id ASC)`, SDK catalogs by domain ID ascending. No assumed chronological order for version/snapshot IDs.
- `GET /session` validates Host and `Sec-Fetch-Site` when present, rejects cross-origin bootstrap, creates installation-local HttpOnly `SameSite=Strict` cookie and returns `{csrf_token}` with `Cache-Control:no-store`. Cookies are HTTP local-session credentials, not enterprise identity; no `Secure` cookie requirement on loopback HTTP. Every state-changing request requires exact Origin and CSRF token. Read APIs require cookie; downloads require same-origin fetch. No wildcard CORS.
- `Idempotency-Key: UUID` required for job submissions; browser retains unacknowledged key in session storage, never secrets. Same key+canonical payload returns original 202/job; changed payload 409. Deliberate retry uses a new key and `retry_of`.
- Error shape `{error:{code:string,message:string,retryable:bool,job_id:string|null,details:object}}`; sanitized structured details only, no provider raw response, key, path or traceback.
- HTTP map: 400 malformed, 401 session absent, 403 origin/CSRF, 404 unknown, 409 state/config/version/revision conflict or not configured, 413 input budget, 415 format, 422 validation, 429 queue capacity, 503 backend unavailable. Domain failures after 202 live in job/result, not a retrospective HTTP error.
- API keys never returned/stored in query/result JSON/browser persistent state; original/model text rendered escaped; no arbitrary host-path input. Only opaque UUID paths for Studio resources; SDK IDs travel as JSON bodies/query parameters to avoid slash/Unicode route ambiguity.

## K-02 — Status and immutable settings candidates

Producer/owner: configuration service; consumers API/worker/UI.

`GET /status` → `{workspace_id:string, name:string, setup_state:'new'|'configured'|'initializing'|'ready'|'degraded', active_generation:string|null, embedding_pinned:bool, worker_alive:bool, active_job_id:string|null, checks:[{name:'database'|'plugins'|'indexes'|'embedding'|'provider',state:'unknown'|'checking'|'ready'|'error',checked_at:string|null,message:string|null}]}`. Ready check timestamps can be stale; state reflects observed capability, not guaranteed future request success. Status never calls Engine.setup before explicit initialization.

`POST /settings/candidates` synchronous body:

```json
{
  "name": "HR workspace",
  "embedding": {"model":"BAAI/bge-base-en-v1.5","revision":"a5beb1e3e68b9ab74eb54cfd186867f64f240e1a","dimension":768,"normalize":true,"device":"cpu"},
  "llm": {"provider":"openrouter","model":"USER_MODEL_ID","base_url":"https://openrouter.ai/api/v1","api_key":"write-only-input"}
}
```

Returns 201 `{candidate_id, embedding, llm:{provider,model,base_url,key_configured},name}`; LLM nullable for chunk-only use of an already imported corpus. CPU only in Studio this Sprint. Model/revision strict nonblank, dimension 1..4096, provider one of SDK-supported providers; OpenRouter base URL defaults as shown. Reject credentials embedded in base URL. Existing key retained only when `reuse_key_from_generation` explicitly supplied instead of `api_key`; mutually exclusive. A candidate stores no plaintext key in SQLite. Request validation/payload hashing uses an installation-keyed HMAC of key input when required, never logs raw body.

Candidate creation and subsequent setup submissions require no queued/running job in the same SQLite transaction; concurrent submissions/config edits serialize. Reject embedding change after pin. `POST /provider-tests` `{candidate_id}` → K-03 job; explicitly small provider request (potential cost), no SDK schema init. `POST /setup` `{candidate_id}` → setup job: embedding validation → pin → SDK setup → promote candidate. Provider test success is shown independently; failed test blocks first-use setup confirmation unless user explicitly chooses chunk-only configuration. Later settings updates use the same setup/promote operation, preserving embedding pin.

Failure before pin does not lock embedding; failure after pin preserves it conservatively. Candidate rejected/failed never replaces active config. User retries same candidate after fixing transient failure; changing immutable model identity requires a new installation after pin. No in-GUI database-password edit/reset.

## K-03 — Job submission/polling

Producer/owner: SQLite job service. Consumer: API, worker, UI.

All long operations return 202 `{job_id:UUID,state:'queued',poll_url:'/api/v1/jobs/<id>'}` only after input references+job commit. Queue limit 20 excludes running/terminal rows. Whole-job submission is atomic with idempotency reservation and generation check.

`GET /jobs` and `GET /jobs/{id}` use:

```text
Job {
  id: UUID, kind: prepare|provider_test|setup|ingest|activate|query|question_set_write|report|capture_snapshot,
  state: queued|running|completed|failed|interrupted,
  stage: string, config_generation: UUID|null,
  created_at: UTC, started_at: UTC|null, finished_at: UTC|null,
  result_ref: {kind:string,id:string}|null, report_id: string|null,
  error: K-01 error|null, retry_of: UUID|null
}
```

Only prepare jobs can use null generation. Setup/provider jobs refer to candidate generation; other jobs pin active generation. Worker executes one FIFO job (by SQLite enqueue sequence), updates stage before side effects. Browser polls every 2 seconds while visible and active; stop terminal polling, refetch on focus/reconnect. No WebSocket/SSE contract.

`GET /jobs/{id}/result` reads saved ingestion/activation/capture-snapshot/question-set-write JSON when the job has a corresponding committed result reference; it never reruns an operation. Unknown or unavailable result is 404. Preparations, query executions and reports retain their dedicated read endpoints. Failed ingestion may still have a readable result.

`GET /jobs/{id}/recovery` returns `{observed_at,domain_state:string,can_confirm_domain_success:bool,retry_action:string|null,message}` for interrupted jobs, using operation-specific LLD reconciliation. It observes domain state without changing the original job's execution outcome. Unknown/ambiguous outcomes remain explicitly unknown.

Completed means operation-specific success, not generic SDK call return: failed ingestion or partial/failed report maps to job `failed` with retained result; report semantic uncertainty can coexist with completed. No percentage unless computed from committed report items. On startup both queued/running prior-process jobs become interrupted, paid execution never replayed. Worker-only death follows same policy before restart. Retry routes are operation submissions with new key+`retry_of`; validation follows normal rules.

## K-04 — Upload, preparation and import

`POST /uploads` multipart single `file` → 201 `{upload_id:UUID,name:string,size:int,sha256:hex}` after bounded streaming and atomic file move; no LLM call. Suffix allowlist TXT/MD/PDF plus content validation. Filename display-only. Max 20 MiB (20*1024*1024 bytes). Stream overflow deletes temp file, returns 413.

`POST /uploads/{id}/prepare` `{chunk_size:int=1200,overlap:int=150}` → prepare job. Bounds size 200..4000 code points, overlap 0..min(500,size-1). Parsed text budget 5,000,000 code points, PDF <=200 pages, chunks <=1000; exceed → failed preparation, no truncation. UTF-8 BOM accepted/removed, other invalid UTF-8 rejected. Encrypted PDF unsupported; all-empty text extraction fails. Mixed empty/nonempty pages require warning acknowledgement.

`GET /preparations/{manifest_id}` returns `{manifest_id,upload_id,parser_version,chunker_version,chunk_count,warnings:[{id,code,page_number?,message}],config:{chunk_size,overlap}}`; `GET /preparations/{id}/chunks?limit&offset` returns `PreparedChunk {input_index:int>=0,text:string,page_number:int>=1|null,source_start:int>=0,source_end:int>start}`. Half-open offsets refer to saved normalized page text (TXT/MD one logical page, page_number null). Manifests are upload-scoped: immutable upload_id/original_name participate in identity along with bytes/text/parser/config. Reprepare the same upload and parameters reuses its manifest; distinct uploads retain distinct original-file provenance even with identical bytes.

`POST /imports` `{manifest_id,document_id:string,version:string,config_generation:UUID,acknowledged_warning_ids:[string]}` → ingestion job. Every blocking warning acknowledged; generation must equal active. Exact saved text order/source payload plus SDK pipeline identity comprise immutable import. Record the SDK manifest identity before execution using additive K-09 public helper; use it for crash reconciliation. Import binding records initial_generation for audit; each retry job independently pins a compatible active generation. Recompute SDK manifest using that generation: equality permits retry after key-only rotation; changed pipeline/source/text/embedding identity returns 409 and requires a new version. Never require retry generation UUID to equal initial_generation. Ingest report saved in job result. Ready is not current; failure preserves previous current. Changed immutable binding never overwrites the domain version.

## K-05 — Catalog, activation and snapshot capture

`GET /documents`, `GET /document-versions?document_id=<encoded-string>`, `GET /snapshots` return SDK K-09 records. Gate before setup: 409 `WORKSPACE_NOT_CONFIGURED`, without implicitly invoking Engine.setup. Ready-state calls may perform normal SDK capability checks; read timeouts are sanitized 503.

`POST /activations` `{document_id,version,expected_current:string|null}` → activation job; expected_current required, null explicitly means no current. Result is exact SDK ActivationReceipt. 409 conflict means refresh selection/reconfirm; never retry with a newer expected value automatically. Snapshot list order is lexical; Studio may label snapshots using known activation context, not invented timestamps.

`POST /snapshots` `{label?:string}` → capture_snapshot job; worker calls Engine.snapshot and stores optional Studio label; result exact CorpusSnapshot. Used when current needs to become a persisted selectable before/after snapshot. Nonexistent/incomplete versions fail via typed SDK errors; no fallback.

## K-06 — Queries and evidence

`POST /queries` `{question:string,tool:'graph'|'vector'='graph',output:'chunks'|'answer'='answer',top_k:int=5,snapshot_id:string|null=null}` → job. Agent fixed none in GUI. Question trimmed and nonblank, maximum 20,000 code points. top_k 1..min(100,SDK max). Missing/null snapshot means capture current at worker start; result displays it explicitly. Explicit snapshot is validated and passed unchanged.

Worker persists one `QueryExecution {id:UUID,job_id,config_generation,snapshot_id,elapsed_ms,result:RetrievalResult}`. Elapsed measured with monotonic clock across snapshot resolution+SDK query, excludes queue waiting, includes retrieval/answer overhead; no pure-retrieval latency label. `GET /queries[/{id}]` reads saved rows, never reruns. RetrievalResult fields and nested EvidenceSource are existing SDK models, serialized with JSON enum values. No evidence is valid completed data; provider/backend errors fail job.

`GET /queries/{id}/source?chunk_id=...&occurrence_id=...` returns the saved text/source plus optional verified upload/page/offset mapping (LLD EvidenceView); missing returned occurrence is 404. It never queries by similarity or reruns retrieval.

UI resolves citations only against that saved result's chunk IDs. Source resolution uses `document_id,version,input_index` and SDK source JSON. Page/file maps only when Studio recognizes a corresponding immutable manifest and source hash. No page or source inferred from vector similarity/rank. `GET /uploads/{id}/original` is same-origin attachment; missing file 404 does not remove result text. No exposed HTML or embedded PDF viewer.

## K-07 — Question sets and reports

`POST /question-sets` `{id,name,questions:[{id,text}],options:{tool,agent:'none',top_k}}`; `PUT /question-sets` same plus `expected_revision:int>=1`; both return write job. `GET /question-sets?limit&offset`, `GET /question-set?id=...&revision?` return SDK revisions. max 100 questions, unique nonblank IDs, text max 20,000 code points. Unsupported external Agent options shown read-only, not silently converted. SDK outside Studio retains its own limits.

`POST /reports` `{question_set_id,question_set_revision:int>=1,before_snapshot:string,after_snapshot:string}` → report job, all references explicit. No latest/current sentinel; UI loads selected revision/snapshots before submit. Worker verifies existence/readiness before paid work; uses exact pinned revision. `GET /reports[/{id}]` uses SDK summaries/full report; result state remains SDK running/complete/partial/failed. Job result ref/report ID independent of state.

K-09 early callback stores report ID so UI can read committed items during execution. UI counts are SDK counters, progress is `len(items)/len(questions)` only after known persisted report. Show each evidence/ranking/text/availability/semantic flag, `uncertain`, execution errors, and before/after independently. No auto resume or notification. A retry is fresh report/expenditure; interruption may leave SDK state running with Studio job interrupted.

## K-08 — Developer/config downloads

Explicit endpoints `GET /developer/config` and `POST /developer/database-secret` (CSRF required) stream noncached attachment(s). Config contains correct host Bolt mapping/workspace identity/embedding identity, a relative secrets_file path and provider model/base URL but no key. Example calls Engine.query with a known chosen snapshot. Separate secret filename is `graphen.env`, matching exported `secrets_file` (avoids browser removal of a leading dot). Separate secret download contains only the generated Neo4j credential reference/value; user adds LLM key locally. No normal read API returns secrets.

Host config differs intentionally from container config in URI and filesystem paths. `POST /developer/database-secret` is a user-triggered export, not password rotation. Reusing core SDK CLI Docker lifecycle against this config is not supported; Studio Compose owns containers. Only Engine use is demonstrated.

## K-09 — SDK additive boundary

Owner: Graphen SDK. Consumers: Studio adapter and independent SDK Devs. Existing signatures/behavior remain unchanged except optional keyword additions.

```python
def list_documents(self, *, limit: int = 50, offset: int = 0) -> list[DocumentSummary]: ...
def list_document_versions(self, document_id: str, *, limit: int = 50, offset: int = 0) -> list[DocumentVersionRecord]: ...
def get_document_version(self, document_id: str, version: str) -> DocumentVersionRecord: ...
def list_snapshots(self, *, limit: int = 50, offset: int = 0) -> list[CorpusSnapshot]: ...
def document_manifest_id(self, *, document_id: str, version: str, chunks: list[str], source: dict | None = None) -> str: ...
def impact_report(self, *, question_set_id, before_snapshot, after_snapshot,
                  question_set_revision=None, on_created: Callable[[str], None] | None = None): ...
```

`DocumentSummary` frozen/extra-forbid `{document_id:str,current_version:str|null}`. Catalog bounds reuse SDK 1..1000 limit/nonnegative offset checks; deterministic document/version/snapshot lexical ordering. Unknown document for version listing raises VersionNotFound; known document with no versions returns empty list if such a state exists. get/unknown snapshot preserve typed errors. Catalogs may setup normally but cannot alter corpus/current.

`document_manifest_id` is pure (no DB/model/network): same validation/NFC/canonical JSON/LLM config+embedding fingerprint logic as default ingest_document; return exactly the ID ingestion would reserve. Refactor shared identity calculation rather than duplicate it. Custom extractor identity parameterization is not exposed by this helper initially; default extractor only, explicitly error for unsupported custom modes. Does not promise a particular hash string algorithm beyond matching same-version ingestion. No schema migration.

`on_created` invoked once per report call after create_report commits and before any question execution. Callback exceptions propagate as new `ReportObserverError(report_id,message)` carrying report ID, no question runs, report remains readable running. Default None preserves prior execution. SQLite/Neo4j no distributed transaction; orphan report between creation and callback remains possible and visible in SDK catalog. Existing ReportPersistenceError behavior unchanged.

Studio restart reconciliation compares exact SDK manifest with helper-computed expected manifest. Never equate ready versions based only on name/status/chunk count. Source JSON remains version-wide, not per-call chunk metadata. Source contains a compact prepared_manifest_id reference; page locations are stored once in that immutable Studio manifest and resolved by input_index. They are not duplicated into every SDK occurrence.

## Recovery clarifications — final review, 2026-12-06

- K-02 `GET /settings` additionally returns `recovery_candidate` when no active generation exists: public candidate ID/settings + `provider_tested`. It selects the newest candidate compatible with the actual embedding pin; keys remain server-side. The GUI restores its fields and allows explicit provider/setup retry without resetting the pin.
- K-03 identical job retries compare against the original frozen generation when the route derives generation from active settings. Explicit client generation inputs retain their normal conflict rules. New-job validation still runs under the transaction before enqueue.
- K-03 `GET /submissions/{Idempotency-Key UUID}` returns the original JobRef or 404, without executing work. Browser pending records retain the original nonsecret job request/key; changed input is blocked until accepted work is resolved or the original request is explicitly retried. A definitive pre-enqueue 4xx rejection clears the pending entry; ambiguous transport/5xx does not. The browser serializes session bootstrap and refreshes a stale session/CSRF token once after a definitive security rejection, preserving the same job key.
- K-04 `GET /preparations?limit&offset` returns saved preview summaries `{manifest_id,upload_id,name,size,chunk_count,created_at}`. Reading one preparation also returns display name/size, with private file paths excluded. Documents can reopen the exact original preparation and preserve document/version draft identifiers across navigation; key correction does not require a new upload.
