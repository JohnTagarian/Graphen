# Graphen Studio — Design decisions

Date: 2026-12-05 · Status: Draft for design approval · Source: local `main`, `0286018`.

Product authority: [Sprint 2 brief](../../superpowers/specs/2026-12-05-graphen-studio-sprint-02-design.md). Architecture authority: this directory, in order [HLD](hld.md) → [Contracts](contracts.md) → [LLD](lld.md) → [Review/handoff](review-and-handoff.md). These documents describe proposals, not implemented behavior.

Existing SDK invariants are inherited from code and Sprint 1. Only topology and Docker prerequisite have explicit user acceptance. User delegated proposing the rest of the design; material proposals below are presented for approval, not recorded as user decisions.

## DC-01 — Product topology

- Question: where does Studio run?
- Drivers: personal/enterprise developers need import/status/query/evidence with easy setup; SDK already Python/Neo4j.
- Alternatives: local browser; Desktop installer with OS packaging/update work; shared server requiring accounts, permissions and concurrent tenancy design.
- Decision: local browser. User explicitly selected it in this conversation.
- Status/authority: **Accepted — user**. One operator/one workspace per installation is an additional proposed scope limit.
- Revisit: shared access or native installer becomes a requirement.

## DC-02 — Startup and deployment

- Question: how to start the browser application and Neo4j without a host Python environment?
- Alternatives: host Python/Node and external DB (more setup); Compose with SDK dependencies and Neo4j (Docker prerequisite, first-download cost); fully packaged Desktop (DC-01 rejected for now).
- Recommendation: Docker Compose, one command from the delivered folder, persistent volumes; ephemeral init plus Neo4j plus Studio. Studio must open while DB is warming up. No Docker socket in Studio.
- Status/authority: **Docker prerequisite and one-command goal accepted — user**; service/volume mechanics **Proposed — designer**.
- Cost: downloading/building images and embeddings; GUI cannot fix Docker-not-running before its own container starts. README/terminal message covers that boundary.
- Revisit: public package distribution, platform support, or existing-DB integration required.

## DC-03 — GUI and API stack

- Question: how to build the stateful GUI while reusing the SDK?
- Alternatives: React/TypeScript + FastAPI (separate frontend build, explicit API/state); server-rendered Python (fewer frontend build parts, richer interaction requires additional conventions); prototype dashboard framework (fast prototype, larger framework-specific UI constraints).
- Recommendation: React + TypeScript + Vite build; FastAPI serves static frontend and `/api/v1` at one origin. Python runtime directly uses the SDK; no duplicate retrieval service.
- Evidence: current Engine is synchronous Python; official Vite build docs support static build output. Choice is design judgment, not a measured superiority claim.
- Status/authority: **Proposed — designer**, approved only with the design pack.
- Revisit: primarily static forms or a team-maintained frontend standard changes the maintenance trade-off.

## DC-04 — Long jobs and durability

- Question: how to keep web requests responsive during blocking extraction/query/report calls?
- Alternatives: request-bound tasks (minimal setup, weak restart ownership); SQLite queue + one supervised process (explicit interruption, serial throughput); Redis/Celery (extra services, supports more distributed workloads).
- Recommendation: SQLite durable job records, one worker child process; all SDK executions serialize, read APIs stay separate. No automatic replay/resume after restart. Poll status every 2 seconds.
- Evidence: inspected SDK ingestion/report loops block; SDK report items already checkpoint in Neo4j. FastAPI background-task docs do not promise durable job delivery. SQLite WAL requires shared local storage; do not place it on NFS/SMB.
- Status/authority: **Proposed — designer**. Accept waiting behind a long report; no concurrent-answer promise.
- Revisit: more than one worker/installation, mandatory cancellation/resume, or measured waiting time becomes unacceptable.

## DC-05 — Data ownership and SDK additions

- Question: where are documents, reports and GUI operational data authoritative?
- Alternatives: replicate corpus state in SQLite (drift); direct UI-specific Cypher (duplicate domain logic); additive public SDK catalog APIs with Studio operational metadata separately.
- Recommendation: SDK/Neo4j owns corpus/current/snapshots/question sets/reports; Studio files + SQLite own uploads/prepared text/jobs/query history/settings generations. Add read-only SDK catalogs and optional early report-ID callback. Exact contracts: K-09.
- Status/authority: **Proposed — designer**. No breaking changes or migration of existing SDK workspaces.
- Revisit: a remote SDK service becomes the integration boundary.

## DC-06 — Parsing and chunking

- Question: what input fidelity is realistic for this Sprint?
- Alternatives: UTF-8 text plus pypdf and deterministic page-local chunking (small dependency/scope, limited PDF reading order/tables); OCR/layout pipeline (more file coverage, more models/dependencies); prepared chunks only (cannot deliver file import UX).
- Recommendation: TXT, Markdown and text PDF; preview and explicit import; no OCR/DOCX this Sprint. Exact chunk algorithm and provenance: LLD §3.
- Evidence: pypdf official docs state it is not OCR and PDF extraction can lose reading-order structure. No parser-quality claim for arbitrary organizational PDFs.
- Status/authority: **Proposed — designer**. Accept page-local character chunks and preview fidelity limits.
- Revisit: representative documents need OCR, tables, multilingual segmentation or connectors.

## DC-07 — Configuration consistency

- Question: how to avoid changing model/config halfway through a report/import?
- Alternatives: overwrite a shared YAML live (mixed inputs); immutable config generations with controlled activation (extra metadata, reproducible jobs); many independently mutable per-job settings (larger UX).
- Recommendation: candidate generation → explicit tests/setup → active generation; jobs pin it; reject settings changes while jobs are pending. Pin embedding identity before first SDK setup attempt; changing it afterwards needs a new workspace.
- Evidence: SDK manifests include LLM config and embedding fingerprint; Engine live reconfiguration is not a supported workflow. API key contents are not part of SDK extraction identity, while provider/model/base URL/key-reference names are.
- Status/authority: **Proposed — designer**.
- Revisit: independent extraction/answer models or hot settings changes become requirements.

## DC-08 — Scope of localhost protection

- Recommendation: bind host ports to loopback, same origin, Host validation, session + CSRF protection, escaped user/model text, bounded uploads and path-safe generated IDs. No enterprise authentication claim.
- Alternatives: unauthenticated arbitrary-origin API is insufficient for a browser API storing keys; enterprise IAM is outside this deployment scope.
- Status/authority: **Proposed — designer**; details in K-01. Revisit before any LAN/shared deployment.

## Evidence register

Source read at `0286018`: `cli.py`, `config.py`, `database.py`, `engine.py`, versioning ingestion/models/store/views/identity/schema, ingestion extract/identity/models, question models/store, report runner/store/models, retrieval result/query, and packaged Compose. No code or acceptance tests changed for this design.

Official docs read 2026-12-05:

- [Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/)
- [FastAPI background tasks](https://fastapi.tiangolo.com/tutorial/background-tasks/)
- [Vite production build](https://vite.dev/guide/build)
- [pypdf extraction limits](https://pypdf.readthedocs.io/en/stable/user/extract-text.html)
- [SQLite WAL](https://www.sqlite.org/wal.html)

These sources support capabilities/limits. Component choices, queue bounds, parser budgets and user flows are designer proposals. Exact library/base-image versions and lockfiles are implementation decisions to verify against this pack.
