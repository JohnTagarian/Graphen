# Graphen Studio — HLD

**Implementation update — 2026-12-06:** ผู้ใช้อนุญาตให้ Implement ตาม Sprint 2 plan แล้ว สถานะ draft/proposed ด้านล่างเก็บเป็นประวัติรอบออกแบบ ผล runtime/ขอบเขต alpha ปัจจุบันดู [validation](../../sprint-02-validation.md) และ [test evidence](../../evidence/sprint-02/README.md).

Date: 2026-12-05 · Status: Draft · Inspected source: `0286018`.

HLD (High-Level Design) อธิบายส่วนประกอบ หน้าที่ เจ้าของข้อมูล และเส้นทางการทำงานของระบบ รายละเอียด payload อยู่ใน [Contracts](contracts.md); algorithm/module/state อยู่ใน [LLD](lld.md). [Decisions](design-decisions.md) records alternatives and authority.

Visual companion: [Drawdy — Graphen Studio HLD/LLD](https://drawdy.io/?canvas=6b040960c301bb4a4b060eff), frames 01 (System context) and 02 (Components/deployment). [Diagram guide](diagrams.md) records the scope and notation. These are proposed Sprint 2 diagrams, not runtime evidence.

## 1. Product boundary and requirements

Confirmed goals: local browser GUI; Docker already installed; one-command start; import documents, inspect status, ask questions, inspect evidence. Sprint 1 SDK remains the domain engine.

| ID | Requirement | Authority |
|---|---|---|
| R-01 | GUI setup from fresh installation without editing YAML/Python; truthful readiness | User goal; workflow proposed |
| R-02 | Upload, preview and ingest files | User goal; TXT/MD/text-PDF formats proposed |
| R-03 | Show versions/current and explicit activation | Inherited Sprint 1 semantics; GUI scope proposed |
| R-04 | Persistent job states and actionable failures | User status goal; durability mechanics proposed |
| R-05 | Playground with snapshot-scoped graph/vector retrieval and optional answer | User query goal; controls proposed |
| R-06 | Trace answer to exact retrieved text and document/version | User evidence goal; page mapping proposed |
| R-07 | GUI question sets and two-snapshot impact comparison | Designer proposal to expose Sprint 1 |
| R-08 | Host SDK config/example for the same corpus | Designer proposal for Dev handoff |
| R-09 | Existing SDK consumers remain compatible | Inherited project constraint |

Proposed operating envelope: one operator/one newly created workspace/one serial SDK worker; local Docker Engine on Linux is first acceptance platform. UI English first; Unicode input throughout. No fixed model-quality, response-time, throughput, or corpus-scale target was supplied. Limits below bound alpha operations; they do not establish an SLA.

Out of scope: shared/LAN deployment and accounts, Desktop installer, existing workspace/remote DB connection, OCR/DOCX/connectors, graph visualization/editing, new retrieval algorithms, auto activation by effective date, notifications, deletion/GC, report resume, benchmark reruns.

## 2. Context and components

```mermaid
flowchart LR
  User[Local user / Dev] --> Browser[Browser]
  Browser --> API[Studio API + static React UI]
  API --> Queue[(SQLite jobs / metadata)]
  API --> Files[(Uploads / prepared text / config)]
  Worker[One supervised worker process] --> Queue
  Worker --> Files
  Worker --> SDK[Graphen SDK]
  API --> Reader[SDK catalog reader]
  Reader --> Neo[(Dedicated Neo4j + APOC/GDS)]
  SDK --> Neo
  SDK --> Emb[Local embedding model/cache]
  SDK --> LLM[Configured provider]
  Dev[Optional host Python consumer] --> Neo
```

| Component | Owns | Must not own |
|---|---|---|
| React UI | Forms, navigation, temporary input, polling and rendering | API keys after save, authoritative job/corpus state |
| FastAPI | Input validation, local-session boundary, file streaming, config candidates, enqueue/read endpoints | Blocking SDK execution on request/event loop |
| Worker supervisor | Single worker lifetime, exclusive installation lock, restart/interruption recovery | Automatic replay of paid work |
| Worker | FIFO execution, SDK Engine lifetime, stage/result commits, config/snapshot pinning | Hand-written replacement for SDK domain transitions |
| SQLite + files | Jobs, uploads, immutable prepared manifests, saved queries, config generations, labels | Authoritative current/version/report status |
| SDK + Neo4j | Versions/occurrences/current/snapshots/question revisions/reports/retrieval | File parsing and GUI operational queue |

Dependency direction: UI → Studio API → application services → SDK public APIs; SDK never imports Studio. Catalog additions stay inside SDK, with parameterized queries and typed records. Studio is an optional distribution extra; installing core SDK does not install a web server/frontend/parser.

### 2.1 Tech Stack

ตารางนี้ระบุ stack และหน้าที่ของแต่ละชั้น โดยแยก **มีใน SDK แล้ว** ออกจาก **เสนอเพิ่มใน Studio** การเพิ่มตาราง/โลโก้ไม่เปลี่ยนสถานะ Design จาก Draft เป็น Accepted; เหตุผลและทางเลือกแบบเต็มอยู่ใน [DC-02..07](design-decisions.md)

| Layer | Technology | หน้าที่และเหตุผล | สถานะ |
|---|---|---|---|
| Frontend | <img src="assets/tech-stack/react.png" width="40" alt="React"> **React + TypeScript** <img src="assets/tech-stack/typescript.png" width="36" alt="TypeScript"> | Forms, job state, preview, evidence และ report views; TypeScript ช่วยกำหนดรูปแบบข้อมูลให้ตรง API | เสนอเพิ่ม — DC-03 |
| Frontend build | <img src="assets/tech-stack/vite.png" width="100" alt="Vite"> **Vite** | Build UI เป็น static assets แล้วให้ FastAPI serve จาก origin เดียว; Node ใช้ตอน build ไม่ใช่ server เพิ่มใน runtime | เสนอเพิ่ม — DC-03 |
| Python runtime | <img src="assets/tech-stack/python.png" width="36" alt="Python"> **Python 3.12 target** | API/worker ใช้ Python และเรียก SDK โดยตรง; เสนอ 3.12 เป็น baseline ของ Studio สอดคล้องกับ environment ที่ใช้พัฒนาเดิม | SDK รองรับ >=3.11; Studio 3.12 เป็นข้อเสนอ |
| HTTP API | <img src="assets/tech-stack/fastapi.png" width="125" alt="FastAPI"> **FastAPI + Uvicorn** | FastAPI รับ request/validate/session/ไฟล์และเสิร์ฟ UI; Uvicorn รัน ASGI หนึ่ง process เพื่อคุม supervisor/worker | เสนอเพิ่ม — DC-03/04 |
| Data contracts | **Pydantic 2** | กำหนด input/output และ typed SDK records; ไม่ปล่อย dict ที่ไม่มี schema ข้าม boundary | SDK มีแล้ว; Studio ใช้ต่อ |
| Background execution | **Python process + SQLite FIFO** | Worker หนึ่งตัวรัน blocking SDK jobs; API อ่านสถานะต่อได้; ไม่เพิ่ม Redis/Celery ในขอบเขตนี้ | เสนอเพิ่ม — DC-04 |
| Studio metadata | <img src="assets/tech-stack/sqlite.png" width="100" alt="SQLite"> **SQLite / Python sqlite3 / WAL** | Jobs, uploads, config generations และ saved queries; อยู่บน local persistent volume ไม่ใช้เป็น DB หลักของ graph | เสนอเพิ่ม — DC-04/05 |
| RAG engine | **graphen-sdk 0.1.0a0** | Extraction, immutable versions, activation, snapshot-scoped retrieval และ Impact Reports; GUI ไม่ทำ domain logic ซ้ำ | มีแล้ว; catalog/helper/callback เป็นส่วนขยายที่เสนอ |
| Graph database | <img src="assets/tech-stack/neo4j.png" width="110" alt="Neo4j"> **Neo4j Community + APOC + GDS** | Neo4j เก็บ corpus/version/snapshot/report; APOC รองรับ graph operations; GDS ทำ Personalized PageRank | มีแล้ว; packaged Compose ใช้ Neo4j 2025.04 Community ที่ pin digest |
| Local embeddings | **Sentence Transformers / PyTorch** | Encode chunks/queries ในเครื่องและ cache โมเดล; ผู้ใช้เลือก model/revision/dimension ก่อนตรึง workspace identity | Ingestion extra มีแล้ว; คุณภาพหลายภาษาขึ้นกับโมเดลที่เลือก |
| LLM / existing agents | **LangChain adapters / LangGraph** | ใช้ provider/model configuration เดิมกับ OpenAI, OpenRouter หรือ OpenAI-compatible endpoint; Agent มีใน SDK แต่ GUI controls เลื่อนออก | มีแล้ว; ไม่เพิ่ม Agent algorithm ใน Sprint 2 |
| File preparation | **pypdf + UTF-8 text parser + deterministic chunker** | อ่าน text PDF/TXT/Markdown, normalize และแบ่ง chunk พร้อม mapping หน้า/index ก่อนส่ง SDK; ไม่ทำ OCR | เสนอเพิ่ม — DC-06 |
| Delivery / persistence | <img src="assets/tech-stack/docker.png" width="75" alt="Docker"> **Docker Engine + Compose v2 + volumes** | รัน init/Studio/Neo4j จากคำสั่งเดียว เก็บ data/models/files ข้าม restart; ผู้ใช้ไม่ต้องสร้าง host Python/Node env | Docker/one-command ยืนยันแล้ว; packaging รายละเอียดยังเสนอ |

Frontend styling/component library ยังไม่ล็อก และไม่ใช่ dependency ที่มีแล้วใน repo ส่วน CSS/components ของ UI ให้เลือกใน implementation โดยคง API/flow ตามแบบนี้

**Version policy:** `pyproject.toml` และ packaged Compose เป็นหลักฐานของ SDK ปัจจุบัน; Python 3.12 และ web stack เป็น target ของ Studio ที่ยังไม่ Implement ต้องตรวจ compatibility แล้ว pin exact versions/lockfiles และ image digests ในขั้น implementation ไม่ใช้โลโก้หรือชื่อเทคโนโลยีเป็นหลักฐานว่าทดสอบ integration แล้ว

**Logo sources:** ใช้ภาพจากหน้าเว็บ/brand page ทางการของแต่ละโครงการ เก็บต้นฉบับและ PNG สำหรับแสดงผลไว้ใน `assets/tech-stack/`; SVG บางภาพดึงจาก inline artwork ของเว็บแล้วแปลงเป็น PNG โดยไม่วาดโลโก้ขึ้นใหม่ รายการ URL/วิธีเตรียมภาพอยู่ใน [Asset sources](assets/tech-stack/README.md) และ [sources.json](assets/tech-stack/sources.json) ตรวจเมื่อ 2026-12-05

## 3. Deployment and startup

Target command, proposed and not yet implemented:

```bash
docker compose -f studio.compose.yaml up -d --build
```

User obtains the delivered folder, installs/starts Docker, runs the command, opens `http://127.0.0.1:17300`. No host Python/Node. Initial build/image/plugin/model downloads require internet/disk. Docker-not-running or host-port collision happens before browser availability and must have terminal/README instructions.

Compose services: (1) `studio-init`, one-shot from Studio image; (2) `neo4j`, pinned existing compatible base plus credential-reading wrapper; (3) `studio`, API/static UI and supervised worker. Init must complete before other services; Studio does not wait for DB readiness to serve setup/status. Verify upstream Neo4j entrypoint path at implementation; wrapper reads one credential file, exports `NEO4J_AUTH`, then execs upstream command. No Docker API/socket access in containers.

Persistent volumes: installation metadata/config/uploads/SQLite; embedding cache; Neo4j data; Neo4j logs; Neo4j plugins; dedicated generated Neo4j secret directory (read-only to Neo4j). Init generates ID/password only if absent. Bootstrap manifest commits last; incomplete initialization continues using already-created identity/secret, never regenerates credentials over an existing data store. Unknown incompatible data fails visibly. Normal stop is `docker compose -f studio.compose.yaml down`, retaining volumes.

Proposed stable project name `graphen-studio`; second installation requires an explicit project/port override and distinct volumes. `STUDIO_PORT=17300` and `STUDIO_BOLT_PORT=17687` are optional Compose interpolation overrides, not required setup. One-command override example: `STUDIO_BOLT_PORT=18687 docker compose -f studio.compose.yaml up -d --build`. API reads actual configured ports for exported host config.

Only host loopback ports: Studio HTTP, Neo4j Bolt for optional SDK handoff. Neo4j HTTP Browser unpublished. Internal SDK uses `bolt://neo4j:7687`; host config uses loopback/published Bolt port. Browser uses same-origin `/api/v1`. Document text used by extraction/answer/report can leave the machine for the configured provider; the setup explains that fact.

## 4. State ownership and invariants

1. Ingesting a version never changes current. Only explicit SDK activation changes it, using expected-current compare-and-set.
2. Failed/incomplete version is never activatable. Partial artifact writes are not a ready document version.
3. Snapshot is the whole selected corpus; saved queries/reports preserve exact snapshot IDs. No silent fallback to current.
4. Original files, normalized pages and prepared chunks are immutable once referenced by a job. Retry reuses exact input/source/config identity.
5. Shared chunk artifacts can have several occurrences; evidence resolves by document/version/input_index as well as returned chunk identity.
6. Neo4j and SQLite do not share an atomic transaction. Durable job outcome can be unknown after a crash; reconciliation never invents success.
7. Every job uses a config generation; embedding fingerprint is locked before first SDK setup attempt. Before setup, catalog APIs cannot invoke Engine.setup implicitly.
8. No replay of interrupted or queued paid work on process restart. Job status and SDK report/version state are displayed separately.
9. Only one Studio worker per installation. External host SDK writes can still compete; SDK conflicts/leases remain authoritative.

## 5. Main user/runtime flows

Navigation proposal: Setup/Overview, Documents, Activity, Playground (with evidence panel), Impact, Developer. These are capabilities, not a visual design or implemented screens.

Setup: bootstrap → browser available → create immutable config candidate (key stored write-only) → explicit small provider test → setup job validates/loads embedding and dimension → pin identity → SDK setup/index checks → promote active config generation → show independently known DB/plugin/index/model/provider states. A failed provider test does not initialize or pin the SDK schema. After embedding pin, provider/key settings can change when queue idle; embedding cannot.

Import: upload → prepare job (parse/normalize/chunk) → preview exact chunks/warnings → explicit ingestion confirmation/model-cost notice → SDK ingestion job → ready/failed outcome → separate select-current action. User can pick an existing document and supply a new version label. No automatic semantic ordering or overwrite of an immutable version.

Query: submit with current or explicit snapshot → queued → worker captures current snapshot if omitted → `Engine.query(snapshot_id=...)` → save entire result/settings/timing → completed → render evidence from that result. Default graph/none/answer/top_k=5. Direct chunk-only mode works without a configured LLM after corpus setup. GUI Agent controls deferred; SDK Agent APIs unchanged.

Report: manually create/edit a question set → select persisted before/after snapshots → pin question revision at submission → worker calls SDK report with early-ID callback → UI reads persisted report items while running → shows SDK complete/partial/failed and independent uncertainty/errors. Retrying is a new execution; previous report is preserved.

Developer: explicit non-secret config/example download, separate explicit generated DB-secret download, user supplies their LLM key. Installed host SDK consumer reaches the same corpus and selected snapshot. Files have host paths/URI, not container paths. Core Studio use does not require this optional host SDK installation.

## 6. Quality and failure scenarios

| Scenario | Expected design response |
|---|---|
| Refresh/close browser during ingestion | Worker keeps running; later status reads persisted job |
| One report occupies worker | New query waits visibly; catalog/status requests remain available; no simultaneous-query promise |
| Worker/container crashes | Running and queued records become interrupted; explicit retry/reconciliation; persisted SDK data remains readable |
| Change config while job pending | 409; no mixed-generation execution |
| External SDK changes current first | Activation CAS fails; UI refreshes and requires fresh intent |
| PDF has no text/uncertain reading order | Reject empty extraction; warn/preview mixed or questionable text; no OCR claim |
| Model/provider unavailable | Specific status/job error, prior ready/current data preserved |
| Neo4j alive but APOC/GDS/index missing | Separate capability failure; never report query-ready just because container runs |
| Report stored but job result missing | SDK catalog still exposes report; linked early ID when known, otherwise orphan surfaced without guessed association |
| Missing Studio original for SDK-ingested data | Show retrieved text and source metadata; original/page link unavailable |

Budgets proposed: 20 MiB/file, 200 PDF pages, 5 million normalized code points, 1000 chunks/import, 100 Studio report questions, 20 queued jobs. No silent truncation. Startup readiness and SDK lease/provider timeouts use SDK settings/observed stage, not invented completion estimates. LLD defines local SQLite timeout and graceful-stop budget.

## 7. Boundaries for planning

HLD chooses components/data ownership and accepted limitations; [contracts](contracts.md) fixes shared schemas/errors/retry/pinning semantics; [LLD](lld.md) fixes state transitions, algorithms and module responsibilities. UI visual styling, exact library pins, upstream entrypoint validation and fixtures remain implementation work. Multilingual model selection/quality is user-configured and must not be represented as validated merely because Unicode parsing works.
