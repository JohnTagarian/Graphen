# Graphen Sprint 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Execution status:** Native Tasks 1–9 complete; whole-branch review and fixes verified by 147 passing tests with no skips. Integrated locally into `main` in the primary Graphen checkout on 2026-11-17. See [validation](../../sprint-01-validation.md). Not pushed or published.

**Goal:** เพิ่ม Version-aware retrieval ที่แอปเลือกฉบับปัจจุบันเอง พร้อมชุดคำถามถาวรและ Answer Impact Report ที่เทียบ immutable corpus snapshots ได้

**Architecture:** เพิ่ม versioned-workspace capability แยกจาก legacy workspace ใช้ immutable artifacts/source occurrences และ document→version snapshot manifests บน Neo4j Scoped retrieval ใช้ eligible corpus view ตั้งแต่ seed จนถึง evidence; question sets เก็บ immutable revisions และ blocking report runner เก็บผลก่อน/หลังเป็น execution records

**Tech Stack:** Python >=3.11, Pydantic 2, Neo4j Python driver, APOC/GDS, NumPy และ adapters ของ LLM/embedding ที่มีอยู่ ไม่เพิ่ม service หรือ dependency runtime ใหม่

**Spec:** [Design ที่ผู้ใช้อนุมัติ](../specs/2026-11-16-graphen-sprint-01-design.md); [Sprint scope](../../sprint-01-scope.md)

## Global Constraints

- แอปเลือก current version เอง; ingestion ไม่ activate และ activation ไม่เรียก report/LLM
- Version IDs เป็น opaque strings เฉพาะ document; ไม่มี automatic effective-time scheduling
- SDK เก็บ named question sets และ immutable revisions ถาวรใน workspace
- Query/report ต้อง pin corpus view และ settings; excluded versions ห้ามมีอิทธิพลต่อ seeds, PPR, hints หรือ evidence
- ชุดทดสอบ/เกณฑ์วัด/ผล SemiGraph เดิมเป็น baseline ตามที่ผู้ใช้ยืนยัน: **ไม่ตรวจ ไม่รันซ้ำ ไม่เปลี่ยน dataset/k และไม่สร้าง statistical gate ใหม่** ในงานนี้
- ทดสอบพฤติกรรมใหม่และ regression ของ Graphen SDK ได้ตาม tasks ด้านล่าง; ไม่ใช้ tests ใหม่แทนการยืนยัน benchmark เดิม
- ไม่แตะ `/home/kantinan/programming/project`, Vault, original database หรือ existing workspaces; integration ใช้ disposable workspace เท่านั้น
- ไม่เพิ่ม UI, notifications, scheduler, parser/connectors, access-control platform, source purge หรือ Agent mode ใหม่
- Legacy config/API/defaults ยังทำงาน; versioned APIs บน legacy workspace ให้ migration-required error โดยไม่เปลี่ยนข้อมูลเงียบ ๆ
- ยังไม่มี SLA/budget ที่ผู้ใช้ระบุ: ไม่สร้างคำรับประกัน latency, corpus size หรือค่า LLM ขึ้นเอง
- ทำแผนนี้ใน isolated execution worktree ตาม `superpowers:using-git-worktrees`; ยังไม่เริ่ม implementation จนผู้ใช้ review แผนและเลือกวิธีดำเนินงาน

## Review Focus

1. ตัวอักษร Unicode/metadata ที่แทนข้อมูลเดียวกัน และข้อความซ้ำคนละแหล่ง: identity ต้อง stable และ source occurrences ต้องไม่หาย — Tasks 1–2
2. คู่แข่ง activate/replace หรือ writer หมด lease ระหว่าง remote call: stale writer ห้าม publish ready/current state — Tasks 2–3 และ 6
3. Inactive version มี similarity สูงกว่าทั้งหมด หรือเพิ่ม entity/relation ใหม่: top-k, PPR และ hints ของ snapshot เก่าต้องคงเดิม — Tasks 4–5
4. Report เปลี่ยน current/set revision ระหว่างรัน หรือ query ข้างหนึ่ง/comparer ล้มเหลว: pin inputs และแสดง partial/uncertain อย่างถูกต้อง — Tasks 7–8
5. Engine restart, interrupted report และ cache เต็มขณะมี query ใช้อยู่: persistent history ยังอ่านได้และ eviction ห้าม drop projection ที่กำลังใช้ — Tasks 4, 8–9

---

## File Structure และ dependency order

Paths ทั้งหมด relative ต่อ repository root `/home/kantinan/programming/Graphen` ไฟล์ที่ระบุว่า Create ยังไม่มีใน baseline

| Task | Files | Responsibility |
| --- | --- | --- |
| 1 | Create `src/graphen_sdk/versioning/{__init__,models,errors,identity,schema}.py`; modify `config.py`, `database.py`, `cli.py` | capability, source/version/snapshot contracts และ schema dispatch |
| 2 | Create `versioning/{locks,artifacts,ingestion}.py`; add document operations to `versioning/store.py` | immutable artifact ingestion, manifests/checkpoints และ fenced publication |
| 3 | Extend `versioning/store.py`; create `versioning/views.py`; modify `engine.py` | current pointers, immutable snapshots และ activation receipt |
| 4 | Create `retrieval/{scoped,scoped_projection}.py` | view-scoped vector/seeds/PPR/hydration และ bounded projections |
| 5 | Modify `retrieval/{query,models}.py`, `engine.py`, `__init__.py` | public query scope, Agent propagation และ source-aware results |
| 6 | Create `questions/{__init__,models,store}.py`; extend `versioning/schema.py`, `engine.py`, `__init__.py` | persistent question sets/revisions และ CAS replacement |
| 7 | Create `impact/{__init__,models,compare}.py` | evidence/rank/text diff และ structured semantic comparison |
| 8 | Create `impact/{store,runner}.py`; extend schema/Engine | durable blocking report executions และ pinning/failure semantics |
| 9 | Add `examples/versioned_hr.py`; update `README.md`, `docs/design.md`, `pyproject.toml`; extend integration tests | consumer handoff, packaging และ full lifecycle verification |

Versioning, retrieval และ impact เป็นงานต่อเนื่องที่พึ่ง public contracts ร่วมกัน จึงใช้แผนเดียว ไม่แยกเป็นโครงการอิสระ ส่วน engine เป็น facade; ห้ามย้าย persistence/LLM orchestration ทั้งหมดมารวมในไฟล์นั้น

## Implementation decisions และ shared contracts

รายละเอียดในส่วนนี้เป็นการลงรายละเอียดตามอำนาจตัดสินใจของ builder ใน Design ที่อนุมัติ ไม่เพิ่ม product scope

- เพิ่ม `SDKConfig.versioning: VersioningConfig` default `enabled=False` และ `SDKConfig.impact: ImpactConfig` ด้วย default factory สำหรับ config เดิม; `graphen init` รุ่นใหม่เขียน `versioning.enabled: true` ไม่เปลี่ยน query defaults เดิม
- Legacy schema ใช้ v2 เดิม; versioned schema เป็น v3 โดย explicit capability ต้องตรง database metadata การเรียก setup ด้วย config mode ผิดให้ error ก่อน schema write
- Core records: `Document`, `DocumentVersion`, `ChunkOccurrence`, `CorpusSnapshot`, `QuestionSet`, `QuestionSetRevision`, `ImpactReport`, `ImpactItem` และ workspace publication lease โดยใช้ unique constraints ตาม IDs/composite keys
- `DocumentVersion` เก็บ canonical ordered input manifest และ hash ของ source metadata ที่ normalize แบบ NFC/canonical JSON; ห้ามแก้ ready manifests หาก normalization ทำให้ metadata keys ชนกันต้อง reject ไม่ overwrite key โดยเงียบ ๆ
- Artifact เป็น `Chunk`/assertions ที่ระบุ identity จาก normalized text + extraction pipeline fingerprint + embedding fingerprint โดยเก็บ content ID แยกจาก artifact chunk ID ใช้ entity `(name,type)` ร่วมได้ แต่ versioned queries ไม่อ่าน global specificity/catalog ที่เปลี่ยนตาม corpus ทั้งหมด
- เวอร์ชันมี source occurrences ตาม `(document_id,version,input_index)`; ข้อความซ้ำคนละแหล่งอาจใช้ artifact เดียวกัน แต่ hydration คืน sources ที่ valid ทั้งหมดใน view และ rank unique artifacts ไม่เพิ่มอันดับเพราะ duplicate source
- การเปลี่ยน LLM/extractor pipeline identity สร้าง artifact ใหม่ ไม่ overwrite artifact เก่า แม้ข้อความเหมือนกัน; custom extractor ที่ inject ต้องส่ง `extraction_identity` ที่ explicit ส่วน built-in identity รวม prompt/pipeline version, provider/model/base URL โดยไม่รวม secrets
- ไม่เรียก `ingest_texts`/`finalize_batch` ของ legacy path ตรง ๆ ใน versioned ingestion เพราะสองฟังก์ชันนี้ publish global readiness/catalog/projection ใช้ stateless validation/embedding adapters เดิม และ immutable publication path แยก
- Writer lease ของ corpus publication ใช้ fencing token, TTL 120 วินาที และ renewal ทุก 30 วินาที; ตรวจ token/expiry ใน transaction เดียวกับ artifact/version writes ให้ renewal ยุติได้ใน finally และทดสอบด้วย fake clock ที่ไม่ sleep จริง
- Snapshot ID เป็น hash ของ sorted document→ready manifest references และ artifact identities; snapshot ไม่มี answer/secret manifest ว่าง valid และคืน no evidence เมื่อ query
- Scoped vector/entity/chunk/triple ranking ใช้ exact cosine **ภายใน eligible view** บน Neo4j ก่อน limit เพื่อหลีกเลี่ยง global ANN top-k แล้ว post-filter ไม่โหลด embedding ทั้ง corpus เข้า Python เป็นผลถาวรเรื่อง performance ยังไม่อ้างจนวัด
- Scoped projection cache แยกต่อ Engine และตั้งชื่อรวม engine-instance token + workspace/view fingerprint เพื่อไม่ให้ Engine หนึ่ง drop projection ที่อีก Engine ใช้; default cache 4 views, pin ขณะใช้, evict เฉพาะ unpinned LRU ถ้าทั้งหมดถูก pin ให้ typed busy error จำนวน cache slots configurable
- Impact execution เริ่ม sequential, `max_questions=1000` เป็น configurable protective limit ไม่ใช่ SLA; เกินแล้ว preflight error ไม่มี silent truncation Snapshot/set/settings ถูก pin ก่อนเริ่ม query
- Source configuration และ retrieval settings ที่ persist ต้อง redact secret values ไม่ serialize driver/LLM objects หาก usage instrumentation ไม่มีข้อมูลให้เก็บ null

**Types ที่ task ถัดไปใช้:**

- `DocumentVersionRecord(document_id, version, manifest_id, status, source, outcomes)`; `VersionIngestionReport(version_record, input_count, inserted_count, skipped_count, failed_count)`
- `EvidenceSource(occurrence_id, document_id, version, input_index, source)`; `CorpusSnapshot(snapshot_id, versions, manifest_ids)`; `CorpusView(snapshot, embedding_fingerprint)`
- `ActivationReceipt(document_id, previous_version, current_version, before_snapshot_id, after_snapshot_id)`
- `Question(id, text)`; `QueryOptions(tool="graph",agent="none",top_k=10,retrieval=None)` โดย retrieval ถูก resolve เป็น frozen `RetrievalConfig` ตอนสร้าง set; `QuestionSetRevision(id,name,revision,questions,options,fingerprint)`
- `QueryEvidence` ใช้ `RetrievalResult` ที่เพิ่ม `snapshot_id`, `settings_fingerprint` และ `RetrievedChunk.sources/content_id` ด้วย defaults เพื่อไม่ทำลาย legacy callers
- `QuestionImpact` แยก `execution_status`, before/after results/errors, `availability_transition`, `evidence_changed`, `ranking_changed`, `answer_text_changed`, `semantic_change`, `comparison_error`; `ImpactReport` เก็บ id, state, set ID/revision, snapshot IDs, settings fingerprint, items, counters และ timestamps

## Verification environment

Commands ด้านล่างรันจาก execution worktree ที่เปิด environment พร้อม project dependencies แล้ว ใช้ `PYTHONPATH=src python -m pytest ...` บนเครื่องนี้มี environment `senior_project_py312` อยู่แล้ว ไม่ใช้ base Python ที่ไม่มี pytest

สร้าง `tests/integration/conftest.py` ใน Task 1 ให้ `--run-neo4j` เปิด disposable Neo4j+APOC+GDS จาก packaged Compose ผ่าน workspace ชั่วคราวเท่านั้น ใช้ ports ที่ว่างและ generated credentials, fixture embedding 2 dimensions, deterministic extractor/embedder, ไม่มี paid API calls ห้ามแตะ container/database เดิมและห้ามรัน benchmark SemiGraph

เมื่อไม่ได้ส่ง flag integration tests ต้อง skip อย่างชัดเจน การ skip ไม่ถือว่าผ่าน acceptance; ก่อนจบ Task 9 ต้องรัน flag จริงและรายงานผล ส่วน tests pure/unit ไม่ต้อง Docker

---

### Task 1: เปิด versioned workspace พร้อม schema และ immutable identities

**Files:** Create versioning contracts/schema จาก file map, `tests/test_versioning_contracts.py`, `tests/integration/{conftest,test_versioned_setup}.py`; modify `config.py`, `database.py`, `cli.py` และ pytest marker configuration ใน `pyproject.toml`

**Interfaces:** Consumes existing `SDKConfig`, `setup_database`, `init_workspace`; produces `VersioningConfig(enabled=False,projection_cache_size=4)`, `ImpactConfig(max_questions=1000)`, types ใน shared contracts ฝั่ง versioning และ typed errors `VersioningRequired`, `VersionConflict`, `VersionNotReady`, `SnapshotNotFound`, `WorkspaceBusy`, `LeaseLost` ฟังก์ชัน `manifest_identity(document_id:str,version:str,chunks:list[str],source:dict)->str`, `artifact_identity(text:str,pipeline_fingerprint:str,embedding_fingerprint:str)->str`, `ensure_versioned_schema(session)->None`

- [x] **Step 1 — เขียน failing tests:** `test_legacy_config_defaults_to_disabled`, `test_new_cli_workspace_enables_versioning`, `test_schema_mode_mismatch_writes_nothing`, `test_manifest_normalization_and_order` และ `test_artifact_identity_changes_with_pipeline`
  Assertions: omitted config→false; generated config→true; schema mismatch leaves graph unchanged; NFC-equivalent text/metadata gives same manifest; changing input order/source URI changes manifest; normalized metadata-key collisions rejected; same content with different pipeline gives different artifact IDs
- [x] **Step 2 — ยืนยัน RED:** Run `PYTHONPATH=src python -m pytest tests/test_versioning_contracts.py tests/integration/test_versioned_setup.py --run-neo4j -q`; expected failure จาก capability/schema ที่ยังไม่มี ไม่ใช่เพราะ connection ไปฐานเดิมไม่ได้
- [x] **Step 3 — Implement capability และ contracts:** frozen Pydantic models, strict nonempty IDs, finite positive limits และ canonical JSON ที่ reject NaN/nonserializable metadata ก่อน DB/LLM work Legacy schema checks คงเดิม เพิ่ม schema dispatch และ v3 constraints หลังตรวจ owner/capability แล้ว
- [x] **Step 4 — Verify GREEN:** รันคำสั่ง Step 2 พร้อมกรณี existing v2 ไม่ถูก migrate และ repeated v3 setup idempotent; expected all targeted tests pass บน disposable DB
- [x] **Step 5 — Commit:** stage เฉพาะ paths ของ task นี้ แล้ว `git commit -m "feat: add explicit versioned workspace capability"`

**Done:** legacy workspace เปิดได้ตามเดิม และ workspace ใหม่เปิด versioning พร้อม identity/schema ที่ตรวจได้ โดยยังไม่มี document publication

### Task 2: นำเข้า document version แบบ immutable และ retry ได้

**Files:** Create `versioning/{locks,artifacts,ingestion,store}.py`, `tests/test_versioned_ingestion.py`, `tests/integration/test_versioned_documents.py`; modify `engine.py`

**Interfaces:** Consumes Task 1 types/identity/schema และ existing `LLMExtractor`, `Embedder`, `validate_extraction`; produces `Engine.ingest_document(*,document_id:str,version:str,chunks:list[str],source:dict|None=None,extractor:LLMExtractor|None=None,embedder:Embedder|None=None,extraction_identity:str|None=None)->VersionIngestionReport` และ `get_version(driver,config,document_id,version)->DocumentVersionRecord`

Internal boundaries: `publication_lease(driver,config)->ContextManager[Lease]`, `Lease.assert_owned(tx)->None`, `prepare_artifact(text,chunk_id,extractor,embedder,config)->PreparedArtifact`, `write_artifact(tx,artifact:PreparedArtifact)->None`, `ingest_document(engine,...same public kwargs)->VersionIngestionReport` โดย `PreparedArtifact` เก็บ normalized text/content ID, ValidatedExtraction และ embeddings ที่ publication ต้องใช้

- [x] **Step 1 — เขียน failing tests:** `test_ingest_ready_does_not_activate`, `test_ready_manifest_is_immutable`, `test_retry_reuses_validated_extraction`, `test_shared_text_preserves_occurrences`, `test_pipeline_change_does_not_rewrite_old_artifact`, `test_expired_writer_cannot_mark_ready`
  Assertions: after v1/v2 ingest current ยังไม่มี; identical ready input skip/no extractor calls; changed source/chunk order conflicts; one failed chunk leaves version failed; retry calls extractor only for uncached artifacts; same text in two docs yields two occurrence IDs; stale fence rejects every final write
- [x] **Step 2 — ยืนยัน RED:** Run `PYTHONPATH=src python -m pytest tests/test_versioned_ingestion.py tests/integration/test_versioned_documents.py --run-neo4j -q`; expected missing document API/immutable publication failures
- [x] **Step 3 — Implement document ingestion:** reserve immutable manifest ก่อน remote work, checkpoint validated artifacts ตาม content+pipeline identity, embed unique required values เป็น batches ไม่เกิน 64 เช่น adapter เดิม Publish artifacts/checkpoints แบบ atomic ต่อ item โดยใช้ fenced transactions และ mark version ready เฉพาะเมื่อครบทุก source occurrence และ indexes พร้อม ไม่แตะ current selection/global legacy finalization
- [x] **Step 4 — Verify GREEN:** รัน Step 2; เพิ่ม interrupted retry และ injected invalid evidence quote ยังได้ item outcomes ตาม validator เดิม ไม่มี partial ready version และ restart/retry ยังไม่เปลี่ยน ready artifacts
- [x] **Step 5 — Commit:** `git commit -m "feat: ingest immutable document versions with provenance"` หลัง stage เฉพาะ paths ของ task

**Done:** นำเข้า/retry versions ได้และเก็บหลักฐานหลายแหล่งถูกต้อง โดย activation ยังเป็นอีก operation

### Task 3: เลือกฉบับปัจจุบันและ capture snapshots แบบ atomic

**Files:** Modify `versioning/store.py`, `engine.py`; create `versioning/views.py`, `tests/test_corpus_views.py`, `tests/integration/test_version_activation.py`

**Interfaces:** Consumes `get_version`, ready manifests และ publication fence; produces `Engine.activate_document(document_id:str,version:str,*,expected_current:str|None)->ActivationReceipt`, `Engine.snapshot()->CorpusSnapshot`, `resolve_view(driver,config,*,snapshot_id:str|None=None,versions:dict[str,str]|None=None)->CorpusView`, `load_snapshot(driver,config,snapshot_id:str)->CorpusSnapshot`

- [x] **Step 1 — เขียน failing tests:** `test_activation_receipt_captures_both_full_views`, `test_activation_compare_and_swap`, `test_explicit_override_pins_other_documents`, `test_unknown_or_unready_version_never_falls_back`, `test_empty_snapshot_is_valid`
  Assertions: receipt before/after ต่างเฉพาะ document ที่เปลี่ยน; two activations using same expected current สำเร็จเพียงหนึ่ง; query override v1 เก็บ version ของเอกสารอื่น ณ เวลาที่ resolve; snapshot+versions พร้อมกัน rejects; unknown IDs/failed versions typed errors; snapshot เดิมอ่านได้หลัง current เปลี่ยน
- [x] **Step 2 — ยืนยัน RED:** Run `PYTHONPATH=src python -m pytest tests/test_corpus_views.py tests/integration/test_version_activation.py --run-neo4j -q`; expected missing resolver/activation behavior
- [x] **Step 3 — Implement atomic selection:** serialize activation ด้วย workspace selection record ใน DB transaction ตรวจ expected current แล้ว persist before manifest, update pointer, persist after manifest และคืน receipt ใน transaction เดียว Snapshot ID ไม่รวม mutable timestamps และ version strings ไม่ถูกเรียงเพื่อเลือก current
- [x] **Step 4 — Verify GREEN:** รัน Step 2 รวม rollback เมื่อ snapshot write ล้มเหลว; expected pointer และ before/after records ไม่ค้างครึ่งกลาง
- [x] **Step 5 — Commit:** `git commit -m "feat: activate document versions with immutable snapshots"`

**Done:** แอปเลือก current ได้อย่างชัดเจน และรายงาน/queries ใช้ historical corpus views โดยไม่เดา version

### Task 4: Vector/Graph kernels ที่ค้นเฉพาะ corpus view

**Files:** Create `retrieval/{scoped,scoped_projection}.py`, `tests/test_scoped_retrieval.py`, `tests/integration/test_scoped_graph.py`; use existing `retrieval/ppr.py` ranking functions without changing legacy algorithm/defaults

**Interfaces:** Consumes `CorpusView`; produces `scoped_vector_retrieve(session,config,*,view,query,top_k,encode)->tuple[list[dict],dict]`, `scoped_graph_retrieve(session,config,*,view,query,top_k,encode,projections)->tuple[list[dict],dict]`, `scoped_relation_hints(session,config,view)->dict[str,str]`, `ScopedProjectionCache.use(session,view)->ContextManager[dict]`, `ScopedProjectionCache.close(session)->None`

- [x] **Step 1 — เขียน failing tests:** `test_out_of_scope_nearest_nodes_cannot_starve_top_k`, `test_unactivated_version_cannot_change_old_seeds_ranks_or_hints`, `test_all_seed_modes_respect_view`, `test_duplicate_content_returns_all_valid_sources_once`, `test_projection_eviction_never_drops_pinned_view`
  Assertions: make out-of-scope vectors rank above all eligible nodes globally yet eligible top_k ยังครบ; ingest v2 relation/bridge with extreme similarity แล้ว old view seed IDs/PPR order/hints เหมือนเดิม; triple/entity/chunk ทุก mode scoped; inactive-only source ไม่ถูก hydrate; two Engine caches ไม่ drop ของกัน; full pinned cache gives WorkspaceBusy
- [x] **Step 2 — ยืนยัน RED:** Run `PYTHONPATH=src python -m pytest tests/test_scoped_retrieval.py tests/integration/test_scoped_graph.py --run-neo4j -q`; expected no scoped kernels/cache
- [x] **Step 3 — Implement scoped ranking/projection:** join Snapshot→selected Version→Occurrence→Chunk ก่อน cosine/limit และ restrict assertions by eligible artifact source IDs; entity seeds มาจาก eligible mentions เท่านั้น Projection มี eligible chunks, their entities และ eligible assertion/MENTIONS edges PPR ใช้ parameters เดิม ไม่ใช้ global observed catalog/specificity ห้ามส่ง full vectors ใน result
- [x] **Step 4 — Verify GREEN:** รัน Step 2 บน real GDS; cover no seeds, isolated eligible chunk, both empty/nonempty view, query failure และ projection rebuild หลัง Engine restart Trace ระบุ snapshot/view ID ไม่แสดง excluded evidence
- [x] **Step 5 — Commit:** `git commit -m "feat: scope vector and graph retrieval to corpus snapshots"`

**Done:** kernels ค้น old/new views ได้จริงตั้งแต่ candidate generation ถึง source hydration โดย cache bounded และ legacy retrieval ยังแยกอยู่

### Task 5: Public query API และ Agent callbacks ใช้ snapshot เดียวกัน

**Files:** Modify `engine.py`, `retrieval/{query,models}.py`, `__init__.py`; create `tests/test_versioned_query.py`, `tests/integration/test_versioned_query.py`

**Interfaces:** Consumes Task 3 resolver/Task 4 kernels; extends `Engine.query(...existing kwargs,versions:dict[str,str]|None=None,snapshot_id:str|None=None)->RetrievalResult` และ internal `query_snapshot(engine,question:str,*,view:CorpusView,config:SDKConfig,tool:str,agent:str,output:str,top_k:int,llm=None)->RetrievalResult` Task 8 resolve QueryOptions เป็น explicit arguments นี้ ไม่มี forward dependency ต่อ models ของ Task 6 และไม่มี overload ที่ซ่อน global config

- [x] **Step 1 — เขียน failing tests:** `test_default_query_captures_current_once`, `test_agent_attempts_share_one_snapshot`, `test_current_activation_does_not_retarget_inflight_query`, `test_legacy_query_defaults_and_errors_remain`, `test_result_source_metadata_is_view_scoped`
  Assertions: direct/Task-specific/DeepAgent callbacks และ synthesis ใช้ pinned view เดียวกันแม้ current เปลี่ยน; source fields/settings fingerprints serializable; legacy results ยังคง defaults เดิม; version selector บน legacy DB gives VersioningRequired ก่อน retrieval/LLM work; empty view gives no_evidence และไม่ synthesis
- [x] **Step 2 — ยืนยัน RED:** Run `PYTHONPATH=src python -m pytest tests/test_versioned_query.py tests/integration/test_versioned_query.py --run-neo4j -q`; expected missing selectors/scoped dispatch
- [x] **Step 3 — Implement facade:** resolve capability/view ก่อน Agent callbacks; ส่ง config/view เป็น explicit dependencies แทนแก้ `engine.config` หรือ module globals เพิ่ม `EvidenceSource`, optional `snapshot_id`, `settings_fingerprint`, `content_id`, `sources` ใน results และ scope relation hints การตรวจ consistency ของ v3 ยืนยัน pinned ready manifests/artifacts ไม่ใช้ current-pointer changes เป็น CorpusChangedError แบบ legacy
- [x] **Step 4 — Verify GREEN:** รัน Step 2 และ Graphen regression `PYTHONPATH=src python -m pytest tests/test_query.py tests/test_retrieval.py tests/test_agents.py tests/test_deepagent.py -q`; expected no legacy public contract regression ไม่ใช่การ rerun SemiGraph benchmark
- [x] **Step 5 — Commit:** `git commit -m "feat: expose version-aware queries across retrieval modes"`

**Done:** public SDK query ใช้ corpus views ได้ครบทุก mode โดย caller ดู source/version และ snapshot ที่ใช้จริงได้

### Task 6: ชุดคำถามถาวรพร้อม immutable revisions

**Files:** Create `questions/{__init__,models,store}.py`, `tests/test_question_sets.py`, `tests/integration/test_question_sets.py`; modify `versioning/schema.py`, `engine.py`, `__init__.py`

**Interfaces:** Produces exported `Question`, `QueryOptions`, `QuestionSetRevision` และ Engine methods `create_question_set(id:str,*,questions:list[Question],options:QueryOptions|None=None,name:str|None=None)->QuestionSetRevision`, `get_question_set(id:str,*,revision:int|None=None)->QuestionSetRevision`, `replace_question_set(id:str,*,questions:list[Question],expected_revision:int,options:QueryOptions|None=None,name:str|None=None)->QuestionSetRevision`, `list_question_sets(*,limit:int=100,offset:int=0)->list[QuestionSetRevision]` (latest revisions เรียง set ID)

- [x] **Step 1 — เขียน failing tests:** `test_question_set_survives_engine_restart`, `test_create_is_idempotent_but_never_overwrites`, `test_replace_compare_and_swap_preserves_prior_revision`, `test_rejects_empty_duplicate_or_invalid_questions_before_calls`, `test_retrieval_settings_are_frozen_in_revision`
  Assertions: duplicate/blank IDs, invalid top_k/Agent budgets ถูก reject; same payload→same revision; different payload create→typed conflict; losing replace CAS ไม่ทิ้ง orphan revision; deleting question by replace ไม่เปลี่ยน revision เก่า; list limits bounded
- [x] **Step 2 — ยืนยัน RED:** Run `PYTHONPATH=src python -m pytest tests/test_question_sets.py tests/integration/test_question_sets.py --run-neo4j -q`; expected missing persistent set API
- [x] **Step 3 — Implement store/API:** freeze resolved RetrievalConfig ใน revision, canonical fingerprint excludes secrets, persist ordered questions/options JSON และ latest pointer ใน atomic transaction ไม่เก็บ Python model/LLM objects Create `name=None` ใช้ ID เป็นชื่อ; replace ที่ `name/options=None` preserve ค่าจาก revision เดิมแทนอ่าน defaults/config ใหม่ Add read-only history via explicit revision และ complete runtime exports โดยไม่มี unresolved imports
- [x] **Step 4 — Verify GREEN:** รัน Step 2 รวม instance ใหม่บน workspace เดิมและ concurrent replacement; expected get/list/latest/old revisions ถูกต้อง
- [x] **Step 5 — Commit:** `git commit -m "feat: persist named question sets and revisions"`

**Done:** ทีมพัฒนาลงทะเบียนชื่อชุดครั้งแรก แล้วใช้ ID/revision เดิมหลัง restart ได้จริง

### Task 7: จำแนก evidence/rank/text/semantic changes อย่างแยกกัน

**Files:** Create `impact/{__init__,models,compare}.py`, `tests/test_impact_comparison.py`

**Interfaces:** Consumes source-aware RetrievalResult; produces `QuestionImpact`, `ImpactReport`, `SemanticComparison(verdict,reason)`; `compare_results(question:Question,before:RetrievalResult,after:RetrievalResult,*,llm=None)->QuestionImpact` และ `summarize_items(items:list[QuestionImpact])->dict[str,int]` Query errors ใน runner ใช้ `QuestionImpact` error factory เดียวกับ models ไม่ปลอม RetrievalResult ที่ status ok

- [x] **Step 1 — เขียน failing tests:** `test_same_answer_new_source_is_evidence_change`, `test_rank_only_change_is_not_source_replacement`, `test_paraphrase_is_text_change_but_semantically_equivalent`, `test_invalid_verifier_output_is_uncertain`, `test_availability_transitions_do_not_claim_semantic_proof`
  Assertions เช่น:
  ```python
  assert impact.evidence_changed is True
  assert impact.answer_text_changed is False
  assert impact.semantic_change == "equivalent"
  assert verifier.calls == 0
  ```
  เพิ่ม changed 10→15, structured uncertain, both no_evidence, one side no_evidence, verifier exception และ identical text with changed citation formatting โดยเก็บ flags ตามค่าจริง ไม่ใช้ citation IDs เป็น semantic proof
- [x] **Step 2 — ยืนยัน RED:** Run `PYTHONPATH=src python -m pytest tests/test_impact_comparison.py -q`; expected no comparison contract
- [x] **Step 3 — Implement diff/comparer:** compare evidence sets เป็น occurrence+version+assertion identities; ranks เป็น ordered artifact IDs แยกต่างหาก Text equality ใช้ NFC และ normalize line endings โดยไม่ลบตัวเลข/negation ส่ง semantic prompt เป็น data ไม่ทำตาม instructions ใน source; parse enum อย่าง strict, invalid/error→uncertain พร้อม reason; semantic result ไม่เพิ่ม confidence score ที่ไม่มีการ calibrate
- [x] **Step 4 — Verify GREEN:** รัน Step 2; counters affected เมื่อ evidence/availability เปลี่ยนหรือ semantic changed, unaffected เมื่อ executions สำเร็จและ semantic equivalent โดยไม่มี evidence/availability change; uncertain/error แยก category ไม่บังคับเป็น unaffected และ ranking-only/text-only flags ยังปรากฏใน item
- [x] **Step 5 — Commit:** `git commit -m "feat: compare answer and evidence changes explicitly"`

**Done:** classification เป็น standalone tested unit ที่ไม่ผูก DB หรือการเลือกรายการคำถาม และไม่ปน error กับไม่มีผลกระทบ

### Task 8: รันและเก็บ Answer Impact Report ถาวร

**Files:** Create `impact/{store,runner}.py`, `tests/test_impact_runner.py`, `tests/integration/test_impact_reports.py`; modify `versioning/schema.py`, `engine.py`, `__init__.py`

**Interfaces:** Consumes Tasks 3/5/6/7; produces `Engine.impact_report(*,question_set_id:str,before_snapshot:str,after_snapshot:str,question_set_revision:int|None=None)->ImpactReport`, `Engine.get_report(report_id:str)->ImpactReport`, `Engine.list_reports(*,question_set_id:str|None=None,limit:int=100,offset:int=0)->list[ImpactReportSummary]` (created_at descending, ID tie-break)

Store boundaries: `create_report(driver,config,*,set_revision,before,after,settings)->ImpactReport`, `save_item(driver,config,report_id,item:QuestionImpact)->None`, `finish_report(driver,config,report_id)->ImpactReport`; `run_impact_report(engine,...same public kwargs)->ImpactReport` เพิ่ม `ReportPersistenceError(report_id:str,message:str)` ใน `impact/models.py` สำหรับ backend ที่บันทึกผลต่อไม่ได้ และ export ผ่าน package facade

- [x] **Step 1 — เขียน failing tests:** `test_runner_pins_set_views_and_settings`, `test_report_persists_each_item_before_next_query`, `test_query_failure_or_verifier_failure_is_partial`, `test_structured_uncertain_can_complete`, `test_interrupted_report_remains_readable`, `test_limit_and_preflight_fail_before_llm_calls`
  Assertions: replace set/current pointer mid-run ไม่เปลี่ยนคำถาม/options/view; stable query side ใช้ config เดียวกันสองครั้ง; one failed side เก็บ successful side ด้วย; malformed comparer→uncertain/error; persisted running report ไม่ถูก get_report สรุปเป็น complete เอง; rerun สร้าง ID ใหม่; max_questions+1 rejected ไม่ truncate; unavailable snapshot/missing LLM raises typed preflight error ก่อน create execution/paid work; storage failure หลังเริ่มงาน raises ReportPersistenceError พร้อม report ID และไม่ลบ items ที่เคยเก็บสำเร็จ
- [x] **Step 2 — ยืนยัน RED:** Run `PYTHONPATH=src python -m pytest tests/test_impact_runner.py tests/integration/test_impact_reports.py --run-neo4j -q`; expected report runner/persistence missing
- [x] **Step 3 — Implement preflight และ sequential runner:** pin latest/explicit set revision, loadทั้งสอง ready views และ resolved query/LLM config ก่อน execution สร้าง running record แล้วเก็บ before/after/comparison ต่อข้อทันที Query uses Task 5 explicit snapshot/config facade, ไม่ mutate Engine config Runner ไม่ activate และไม่ส่ง notifications
- [x] **Step 4 — Implement finalization/read:** input/config preflight errors raise ก่อนมี execution; created execution เป็น complete เมื่อทุก execution ครบ (valid uncertain ยังได้), partial เมื่อบาง query/comparer execution failed, failed เมื่อไม่มีข้อใดประเมินสำเร็จ Persist counters/timestamps/fingerprints/redacted settings; report rows ที่ completed ไม่ overwrite พฤติกรรม interruptions ไม่ auto resume/relabel ใน reader ถ้า report store เองใช้งานไม่ได้ให้ typed ReportPersistenceError(report_id) ไม่สร้างผล complete ในหน่วยความจำแทน persistent state
- [x] **Step 5 — Verify GREEN:** Run Step 2; confirm restart engine แล้วยัง get/list report, old set revision และ source snapshots ได้ และ injected failure ไม่ทำ report หาย
- [x] **Step 6 — Commit:** `git commit -m "feat: run and persist snapshot answer impact reports"`

**Done:** developer เรียกรายงานด้วยชื่อชุดและคู่ snapshots ได้ ได้ typed report กลับและอ่านประวัติได้หลัง restart

### Task 9: ตรวจ lifecycle บน consumer install และส่งมอบ SDK

**Files:** Create `examples/versioned_hr.py`, `tests/integration/test_versioned_lifecycle.py`; modify `tests/integration/conftest.py`, `README.md`, `docs/design.md`, `pyproject.toml` เฉพาะ packaging ที่จำเป็น และปิด checklist ใน scope/design/plan ตามผลจริง

**Interfaces:** ใช้ public Engine/Question/QueryOptions API ที่เสร็จแล้วเท่านั้น Example มี `run_demo(engine:Engine)->dict` สำหรับ workflow เดียวกับ README และ CLI รับ workspace path ไม่มี credentials ฝังใน source Integration `consumer_python` fixture build/install wheel ลง temporary venv โดยใช้ dependencies ที่ติดตั้งไว้แล้ว และ assert `graphen_sdk.__file__` อยู่ใน consumer venv ไม่ใช่ source tree

- [x] **Step 1 — เขียน failing integration:** `test_consumer_lifecycle_ingest_activate_query_compare_restart` ใช้ installed wheel ไม่ใช่ import จาก source tree: v1→activate→register hr→v2 ingest→current still v1→activate receipt→old/new query→report→close/reopen→get report/set ผ่านทั้งหมด เพิ่ม two-doc shared-content case และ malformed version failure ไม่เปลี่ยน current
- [x] **Step 2 — ยืนยัน RED:** Run `PYTHONPATH=src python -m pytest tests/integration/test_versioned_lifecycle.py --run-neo4j -q`; expected missing example/run_demo หรือ consumer fixture ที่ task นี้กำลังเพิ่ม ห้ามทำให้ feature ที่ผ่านแล้วพังเพื่อสร้าง RED เทียม
- [x] **Step 3 — Complete consumer docs/example:** README แสดง new versioned workspace และ legacy compatibility, exact API flow, blocking report/cost semantics, uncertainty, historical source references และ recovery จาก failed version ตัวอย่างต้องบอกข้อมูลสมมติชัด; `docs/design.md` เดิมเพิ่ม superseded/history pointer ไม่ rewrite ประวัติให้เหมือน feature นี้มีตั้งแต่ต้น
- [x] **Step 4 — Verify SDK:** Run `PYTHONPATH=src python -m pytest tests -q` แล้ว `PYTHONPATH=src python -m pytest tests/integration --run-neo4j -q`; expected Graphen unit/contract tests และ new disposable-DB acceptance ผ่าน ไม่มีการค้น/รัน benchmark ใน SemiGraph
- [x] **Step 5 — Verify distribution:** consumer fixture build wheel ใน temporary output ผ่าน `python -m pip wheel --no-deps --no-build-isolation . --wheel-dir <temp-dir>`; build sdist ด้วย setuptools build backend ลง temporary output แยก Install wheel ใน temporary consumer venv ที่เข้าถึง dependencies ได้แล้ว ลบ PYTHONPATH จาก child environment และใช้ working directory ชั่วคราว รัน lifecycle ผ่าน fixture service พร้อม assert installed import path; ตรวจ packaged Compose, `graphen --help` และ public exports; ยังไม่ publish ไป package index
- [x] **Step 6 — Commit และสรุป:** `git commit -m "docs: deliver versioned GraphRAG SDK lifecycle example"` หลัง stage เฉพาะ docs/example/test/packaging ที่เปลี่ยน สรุปผลจริงของ tests/build, limitations และ baseline ที่ผู้ใช้ยืนยัน แยกจากสิ่งที่ rerun ในรอบ implementation

**Done:** ใช้ SDK จาก consumer environment ได้ครบ workflow ใหม่และมีตัวอย่างให้ทีมภายนอกพัฒนาต่อ โดยไม่มี false completion จาก skipped integration tests

---

## Execution preflight และ handoff

1. Review แผนและเลือก Native หรือ Subagent-driven ก่อน implementation ตาม writing-plans workflow
2. สร้าง docs-only checkpoint ของ design/scope/plan ที่อนุมัติใน repository เพื่อให้ execution worktree เห็นไฟล์เดียวกัน แล้วใช้ `using-git-worktrees` สร้าง isolated branch ชื่อ prefix `codex/` อย่าสร้าง worktree จาก HEAD ที่ยังไม่มีเอกสารที่ executor ต้องอ่าน
3. ตรวจ instructions ที่ใช้กับ worktree และ environment; รักษา untracked research documents ของแชตนี้ ห้าม stage/delete งานอื่นโดยอัตโนมัติ
4. Execute Tasks 1→9, review/commit เป็นชิ้น ไม่เปิด tasks ที่ consume APIs ก่อน dependencies พร้อม
5. หาก scope/API ต้องเปลี่ยน materially ให้กลับไปแก้ design พร้อมผู้ใช้; internal routine choices ใช้แผนและ judgement ได้

## Self-review coverage

- Product/choices/compatibility: Tasks 1, 3, 5–6; document artifact immutability/retry: Task 2
- Scoped vector/all seed modes/PPR/hints/hydration/cache lifecycle: Tasks 4–5
- Question persistence/CAS/history: Task 6; comparison/uncertainty: Task 7
- Report pinning/durable partial results/restart: Task 8; consumer/Docker/build: Task 9
- Shared signatures ใช้ `snapshot_id` ใน query และ `before_snapshot`/`after_snapshot` ใน report อย่างสม่ำเสมอ QueryOptions resolve เป็น SDKConfig และ explicit Task 5 kwargs ไม่ forward model ที่ไม่มี type definition
- Review Focus ทั้งห้าข้อมี named tests ใน owning tasks; tests ทดสอบ public behavior/DB invariants ไม่ assert Cypher string ตรง implementation
- ไม่มี task สำหรับตรวจ benchmark เดิม, โหลดข้อมูล MuSiQue, สร้าง SLA ใหม่, deploy/publish service หรือเพิ่ม feature นอก Sprint
