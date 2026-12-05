# Graphen Studio — LLD

**Implementation update — 2026-12-06:** ผู้ใช้อนุญาตให้ Implement ตาม Sprint 2 plan แล้ว สถานะ draft/proposed ด้านล่างเก็บเป็นประวัติรอบออกแบบ ผล runtime/ขอบเขต alpha ปัจจุบันดู [validation](../../sprint-02-validation.md) และ [test evidence](../../evidence/sprint-02/README.md).

Date: 2026-12-05 · Status: Draft · Inspected SDK source: `0286018`.

LLD (Low-Level Design) กำหนด module, interface, state, algorithm และการรับมือข้อผิดพลาดภายในส่วนประกอบ [Contracts](contracts.md) owns observable boundary behavior; [HLD](hld.md) owns deployment/data ownership. Code shapes below are design pseudocode, not source implementation.

Visual companion: [Drawdy — Graphen Studio HLD/LLD](https://drawdy.io/?canvas=6b040960c301bb4a4b060eff), frames 03 (Class diagram) and 04 (Activity diagram). Proposed class names refine the module responsibilities below; SDK class/field names refer to existing records. See [Diagram guide](diagrams.md).

## 1. Module responsibilities and dependency direction

| Proposed path | Responsibility / contracts |
|---|---|
| `studio/frontend/src/features/{setup,documents,activity,playground,impact,developer}/` | Typed API client, form state, job polling and rendering; K-01..08 |
| `src/graphen_studio/api/` | FastAPI routing/session/schema/error handling; no blocking SDK calls on event loop |
| `src/graphen_studio/configuration.py` | Immutable candidate generation, write-only keys, pin/promotion; K-02 |
| `src/graphen_studio/storage.py` | SQLite transactions/schema version, bounded file storage, repositories |
| `src/graphen_studio/documents.py` | Upload/parse/normalize/chunk/prepare manifest; K-04 |
| `src/graphen_studio/jobs.py` | Enqueue/idempotency/claim/terminal state; K-03 |
| `src/graphen_studio/worker.py` | Sequential dispatch, SDK Engine cache, reconciliation, shutdown |
| `src/graphen_studio/sdk_adapter.py` | Public SDK calls/typed error conversion/provenance resolution; K-05..09 |
| `src/graphen_sdk/versioning/catalog.py` | New catalog APIs inside SDK; no Studio import |
| `src/graphen_sdk/versioning/ingestion.py` + identity helpers | Extract shared default-ingestion validation/identity for pure manifest helper |
| SDK `engine.py`, `versioning/models.py`, `impact/runner.py` + error models | Additive public wrappers, DocumentSummary, report callback; K-09 |
| `deployment/studio/`, `studio.compose.yaml`, optional dependency extra | Multi-stage frontend/Python image, init/upstream wrapper, persistence; DC-02 |

Individual route filenames/UI components are builder choices. Module boundaries and dependency direction are shared invariants. Package export/entrypoint details must not break current `graphen` CLI or `graphen_sdk` imports.

## 2. Data structures and state ownership

SQLite schema version 1, local persistent volume only. Connections: foreign keys ON, WAL, `synchronous=FULL`, busy_timeout=5000ms; transactions short, file/provider/SDK operations outside transactions. API uses separate connections per operation. Schema mismatch/newer schema fails startup with actionable error, never reset. Implement migration version table for future changes; Sprint 2 starts with a new Studio database.

| Table | Keys and required fields |
|---|---|
| `installation` | singleton=1, workspace_id unique, name, active_generation nullable FK, pinned_embedding_fingerprint nullable, setup_state, bootstrap_version |
| `config_generations` | UUID PK, created_at, state candidate/active/retired/rejected, config_relative_path, public_settings_json; no key contents |
| `uploads` | UUID PK, original_name, size, sha256, immutable relative_path, created_at |
| `prepared_manifests` | manifest hash PK, upload_id FK, parser_version, chunker_version, params_json, normalized_pages_path, chunks_path, warnings_json, chunk_count, created_at |
| `imports` | composite(document_id,version) PK, prepared_manifest_id FK, expected_sdk_manifest_id, initial_generation FK (audit only), source_json; immutable after first reservation; each execution generation belongs to its jobs row |
| `jobs` | UUID PK, enqueue_seq INTEGER UNIQUE, kind/state/stage, config_generation nullable FK, idempotency_key UNIQUE per installation, canonical_request_hash, payload_json (references only), result_ref_json, report_id nullable, error_json, retry_of FK, timestamps |
| `query_runs` | UUID PK, job_id UNIQUE FK, snapshot_id, config_generation FK, result_relative_path, elapsed_ms, created_at |
| `snapshot_labels` | snapshot_id PK, label, observed_at; label metadata never substitutes SDK snapshot contents |

Immutable files: `uploads/<uuid>/original`, `prepared/<hash>/pages.json`, `prepared/<hash>/chunks.json`, `generations/<uuid>/graphen.yaml` and `secrets.env`, `results/<job_uuid>.json`. File locations are generated under canonical installation root; reject symlink/path escape and use create-exclusive atomic staging/rename. Normal UI has no deletion/purge. Unreferenced crash temp files can be reported; cleanup is not silently part of recovery.

Store complete directory before committing its SQLite row. The SQLite active_generation is the sole active pointer (no second mutable active YAML/symlink authority). Worker loads SDKConfig from that exact generation path. Canonical non-secret request payload plus keyed digest of any input secret determines settings request hash; API body/headers containing keys must never enter generic request logging.

### Configuration state

```text
bootstrap → NEW
candidate saved → CONFIGURED (active unchanged)
setup job: validate candidate → load/verify embedding dimension → persist embedding pin
          → Engine.setup() → promote generation + READY
failed before pin → prior active/config state retained
failed after pin → DEGRADED with pin retained, retry same embedding
```

Init produces one workspace ID and Neo4j credential, plus installation token/CSRF signing key. Bootstrap writes each file with create-exclusive semantics, restrictive mode/ownership, then manifest marker last. Restart retains any existing generated identity/credential even if the marker is absent; contradictory/missing identity over populated data fails closed for manual repair, never resets DB.

Settings barrier: API `BEGIN IMMEDIATE`, check no queued/running SDK job, reserve candidate; immutable files commit before exposing candidate. Setup/provider-test submission requires idle worker/queue. Setup job itself is the only permitted writer during its pin/promotion; enqueues depending on active settings reject `SETUP_IN_PROGRESS`. Other submissions verify ready generation under same transaction. Promotion atomically retires prior active row and updates installation.active_generation; older files remain immutable for history. Changing only key contents keeps the stable SDK key-reference name; changing provider/model/base URL changes SDK extraction identity and may require a new document version for retry.

Pin before first Engine.setup attempt, because setup may write metadata before failing. This is deliberately conservative: Studio never offers embedding unlock after a partial setup. Provider tests happen before schema pin; a failed paid test can be corrected without locking embedding. Runtime readiness snapshots are persisted after observed checks and labelled with timestamp; API status does not initialize an unconfigured SDK.

## 3. Deterministic parser/chunker algorithm

Input units are logical pages: TXT/MD one page with null page_number, PDF physical pages numbered from 1. Decode UTF-8-sig (strict), normalize CRLF/CR→LF then NFC; do not trim nonblank content or rewrite Markdown. PDF parser output receives same normalization. Empty pages are retained in page map and warnings, never fabricated text. Detect over-budget content while accumulating pages; failure retains original file but no ingestable partial manifest.

Parser/chunker parameters are versioned constants plus explicit chunk_size C and overlap O from K-04. Iterate each nonblank page text T independently:

```text
start = 0
while start < len(T):
    hard_end = min(start + C, len(T))
    end = hard_end
    if hard_end < len(T):
        floor = start + max(O + 1, C // 2)
        candidates = ends of paragraph separators (two or more LF) in [floor, hard_end]
        if candidates: end = largest candidate
    chunk = T[start:end]
    if chunk.strip(): emit exact chunk with offsets [start,end)
    if end == len(T): break
    start = end - O
```

Precompute paragraph separator ends once/page and search via binary search, not regex over entire remaining page every loop. `end > start+O` ensures next start strictly increases, so no infinite loop; C bounds chunk length; no cross-page chunk; no gaps; overlap preserved in code points; whitespace-only ranges do not become invalid SDK inputs. For n page code points, k chunks and p paragraph boundaries, preprocessing is O(n), and chunk emission/lookup is O(k*C + k*log(p+1)); storage is O(n + emitted text). Paragraph boundaries can reduce the advance below C-O, so do not use fixed-window stride to predict chunk count. C/O/input/chunk limits bound this alpha workload; they are not performance measurements. Reject >1000 chunks before any SDK ingestion.

Manifest hash = SHA-256 of canonical JSON `{upload_id,original_name,upload_sha256,parser_version,chunker_version,chunk_params,pages_with_normalized_text,chunks_with_offsets}`; do not hash its own ID. Identity is scoped to one immutable upload: reprepare same upload/parameters is idempotent, but separately uploaded equal bytes preserve separate names/download references. Exact JSON canonicalization is versioned (SDK canonical_json may be reused as a stateless utility). Publish immutable manifest directory after all checks, then SQLite reference. UI preview reads those saved chunks; import never reparses the upload.

SDK source must remain compact, because current SDK copies document-wide source JSON into occurrences. Use:

```json
{"studio_upload_id":"UUID","original_name":"policy.pdf","file_sha256":"hex","prepared_manifest_id":"hash","parser_version":"pypdf-v1","chunker_version":"page-paragraph-v1"}
```

Page locations stay once in Studio's immutable manifest, indexed by `input_index`. Do not embed the whole locations array into every SDK source occurrence (quadratic metadata duplication). Evidence resolver verifies source manifest/upload hash, document/version import binding and chunk index, then returns page/offset; missing Studio mapping leaves SDK evidence text/source readable with page unavailable. Source locations never derive from artifact ID alone.

## 4. Durable queue and worker lifetime

Pseudocode interfaces:

```python
enqueue(kind, request, generation, idempotency_key, retry_of=None) -> JobRef
claim_next() -> Job | None
set_stage(job_id, stage) -> None
finish(job_id, result_ref, state, error=None) -> None
reconcile(job_id) -> RecoveryObservation
execute(job, engine_for_generation) -> OperationOutcome
```

Enqueue transaction: verify session in API; canonicalize/validate request → BEGIN IMMEDIATE → existing idempotency lookup/hash comparison → check setup/config/capacity → insert immutable input references and queued row → commit → return 202. Settings and enqueue checks use same lock to prevent race. External file refs prepared before transaction; orphan is acceptable on crash, invalid references are not.

Claim transaction: select oldest queued by enqueue_seq; compare-and-update where state=queued → running, persist started_at/stage; commit. Single installation advisory lock prevents launching a second API/supervisor against same SQLite. Worker process also holds a singleton execution lock for its lifetime. Supervisor must confirm old worker exited before marking jobs interrupted/spawning successor; never run a replacement beside an unresponsive live worker.

Worker uses one reusable Engine per active generation, closed/recreated on generation change. No DB transaction spans SDK/provider execution. API catalog endpoints run blocking SDK readers in a bounded thread pool (4 slots); status/jobs read SQLite and do not queue behind model calls. Before initialized, catalog returns K-05 gate. Slot saturation returns 503 `CATALOG_BUSY`; no FastAPI event-loop blocking. SDK retains its own DB/index/provider timeout behavior; Studio adds no false completion deadline.

SDK job flow:

```mermaid
sequenceDiagram
  participant UI
  participant API
  participant SQL as SQLite
  participant W as Worker
  participant SDK
  UI->>API: Submit + idempotency key
  API->>SQL: Commit queued job + immutable references
  API-->>UI: 202 + job ID
  W->>SQL: Atomic claim/stage
  W->>SDK: Blocking operation, frozen generation/input
  SDK-->>W: Result or typed failure
  W->>SQL: Commit result reference + terminal state
  UI->>API: Poll
  API-->>UI: Persisted state/result
```

Stage set before side effect; result file fsync/rename before terminal SQLite transaction. Prepare/query result row+job terminal update share SQLite transaction. Report callback persists report_id in its own short transaction. Per-job `OperationOutcome` separates `result_ref` from success: ingestion failed_count>0 → failed with result; report partial/failed → failed with report; no_evidence and valid semantic uncertainty remain completed.

No automatic Studio job retry; SDK/provider adapter may retain its existing request-retry behavior, so never promise exactly-once paid calls. UI button resubmission with same key is deduplicated; explicit Retry creates new operation/key.

On shutdown allow 30 seconds, stop claiming, then terminate child process if needed. On any restart, after proving no previous worker remains, mark prior queued/running rows interrupted. Require explicit requeue. Normal completed/failed rows immutable. Starting another worker never uses elapsed time alone as proof the previous process stopped.

## 5. Operation handlers and recovery

| Handler | Calls / fixed behavior | Recovery after unknown outcome |
|---|---|---|
| prepare | §3; exact immutable files, no paid calls | Reprepare creates/reuses deterministic complete manifest; never import partial files |
| setup/provider_test | K-02; provider test separate from SDK init | Keep candidate/pin; repeat explicit test/setup; no credential regeneration |
| ingest | Public pure `document_manifest_id` with job generation, reserve/compare immutable Studio binding, Engine.ingest_document with exact saved chunks/source | Read exact SDK version; ready+matching expected manifest confirms domain success; ready with different manifest is conflict; failed/ingesting same manifest may be explicitly retried after SDK lease release/expiry, including under a newer active generation whose pure SDK manifest is identical |
| activate | Engine.activate_document with exact expected_current | If receipt missing, show current observation/outcome unknown; target current alone does not reconstruct before/after receipt or prove this job succeeded |
| query | Resolve snapshot at worker start if absent; Engine.query with explicit snapshot; save result | New query run on retry; no fabricated previous answer |
| question_set_write | Create/replace with exact revision and frozen options | Refresh SDK revision/content; same content may be observed, conflicting revision requires user action; do not auto replace |
| report | Engine.impact_report(on_created=persist_id), exact revision/snapshots | If linked report exists show persisted state/items; never finalize/resume it; fresh report on explicit retry |
| capture_snapshot | Engine.snapshot, optional Studio label | Resolve current again only on explicit retry, and record a newly observed snapshot; no claim that it was the old operation's result |

Keep interrupted job historical state; `GET /jobs/{id}/recovery` returns `{observed_at,domain_state,can_confirm_domain_success,retry_action,message}` derived by adapter. A separate user acknowledgement may annotate a recovered observation; it never rewrites original execution timestamps/state. This avoids silently changing interrupted→completed after a different writer modifies current.

Import retry rule: the immutable binding's initial_generation is audit history, not a retry prerequisite. Recompute expected manifest under current active generation before enqueue and compare inside the binding-reservation transaction. Key-value rotation can change generation UUID without changing SDK identity; permit it while retaining original source/chunks. Model/provider/base-URL or other SDK identity changes that produce a different manifest require a new version. Persist stable `LLM_API_KEY` reference name across generations; key contents live only in generation secret files. Each job retains its actual generation for audit.

Report callback implementation: existing runner creates report, then executes callback inside a try block; callback failure raises ReportObserverError carrying known report ID before entering question loop. Default callback None leaves prior code path. No atomicity between Neo4j create and SQLite link; list_reports exposes any unlinked report. SDK get/list read never finalizes.

## 6. Frontend states and provenance

Navigation/features follow HLD. Shared `JobView` owns polling; route refresh reloads job ID from URL/server history, never reruns command. All mutations disable duplicate submission while waiting for acknowledgement and reuse idempotency key on transport retry. Do not preserve unsaved API key in URL/localStorage; clear after save/unmount.

Documents display three independent fields: job state, SDK version status, current badge. Activation button available only for ready version; still handle backend CAS/readiness errors. Import warning acknowledgement and cost confirmation precede submission. Settings/embedding lock reason visible instead of editable control that backend always rejects.

Playground keeps snapshot selector and saved result separate; changing scope does not alter old answer. Evidence panel reads saved run chunks. Recognize citation IDs only when present in that run; show unmatched citation text as plain text. Resolve optional page via compact source → immutable manifest mapping. Render Markdown with raw HTML disabled (or plain text for alpha); PDF delivered as download attachment only.

Impact UI has selected revision/snapshots, execution job, and SDK report as distinct objects. `running` SDK report with interrupted job explicitly says interrupted. Counters/flags are not collapsed into one Boolean; errors never become unaffected. Read persisted report while worker runs via early report_id.

## 7. Verification seams and implementation-local choices

Inject parser, clock, queue repo, SDK adapter, provider client and file root for meaningful boundary checks. Use real dedicated Neo4j for version/snapshot/report integration; deterministic external models for repeatable contracts; one separately authorized paid live pilot. Test source mapping/shared text, config pin/race, manifest retry, process restart and source-wheel consumer boundaries. [Review/handoff](review-and-handoff.md) maps each requirement to observable scenarios.

Builder can choose exact frontend component decomposition, logging formatter, dependency pins/base digests after compatibility checks, parser extraction mode within preview contract and Python function bodies. Changes to worker count, job replay, embedding/pinning, corpus authority, supported files, API retry semantics, or scope require design update first.
