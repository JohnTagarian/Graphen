# Graphen Studio Sprint 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. This user's preserved choice is **Native**, so use **superpowers:executing-plans**; do not select an execution mode again.

**Goal:** ให้ผู้ใช้เปิดเว็บ Graphen ในเครื่องด้วย Docker ตั้งค่า นำเข้าเอกสาร จัดการ versions ทดลองถาม ตรวจหลักฐาน และรัน Impact Report ได้ โดยใช้ SDK เดิมและส่งต่อ corpus ให้ Dev ใช้ได้

**Architecture:** React/TypeScript static UI served by FastAPI at one origin. One supervised Python worker executes a durable SQLite FIFO; SDK/Neo4j own RAG domain state, while Studio owns uploads/config generations/jobs/query history. Compose starts one-shot init, Studio and dedicated Neo4j with persistent volumes.

**Tech Stack:** Python 3.12 target, FastAPI/Uvicorn/Pydantic, React/TypeScript/Vite, SQLite/sqlite3 WAL, pypdf, existing Graphen SDK/Neo4j/APOC/GDS/Sentence Transformers. Proposed test tooling: pytest/httpx, Vitest + React Testing Library, Playwright; dev-only, exact compatible versions locked at implementation.

**Spec:** [Product brief](../specs/2026-12-05-graphen-studio-sprint-02-design.md), [HLD](../../architecture/graphen-studio/hld.md), [Contracts K-01..09](../../architecture/graphen-studio/contracts.md), [LLD](../../architecture/graphen-studio/lld.md), [review mapping](../../architecture/graphen-studio/review-and-handoff.md), [Drawdy](https://drawdy.io/?canvas=6b040960c301bb4a4b060eff).

**Execution authorization:** User approved implementing this plan plus retaining test reports/footage on 2026-12-06. Native execution started; design scope in this plan is authorized.

**Planning history:** Draft plan prepared on 2026-12-06 at local `main` / `0286018`, following the user's explicit request to plan implementation. All checkboxes are unexecuted. This plans the current proposed full scope; it does not silently mark every design decision Accepted or authorize implementation. Existing Native work preference is retained. No implementation, installs, tests, service startup, KB/Linear writes or commits happen as part of writing this plan.

## Global Constraints

- One operator/one new workspace/one serial SDK worker per installation; Linux Docker Engine first acceptance platform. Preserve existing SDK behavior and Python >=3.11 support; Studio runtime target is Python 3.12.
- User has Docker + Compose v2. Target start: `docker compose -f studio.compose.yaml up -d --build`; UI `http://127.0.0.1:17300`, host Bolt `127.0.0.1:17687`, internal Bolt `bolt://neo4j:7687`. Node is build-only. No Docker socket in Studio; no new host Conda/venv for ordinary use.
- Existing SDK/current embedding identity remain authoritative. Ingest does not activate; CAS expected_current required. Catalog calls before setup return 409 without calling Engine.setup.
- Queue maximum **20 queued jobs**, single executing SDK operation. API catalogs use **4** reader slots. SQLite WAL + foreign keys + synchronous FULL + busy_timeout **5000ms**; local persistent filesystem only.
- Upload maximum **20 MiB = 20*1024*1024 bytes**, PDF **200 pages**, normalized text **5,000,000 code points**, chunks **1000/import**, report questions **100**, question text **20,000 code points**. No truncation.
- Chunk defaults **1200/150**; size **200..4000**, overlap **0..min(500,size-1)**. Implement exact page-local paragraph-aware algorithm in LLD §3; manifest includes upload_id/original_name, bytes/text/parser/chunker/config.
- GUI defaults graph / agent none / answer / top_k 5; top_k **1..min(100,SDK max)**. SDK Agent modes unchanged; GUI Agent controls deferred. UTF-8 TXT/MD and text PDF only; no OCR/DOCX.
- UI English first with Unicode input. No hosted/LAN/multiuser, existing-workspace import, graph visualization/editor, deletion/GC, notifications or effective-date activation in this plan.
- Operational lists default limit **50**, offset **0**, API limit **1..100**; SDK new catalogs **1..1000**. UTC timestamps, integer ms/bytes, code-point offsets; snapshot/version labels have no chronology semantics.
- Idempotency-Key required on job submissions; UUID+payload hash same → original job, changed payload → 409. Explicit retry new key; generation may differ only if exact SDK import manifest remains identical.
- Keys write-only/server-side; session+Host/origin+CSRF protections per K-01. No raw HTML rendering, raw tracebacks/provider secrets in responses, user-controlled paths, automatic paid replay, or background key rotation.
- Jobs poll **2 seconds** while visible/active. On worker/process restart, previous queued/running → interrupted; no auto resume. Graceful stop **30 seconds** before terminate. SDK report state is independent from Studio job state.
- Existing user databases/consumer-lab untouched. Acceptance owns a separate installation; no benchmark reruns or new Graph-versus-Vector recall claim. Paid live-model pilot is an explicit later action, not part of default tests.
- Use Native execution after plan review; subagents only when execution skill calls for review. User permits only **Terra/xhigh** or **6-Luna/max** for subagents; use Terra/xhigh for final review, never Astra.

## Review Focus

1. Equal-byte files uploaded under different names must keep their own original/page provenance — Task 6 tests upload-scoped identity and Task 8 verifies returned-source mapping.
2. Worker death after Neo4j side effect but before SQLite terminal commit must not duplicate paid work or fabricate success — Tasks 5/7/9 test interruption and operation-specific recovery.
3. Correcting only an API key must allow same-version retry when SDK manifest matches, while changing model/source/text must conflict — Tasks 1/5/7 test exact identity and generation races.
4. Two tabs/settings edits/transport retries must not enqueue twice, leak a key, or initialize SDK with an unintended embedding — Tasks 3/4/5 own race/session/idempotency tests.
5. Historical result after current changes or original file becomes unavailable must remain readable, without inventing citations/pages — Tasks 8/9/10 test saved snapshot/evidence and installed host consumer boundaries.

---

## Delivery milestones and dependency order

| Milestone | Tasks | Reviewable result |
|---|---|---|
| M1 — เปิดระบบและตั้งค่า | 1–5 | One command opens GUI; configure/test provider and embedding; durable worker/status works |
| M2 — นำเข้าและ versions | 6–7 | Preview/import a file, observe outcomes, select current and inspect snapshots |
| M3 — ถามและตรวจหลักฐาน | 8 | Graph/vector question, saved result, exact source/version/page mapping |
| M4 — ใช้งาน Sprint 1 ผ่าน GUI ครบ | 9–11 | Impact Reports, SDK handoff, installed-distribution + Compose acceptance |

Tasks 1/2 are additive SDK contracts; 3 owns shared persistence types; 4 owns HTTP/UI shell and delivery; 5 owns execution/config. Tasks 6–10 are feature slices through those fixed boundaries. Task 11 proves the complete installed workflow. Execute sequentially in Native mode; shared files are not parallel-edit candidates.

## File structure and ownership

```text
src/graphen_sdk/                         existing domain engine; Tasks 1–2 only additive APIs
src/graphen_studio/
  models.py                             Studio Job/ConfigGeneration/Upload/Manifest/QueryExecution/Outcome
  storage.py                            SQLite schema + metadata repositories + bounded FileStore
  jobs.py                               atomic enqueue/claim/finish/interruption and idempotency
  bootstrap.py                          once-only installation/credentials initialization
  configuration.py                      immutable candidate/embedding pin/promotion
  worker.py                             one supervised worker and operation dispatch
  sdk_adapter.py                        Engine lifetime, public SDK calls, recovery observations
  documents.py                          parse/normalize/chunk/immutable prepared manifests
  queries.py                            snapshot-pinned query + saved-result/evidence resolution
  reports.py                            question set/report handlers + early report-ID link
  developer.py                          host config/example/explicit credential export
  api/{app,schemas,security,errors}.py   API assembly, boundary schemas, local sessions and errors
  api/routes/{status,settings,jobs,documents,catalog,queries,reports,developer}.py
  web/                                  built static assets included in Studio distribution
studio/frontend/
  package.json,package-lock.json        locked frontend + dev-only tests
  src/{App,api,JobView}.tsx/.ts          navigation, typed client and persistent job polling
  src/features/{setup,documents,activity,playground,impact,developer}/
  tests/e2e/                            browser acceptance, no production "test mode" endpoint
deployment/studio/{Dockerfile,neo4j-entrypoint.sh}
studio.compose.yaml                    target one-command delivery and isolated volumes
tests/studio/                          offline Python storage/API/worker/parser tests and fixtures
tests/integration/test_studio_*.py      reuse existing disposable Neo4j fixture in this directory
docs/studio-quickstart.md               startup → first answer → report / failure recovery
docs/sprint-02-validation.md            actual commands/evidence written only during execution
```

Exact route/schema shapes come from K-01..09; route files use those contracts, not an independently invented API. New files are created by their owning task. Feature UI can use `index.tsx` plus colocated tests; avoid per-field micro-files. Shared Pydantic model definitions live in Task 3 models; API-specific request models in Task 4 schemas. `tests/studio/conftest.py` provides tmp-root/repo and in-process API/adapter fixtures as each owning task introduces them.

Path abbreviations in task file lists: `api/` means `src/graphen_studio/api/`; `versioning/`, `impact/`, `engine.py` and SDK `__init__.py` mean paths under `src/graphen_sdk/`. Feature UI tests are `studio/frontend/src/features/<feature>/index.test.tsx`, plus `playground/EvidencePanel.test.tsx`. Shell files are `studio/frontend/src/App.tsx`, `src/api.ts`, `src/JobView.tsx`; frontend configs are `vite.config.ts`, `tsconfig.json`, `vitest.config.ts` in `studio/frontend/`.

### Task 1: Add SDK document/snapshot catalog and exact manifest helper

**Depends:** existing SDK. **Owns:** R-03/R-09, K-09, DC-05.

**Files:** Create `src/graphen_sdk/versioning/catalog.py`, `tests/test_versioning_catalog.py`, `tests/integration/test_versioning_catalog.py`. Modify `versioning/ingestion.py`, `versioning/models.py`, `engine.py`, SDK `__init__.py`.

**Interfaces:** Produce frozen `DocumentSummary(document_id:str,current_version:str|None)`; Engine `list_documents(*,limit=50,offset=0)`, `list_document_versions(document_id,*,limit=50,offset=0)`, `get_document_version(document_id,version)`, `list_snapshots(*,limit=50,offset=0)` and pure `document_manifest_id(*,document_id,version,chunks,source=None)->str`, exactly K-09.

- [x] **Step 1 — Write failing tests:** `test_catalog_pagination_and_lexical_order` asserts limit bounds 1..1000, stable order and no changed current; `test_manifest_helper_is_pure_and_matches_default_ingest` asserts helper opens no driver/model and equals actual reserved manifest. Add NFC/JSON canonicalization and source/model/key-only-change cases.

```python
assert helper_id == report.version_record.manifest_id
assert key_only_rotation_id == helper_id
assert changed_model_id != helper_id
```

- [x] **Step 2 — Run Red:** `PYTHONPATH=src python -m pytest tests/test_versioning_catalog.py -q`; expected failure for absent API/behavior, not unrelated fixture/dependency failure.
- [x] **Step 3 — Implement:** share input normalization/default extraction identity calculation with current ingestion; preserve custom-extractor ingest path unchanged. Parameterized catalog Cypher inside SDK; unknown document raises VersionNotFound. Do not add schema migration or Studio imports. For equality integration, monkeypatch default extractor/embedder constructors with existing PumpExtractor/TinyEmbedder, rather than passing a custom extraction_identity (which intentionally has different identity).
- [x] **Step 4 — Verify:** unit file plus `PYTHONPATH=src:tests/integration python -m pytest tests/integration/test_versioning_catalog.py --run-neo4j -q`; expect matching identities and catalogs over real test-owned Neo4j. Existing ingestion/version activation tests remain passing.
- [x] **Step 5 — Commit:** stage only Task 1 files; `feat: expose versioned corpus catalogs and manifest identity`. Done: Studio can inspect corpus and compare an import identity without paid calls.

### Task 2: Expose report ID immediately after durable creation

**Depends:** existing report runner (Task 1 not required semantically). **Owns:** R-07/R-09, K-09.

**Files:** Modify `src/graphen_sdk/engine.py`, `impact/runner.py`, `impact/models.py`, SDK `__init__.py`; extend `tests/test_impact_runner.py`, `tests/integration/test_impact_reports.py`.

**Interfaces:** Add keyword `on_created:Callable[[str],None]|None=None`; export `ReportObserverError(report_id:str,message:str)`. Keep existing ReportPersistenceError and default behavior.

- [x] **Step 1 — Write failing tests:** `test_on_created_runs_after_commit_before_queries` reads the report in callback and observes zero items; `test_observer_failure_preserves_report_and_runs_no_questions` raises callback error and checks readable running report / returned ID / no query calls. Existing callback=None lifecycle unchanged.
- [x] **Step 2 — Run Red:** `PYTHONPATH=src python -m pytest tests/test_impact_runner.py -q`; expected missing optional callback contract.
- [x] **Step 3 — Implement:** callback exactly once after create_report commits, before loop; catch observer exception into typed ReportObserverError carrying committed ID. Do not finalize, replay or swallow callback failure.
- [x] **Step 4 — Verify:** `PYTHONPATH=src:tests/integration python -m pytest tests/integration/test_impact_reports.py --run-neo4j -q`; expect both callback ordering/failure and existing pinning/checkpoint semantics to pass.
- [x] **Step 5 — Commit:** `feat: expose durable impact execution creation callback`. Done: a caller can link a running report without waiting for completion.

### Task 3: Build durable Studio storage and atomic FIFO jobs

**Depends:** none of the new GUI. **Owns:** R-04, K-03, LLD §2/4.

**Files:** Create `src/graphen_studio/{__init__,models,storage,jobs}.py`, `tests/studio/{conftest,test_storage,test_jobs}.py`.

**Interfaces:** `StudioStore(root:Path)` initializes schema v1/FileStore; provides metadata repositories and JobRepository. Shared frozen types: Installation, Upload, PreparedChunk, PreparedManifest, ImportBinding, ConfigGeneration, Job, JobRef, ResultRef, QueryExecution, OperationOutcome, RecoveryObservation (field names/types from K-02..06/LLD; ResultRef is `{kind:str,id:str}`). `JobService(store).enqueue(kind,request,generation,idempotency_key,retry_of=None)->JobRef`; repo `claim_next()->Job|None`, `set_stage(job_id,stage)`, `finish(job_id,result_ref,state,error=None)`, `interrupt_pending()->int`, `get(job_id)->Job`, `count_pending()->int`. Typed StudioError carries K-01 code/status/retryable/details. Terminal times UTC; elapsed uses separate monotonic timer later.

- [x] **Step 1 — Write failing tests:** `test_two_connections_same_key_enqueue_one_job`, `test_same_key_changed_payload_conflicts`, `test_queue_rejects_21st_pending`, `test_claim_is_fifo_and_exclusive`, `test_restart_preserves_terminal_and_interrupts_pending`, `test_unknown_schema_never_resets_data`. Use real temp SQLite and two connections/processes, not a mocked transaction.

```python
assert first.job_id == transport_retry.job_id
assert repo.count_pending() == 20
assert reopened.get(job_id).state == "interrupted"
```

- [x] **Step 2 — Run Red:** `PYTHONPATH=src python -m pytest tests/studio/test_storage.py tests/studio/test_jobs.py -q`; expected absent repositories/behavior.
- [x] **Step 3 — Implement:** WAL/foreign keys/FULL/5000ms; BEGIN IMMEDIATE for enqueue+capacity+generation barriers; unique key/hash and enqueue sequence; complete files before referenced rows; immutable import binding with initial_generation audit only. No transaction spans future SDK calls. File paths generated/canonical-root safe; unknown schema refuses startup.
- [x] **Step 4 — Verify:** same two test files; expect no duplicate claim, no overwritten rows/credentials, truthful interruption. Inspect persisted DB with reopened process; no network needed.
- [x] **Step 5 — Commit:** `feat: persist studio metadata and serial jobs`. Done: queue/storage behavior survives process restart independently of the GUI.

### Task 4: Deliver one-command startup, local API boundary and UI shell

**Depends:** Task 3. **Owns:** R-01/R-04, K-01/03, DC-02/03/08.

**Files:** Create `src/graphen_studio/bootstrap.py`, `api/{__init__,app,schemas,security,errors}.py`, `api/routes/{status,jobs}.py`, `deployment/studio/{Dockerfile,neo4j-entrypoint.sh}`, `studio.compose.yaml`; frontend `package.json`, lockfile, `index.html`, Vite/TypeScript/Vitest configs, `src/{App,api,JobView}.tsx/.ts`; tests `tests/studio/{test_bootstrap,test_api_boundary}.py`, `studio/frontend/src/JobView.test.tsx`. Modify `pyproject.toml` and `.gitignore` for optional Studio/test extras, static package data and frontend generated files.

**Interfaces:** `bootstrap(root:Path)->Installation` idempotent; `create_app(root:Path,*,adapter_factory:Callable|None=None)->FastAPI` is internal Python test seam (not an HTTP test switch). `GET /session`, `/status`, `/jobs[/{id}]` implement K-01/03. Frontend `api.request<T>(path,options)->Promise<T>` handles session/CSRF/errors; `JobView({jobId:string})` polls without resubmitting. Setup route can initially show unconfigured status; worker_alive false until Task 5 adds supervisor.

- [x] **Step 1 — Write failing tests:** `test_bootstrap_twice_preserves_id_password_and_data`, `test_interrupted_init_reuses_existing_identity`, `test_cross_origin_write_and_missing_csrf_rejected`, `JobView refresh reads stored job, polls every 2000ms, stops on terminal`. Declare/install required test tooling only inside dedicated dev/test image; dependency/import failure is not accepted as Red.
- [x] **Step 2 — Run Red:** `PYTHONPATH=src python -m pytest tests/studio/test_bootstrap.py tests/studio/test_api_boundary.py -q`; frontend `npm --prefix studio/frontend run test:unit -- --run src/JobView.test.tsx`. Expected unmet API/session/bootstrap behavior.
- [x] **Step 3 — Implement:** optional dependencies and compatible lockfiles; npm scripts `build` (typecheck+Vite build), `test:unit` (Vitest), `test:e2e` (Playwright later). Multi-stage build copies static assets into `graphen_studio/web`; runtime serves them with same-origin API. Init commits marker last, never rotates auth. Verify pinned Neo4j upstream entrypoint before writing wrapper. Compose publishes only loopback UI/Bolt, stable project/ports/volumes, no socket. Unknown API routes return JSON 404 instead of SPA HTML. Sanitize validation errors (including Pydantic input values) so api_key never echoes. UI shell supplies navigation and clear unconfigured/degraded view.
- [x] **Step 4 — Verify:** unit/UI tests + `npm --prefix studio/frontend run build`; run target Compose against dedicated test project/ports and assert browser shell available while DB warms up, two restarts preserve identity, no host Python/Node install needed. Only test-owned volumes can be reset; test image tooling installs are separate from user's Conda env.
- [x] **Step 5 — Commit:** `feat: launch local studio shell with isolated docker workspace`. Done: M1 startup path is observable, with truthful status and safe local API.

### Task 5: Add supervised execution and Setup workflow

**Depends:** 1–4. **Owns:** R-01/R-04, K-02/03, DC-04/07.

**Files:** Create `src/graphen_studio/{configuration,worker,sdk_adapter}.py`, `api/routes/settings.py`, `studio/frontend/src/features/setup/index.tsx`; extend app/status/models; tests `tests/studio/{test_configuration,test_worker,test_setup_api}.py`, setup UI test.

**Interfaces:** `ConfigurationService(store).create_candidate(request)->ConfigGeneration`, `pin_embedding(generation_id,fingerprint)`, `promote(generation_id)`. `SDKAdapter(config:SDKConfig)` owns Engine and `close()`; `Worker(store,adapter_factory).execute(job)->OperationOutcome`, `run_loop()`, `stop(grace_seconds=30)`, `reconcile(job)->RecoveryObservation`. Dispatcher registration `register(kind,handler)` uses `handler(job,adapter)->OperationOutcome`; later tasks add handlers. Supervisor installed in API lifespan; status can read while worker blocks. Implement K-02 candidate/provider-test/setup endpoints and K-03 recovery route.

- [x] **Step 1 — Write failing tests:** `test_candidate_and_enqueue_race_freezes_one_generation`, `test_key_never_in_db_response_logs_or_validation_error`, `test_failed_provider_test_does_not_pin_schema`, `test_embedding_pinned_before_setup_failure`, `test_worker_death_interrupts_without_replay`, `test_supervisor_never_overlaps_live_worker`. Tests use tmp files/SQLite and process barriers; inject fake adapter/provider/model, no paid call.
- [x] **Step 2 — Run Red:** `PYTHONPATH=src python -m pytest tests/studio/test_configuration.py tests/studio/test_worker.py tests/studio/test_setup_api.py -q`; expected missing supervisor/config transition behavior.
- [x] **Step 3 — Implement:** candidate files mode 0600 + HMAC request digest; stable LLM_API_KEY ref; reject queue/settings races transactionally. Provider test explicit small request; embedding load/dimension validation then durable pin before SDK setup; promote only success. One child worker/Engine per generation; verify prior worker dead before recovery/restart. Use spawn-safe top-level adapter factories in process tests, not parent-only monkeypatch assumptions; no test injection exposed over HTTP. Add Setup form for provider/model/base URL/key and editable model/revision/dimension before pin; default English embedding clearly labelled. DB credentials generated, not editable. Actual capability checks shown separately with checked_at; no synthetic percentages.
- [x] **Step 4 — Verify:** offline tests and setup UI tests; dedicated real DB integration in `tests/integration/test_studio_setup.py` reuses test-owned Neo4j and model doubles, including DB auth/plugin/index errors and locked embedding after partial setup. Confirm status remains responsive during blocked fake provider. Expected no active-generation change on failure, no automatic paid replay after restart.
- [x] **Step 5 — Commit:** `feat: configure studio and supervise durable sdk jobs`. Done **M1**: GUI can create/test/promote settings and show ready/degraded state.

### Task 6: Import preview with immutable parsing and provenance

**Depends:** 3–5. **Owns:** R-02/R-04, K-04/K-08 original-download subset, DC-06.

**Files:** Create `src/graphen_studio/documents.py`, `api/routes/documents.py`, `studio/frontend/src/features/documents/index.tsx`, tests `tests/studio/{test_document_preparation,test_upload_api}.py` and Documents UI test. Add pypdf and multipart dependency to Studio extra.

**Interfaces:** `DocumentService(store).upload(stream,original_name)->Upload`, `prepare(upload_id,*,chunk_size=1200,overlap=150)->PreparedManifest`, `get_manifest(id)`, `list_chunks(id,*,limit=50,offset=0)`. Pure `chunk_page(text,*,chunk_size,overlap,page_number)->list[PreparedChunk]` implements LLD §3 verbatim. Register prepare handler (generation null permitted); upload/prepare/preview/original endpoints exactly K-04/08.

- [x] **Step 1 — Write failing tests:** UTF-8 BOM/CRLF/NFC; `test_chunk_offsets_cover_normalized_page_and_always_advance` with overlap=size-1, whitespace/paragraph boundaries and page separation; `test_equal_bytes_distinct_uploads_keep_their_originals`; `test_reprepare_same_upload_same_manifest`; encrypted/all-empty/mixed-empty PDFs; exceed each exact 20MiB/200-page/5M-code-point/1000-chunk budget without truncation; original filename/path traversal rejected.

```python
assert first_upload_manifest.id != second_upload_manifest.id
assert each.text == normalized_page[each.source_start:each.source_end]
assert sdk_calls == []  # preview never extracts with LLM
```

- [x] **Step 2 — Run Red:** `PYTHONPATH=src python -m pytest tests/studio/test_document_preparation.py tests/studio/test_upload_api.py -q`.
- [x] **Step 3 — Implement:** bounded spool and UUID paths; page-normalize once, precompute paragraph ends, enforce limits before publishing immutable prepared files. Hash includes upload_id/name; compact source references manifest, never duplicate all locations per occurrence. UI previews saved exact text and warnings; no in-place text edits. Original uses same-origin attachment, safe headers and missing-file 404.
- [x] **Step 4 — Verify:** Python + Documents UI tests and frontend build. Expected accurate page/index offsets, separate equal-byte provenance, no SDK call before explicit import confirmation. Synthetic PDF fixtures created in tests, no user documents sent externally.
- [x] **Step 5 — Commit:** `feat: prepare uploaded documents with traceable chunk previews`. Done: user can preview supported files and see actionable parser failures.

### Task 7: Connect ingestion, catalogs and manual activation

**Depends:** 1/3/5/6. **Owns:** R-02/03/04, K-04/05.

**Files:** Extend documents service/routes, sdk_adapter/worker; add `api/routes/catalog.py`, `studio/frontend/src/features/activity/index.tsx`; extend Documents/JobView. Tests `tests/studio/test_import_jobs.py`, `tests/integration/test_studio_version_lifecycle.py`, Documents/Activity UI tests.

**Interfaces:** `DocumentService.submit_import(request,idempotency_key,retry_of=None)->JobRef` freezes source/chunks and pure expected SDK identity. SDKAdapter `ingest(payload)->VersionIngestionReport`, `activate(*,document_id,version,expected_current)->ActivationReceipt`, `capture_snapshot()->CorpusSnapshot`, `catalog(operation,**params)` and operation-specific `reconcile(job)`. API catalogs use 4 bounded reader slots; new endpoints `/imports`, `/activations`, `/snapshots`, `/documents`, `/document-versions`. Known generation/ready checks per K-04/05.

- [x] **Step 1 — Write failing tests:** failed import leaves current; v1 active + v2 ready still queries v1; stale activation expectation conflicts; `test_catalog_before_setup_does_not_construct_engine`; two tabs can't override silently; request duplicate once; `test_retry_after_key_only_generation_change_keeps_manifest`; changed model/source/text rejects same version; `test_crash_after_domain_commit_reports_unknown_without_replay`; matching ready manifest observed separately without rewriting original interrupted history.
- [x] **Step 2 — Run Red:** `PYTHONPATH=src python -m pytest tests/studio/test_import_jobs.py -q`; real lifecycle file with `--run-neo4j` should fail unmet Studio integration.
- [x] **Step 3 — Implement:** reserve immutable import binding in enqueue transaction; initial_generation audit-only; job pins compatible active generation after exact identity comparison. Worker calls public SDK only, retains per-item outcome. UI presents independent job/ready/current states and explicit cost confirmation/activation. Register SDK handlers and snapshot capture; catalog gate protects unconfigured workspace; bounded readers off event loop. Recovery observes manifest/current/receipt availability, no guessed success or automatic CAS retry.
- [x] **Step 4 — Verify:** offline tests + `PYTHONPATH=src:tests/integration python -m pytest tests/integration/test_studio_version_lifecycle.py --run-neo4j -q`; existing disposable fixture may reset only its marked database. Expected current/snapshots match SDK; Activity survives refresh, no false progress percentages or failed-version activation.
- [x] **Step 5 — Commit:** `feat: ingest and activate versioned documents through studio`. Done **M2**: file→ready version→explicit current works with real Neo4j/model doubles.

### Task 8: Playground, saved queries and exact evidence inspection

**Depends:** 5–7. **Owns:** R-05/06, K-06.

**Files:** Create `src/graphen_studio/queries.py`, `api/routes/queries.py`, `studio/frontend/src/features/playground/index.tsx`, colocated `EvidencePanel.tsx`; extend shared `models.py` for EvidenceView; tests `tests/studio/test_query_runs.py`, `tests/integration/test_studio_query_evidence.py`, Playground/EvidencePanel UI tests.

**Interfaces:** `QueryService(store,adapter).execute(job)->QueryExecution`; `get_run(id)`, `list_runs(limit=50,offset=0)`; `resolve_source(run_id,chunk_id,occurrence_id)->EvidenceView` returns `{text:str,source:EvidenceSource,upload_id:UUID|None,page_number:int|None,source_start:int|None,source_end:int|None}`. SDKAdapter `query(question,*,tool,output,top_k,snapshot_id)->RetrievalResult`. Registered worker handler wraps QueryExecution into OperationOutcome/ResultRef; service data does not change the dispatcher signature. Implement K-06 requests/results; prepare API/UI typed client for saved history without rerun.

- [x] **Step 1 — Write failing tests:** current captured when worker starts, explicit snapshot retained; no_evidence completes, provider error fails; snapshot/history unchanged after activate v2; two sources sharing artifact map separately; missing original still shows exact text; unknown citation not clickable; HTML/script text escaped; question >20,000/top_k invalid rejected; query queued behind blocked report remains visible and status endpoint responsive.
- [x] **Step 2 — Run Red:** `PYTHONPATH=src python -m pytest tests/studio/test_query_runs.py -q`; Playground/EvidencePanel unit cases fail missing result behavior.
- [x] **Step 3 — Implement:** pin actual snapshot then query explicitly; monotonic elapsed excludes queue waiting; atomically commit saved result/query row + terminal job. Evidence joins returned source to immutable Studio manifest/upload hash/import binding/input_index. UI exposes graph/vector/chunks/answer/top_k/current-or-snapshot, result/scope separately, exact citations and source occurrences. Render escaped content, attachment download only, no invented graph reasoning or page mapping.
- [x] **Step 4 — Verify:** Python/UI tests + `PYTHONPATH=src:tests/integration python -m pytest tests/integration/test_studio_query_evidence.py --run-neo4j -q`; expected both retrieval modes respect historical scope and saved output remains readable after Engine restart. Frontend build passes.
- [x] **Step 5 — Commit:** `feat: query snapshots and inspect saved evidence in studio`. Done **M3**: first answer/chunks and original evidence are reviewable end to end.

### Task 9: Question sets and persistent Impact Reports GUI

**Depends:** 2/5/7/8. **Owns:** R-07, K-07.

**Files:** Create `src/graphen_studio/reports.py`, `api/routes/reports.py`, `studio/frontend/src/features/impact/index.tsx`; extend adapter/worker; tests `tests/studio/test_report_jobs.py`, `tests/integration/test_studio_impact.py`, Impact UI tests.

**Interfaces:** `ReportService(store,adapter).write_question_set(job)->QuestionSetRevision`, `run_report(job)->ImpactReport`; registered dispatcher handlers wrap records as OperationOutcome/ResultRef and map SDK report state to job state. SDKAdapter `report(*,question_set_id,question_set_revision,before_snapshot,after_snapshot,on_created)->ImpactReport`. Callback commits job.report_id before questions; catalog reads permit polling committed items. GUI add-from-Playground copies text into manually edited set, never auto-selects all possible questions.

- [x] **Step 1 — Write failing tests:** stale expected_revision fails; 101-question set rejected (SDK limit outside GUI unchanged); pins question revision and two snapshots at submit; callback link present while report running; observer/persistence failure preserves known ID; partial/all-failed map job failed with result; equivalent-text changed evidence distinct; uncertain valid; interrupted running report readable and explicit retry creates new report, never resumes.
- [x] **Step 2 — Run Red:** `PYTHONPATH=src python -m pytest tests/studio/test_report_jobs.py -q`; Impact UI assertions fail missing independent counters/flags.
- [x] **Step 3 — Implement:** K-07 create/edit/list/read sets via SDK, exact explicit report references, early callback and readable orphan reports. GUI unsupported external Agent options read-only; independent evidence/ranking/text/availability/semantic fields, errors and uncertainty. Report progress counts committed items only; cost/reexecution notice before submission; no notification or rewriting old answers.
- [x] **Step 4 — Verify:** offline/UI + `PYTHONPATH=src:tests/integration python -m pytest tests/integration/test_studio_impact.py --run-neo4j -q`; inspect report after reopening Engine and editing set/current. Expected pinned input remains unchanged and no false complete/unsupported resume.
- [x] **Step 5 — Commit:** `feat: manage question sets and inspect answer impact reports`. Done: Sprint 1 comparison is usable and inspectable through GUI.

### Task 10: Developer handoff to installed SDK consumer

**Depends:** 5/7/8. **Owns:** R-08/R-09, K-08.

**Files:** Create `src/graphen_studio/developer.py`, `api/routes/developer.py`, `studio/frontend/src/features/developer/index.tsx`; tests `tests/studio/test_developer_export.py`, `tests/integration/test_studio_consumer.py`. Modify packaging data only as needed; existing CLI Docker lifecycle remains unchanged.

**Interfaces:** `export_config(generation,host_bolt_port,snapshot_id)->bytes` (ZIP bundle: graphen.yaml, query_example.py, requirements note; no secret); `export_database_secret()->bytes` (separate explicit `.env` download); API K-08 and UI fetch/blob downloads preserve CSRF/no-store.

- [x] **Step 1 — Write failing tests:** config/export/examples/API response contain no LLM/DB key; explicit secret download alone contains generated DB credential; correct host URI/published port/relative paths; host consumer queries same snapshot; export does not mutate current or rotate credentials; same-origin/CSRF required.
- [x] **Step 2 — Run Red:** `PYTHONPATH=src python -m pytest tests/studio/test_developer_export.py -q`; installed-consumer acceptance fails missing export.
- [x] **Step 3 — Implement:** separate non-secret and secret downloads, chosen snapshot in example, user supplies own LLM key; do not ship container paths or advise `graphen db up` against Studio config. Host SDK install optional; verify in disposable container/consumer outside checkout without PYTHONPATH, not a new user Conda env.
- [x] **Step 4 — Verify:** unit + `PYTHONPATH=src:tests/integration python -m pytest tests/integration/test_studio_consumer.py --run-neo4j -q`; build wheel and install in dedicated test container with required dependencies; expect same snapshot/evidence. Do not claim clean all-Python-version resolution from this one runtime.
- [x] **Step 5 — Commit:** `feat: export studio workspace for sdk consumers`. Done: GUI-prepared corpus is consumable outside the GUI with traceable configuration.

### Task 11: Installed Compose/browser acceptance and concise delivery docs

**Depends:** 1–10. **Owns:** R-01..09 acceptance and preservation of Sprint 1.

**Files:** Create `tests/studio/acceptance/{conftest,test_compose_lifecycle}.py`, `studio/frontend/playwright.config.ts`, `studio/frontend/tests/e2e/studio.spec.ts`, `tests/studio/live_server.py`, `docs/{studio-quickstart,sprint-02-validation}.md`; update README with Studio alpha entrypoint. Keep existing tests/conftest.py opt-in and SDK disposable fixture semantics.

**Interfaces:** acceptance fixture creates unique Compose project, tmp volume ownership marker and unoccupied ports; cleanup can remove only resources it created. Browser tests use internal Python create_app/adapter DI, deterministic models and owned data; no production HTTP test-mode flag. `npm run test:e2e` is Playwright against that test server. Compose test selects `GRAPHEN_STUDIO_RUN_COMPOSE_TESTS=1`; default offline runs skip it explicitly. Test output records model doubles vs any later live pilot separately.

- [x] **Step 1 — Write failing acceptance:** fresh boot/setup → PDF/text import → v1 activation → graph/vector query/evidence → register set → v2 import keeps v1 → v2 activation → historical query → Impact Report → restart/read old run/report → host SDK handoff. Add bootstrap interruption/auth preservation, host-port collision, missing Docker guidance, oversized/empty file, worker death and browser refresh. Assertion values include original 10-day vs new 15-day sample evidence, not an unverified live-model wording requirement.
- [x] **Step 2 — Run Red:** `GRAPHEN_STUDIO_RUN_COMPOSE_TESTS=1 PYTHONPATH=src python -m pytest tests/studio/acceptance -q` and `npm --prefix studio/frontend run test:e2e`; expected specifically unmet assembled behavior, not accidental connection to existing user DB.
- [x] **Step 3 — Complete integration/docs:** repair only acceptance-discovered contract gaps; quickstart is command → browser → key/model → file → evidence → report, with troubleshooting and preserved-volume stop. Validation records actual revisions/commands/passes/skips/image pins/limits, never predicted results. Keep current design/plan/Drawdy trace links accurate; no public publish/remote push as part of this task.
- [x] **Step 4 — Verify release candidate:** offline `PYTHONPATH=src python -m pytest tests -q`; opt-in whole suite `PYTHONPATH=src:tests/integration python -m pytest tests --run-neo4j -q` with Compose opt-in enabled in the owned acceptance environment; frontend unit/build/e2e; wheel/static-assets/CLI checks; `git diff --check`. Broaden/repeat only for changed code or failures. A paid live pilot remains separately identified and explicitly authorized before execution.
- [x] **Step 5 — Commit:** `docs: deliver validated local graphen studio workflow`. Final Native whole-branch reviewer on Terra/xhigh checks spec/plan/diff/evidence; fix material findings and rerun affected checks. Done **M4**: report actual supported alpha workflow and remaining limits, not production readiness/SLA.

## Plan self-review and execution handoff

Self-review completed while writing this document (no subagent dispatch, product implementation, or acceptance tests): R-01..09/K-01..09 each has an owning task; shared names/types match task interfaces; Review Focus five conditions have targeted tests; no separate scaffolding-only task; native execution and user model restrictions retained. UI setup/import/query/report work is integrated into feature slices, not left as an unowned final frontend task.

| Coverage | Owning tasks |
|---|---|
| R-01 / K-01,02 | 3–5, 11 |
| R-02,03 / K-04,05 | 1, 6–7, 11 |
| R-04 / K-03 | 3–5, 7, 9, 11 |
| R-05,06 / K-06 | 8, 11 |
| R-07 / K-07 | 2, 9, 11 |
| R-08 / K-08 | 6 original download, 10, 11 |
| R-09 / K-09 | 1–2, 10–11 |

Before implementing: user reviews this concrete plan/current design scope; use the existing **Native** choice and `superpowers:executing-plans`. Create/select a suitable managed isolated execution worktree with `superpowers:using-git-worktrees` at execution time; do not blindly reuse Sprint 1's detached worktree. Carry the reviewed uncommitted architecture/product docs into that checkout before coding. Preserve `docs/sprint-01-human-review-draft.md` and unrelated edits.

No per-task independent reviewers are proposed in Native mode. One final fresh Terra/xhigh review is the execution gate; tests and acceptance commands provide evidence at each task. Do not infer a deadline or number of workdays from this task count. Scope changes update design/contracts first, then this plan.

Test tooling references read 2026-12-06: [Vitest guide](https://vitest.dev/guide/), [Playwright introduction](https://playwright.dev/docs/intro). These support the proposed tooling, not a claim the tools were installed or browser tests ran.
