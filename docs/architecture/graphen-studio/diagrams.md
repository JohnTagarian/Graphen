# Architecture diagrams — Graphen Studio

Date: 2026-12-05 · Status: proposed Sprint 2 design · Source inspected: `0286018`.

[Open the Drawdy board](https://drawdy.io/?canvas=6b040960c301bb4a4b060eff)

Uses the previously empty board named `Nov 23, 2026`, renamed `Graphen Studio — Sprint 2 · HLD / LLD`. The iRAP and PoC boards were not edited. Diagram elements are native editable Drawdy shapes, text and connectors.

| Frame | What it explains | Canonical detail |
|---|---|---|
| 01 · HLD — System context | Local user/Dev, Studio system boundary, dedicated Neo4j, external LLM/model registry and optional host SDK consumer | [HLD §1–3](hld.md) |
| 02 · HLD — Components & deployment | Compose init, UI/API, SQLite/files, serial worker, SDK catalog adapter, Engine, local embedding and Neo4j ownership; Tech Stack names and official-source logos | [HLD §2–6 including Tech Stack §2.1](hld.md) |
| 03 · LLD — Class diagram (proposed) | Proposed Studio services/persistent records plus existing SDK Engine and evidence/result models; dependencies, associations and selected multiplicities | [LLD §1–6](lld.md), [SDK contracts K-09](contracts.md) |
| 04 · LLD — Activity: import → activate → query | Swimlanes for user/API/worker/SDK; preview and cost confirmation, queued import, ready/failed branch, explicit CAS activation, snapshot query and evidence rendering | [LLD §3–6](lld.md), [K-03..06](contracts.md) |

Read top-left → top-right → bottom-left → bottom-right. Purple = Studio application, blue = SDK/runtime, teal = persistent Studio/RAG data, orange = people/external systems. Class diagram dashed arrow = dependency; solid = association; diamond = composition. Compartments contain name, attributes, operations or constraints. Activity uses initial/final circles, actions, decision diamond and guarded yes/no edges.

Studio classes are proposals, not existing implemented classes: DocumentService → documents.py; ConfigurationService → configuration.py; JobService/JobRepository → jobs.py/storage.py; Worker → worker.py; SDKAdapter → sdk_adapter.py. Upload, ConfigGeneration, PreparedManifest, ImportBinding, Job and QueryRun represent the persisted Studio structures defined in LLD. Existing SDK classes are Engine, RetrievedChunk, EvidenceSource and RetrievalResult. Snake-case field/method names follow the Python SDK where applicable; abbreviated signatures do not override Contracts.

HLD Tech Stack logos (React, TypeScript, Vite, Python, FastAPI, Neo4j, SQLite, Docker) come from official project pages/assets and were uploaded as PNGs into Drawdy. They label technologies, not tested implementation or endorsement. [Asset sources](assets/tech-stack/README.md) retains provenance and preparation details.

Activity precondition is an already configured workspace. Setup/provider tests and Impact execution use the same queue/state contracts but are not expanded into separate activity flows. Failure annotations retain interruption/typed errors without suggesting automatic replay. The diagrams do not claim every wire, field or failure path is enumerated; Contracts and LLD remain authoritative.
