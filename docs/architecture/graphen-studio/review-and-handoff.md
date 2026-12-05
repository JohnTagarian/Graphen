# Graphen Studio — Review and handoff

**Implementation update — 2026-12-06:** ผู้ใช้อนุญาตให้ Implement ตาม Sprint 2 plan แล้ว สถานะ draft/proposed ด้านล่างเก็บเป็นประวัติรอบออกแบบ ผล runtime/ขอบเขต alpha ปัจจุบันดู [validation](../../sprint-02-validation.md) และ [test evidence](../../evidence/sprint-02/README.md).

Date: 2026-12-05 · Status: Reviewed technical draft, awaiting user design approval · Source: `0286018`.

This is architecture review, not implementation/runtime validation. Only documentation changed; existing untracked `docs/sprint-01-human-review-draft.md` remains outside this work. No dependencies installed, services started, product code changed, tests/benchmarks run, KB edited, or Linear written by this design work.

## 1. Requirement → design → contract → verification

All verification scenarios below are proposed acceptance checks, not passing results. Use dedicated disposable Studio storage/Neo4j; preserve existing user workspaces. Paid model pilot requires an explicit run decision later.

| Requirement/source | Design / decision | Contract | Observable verification scenario | Evidence/status |
|---|---|---|---|---|
| R-01, user easy setup/local/Docker | HLD §3/5, LLD §2, DC-01/02/03/07 | K-01/02 | Fresh Linux Docker folder → one command → UI reachable during DB warmup → configure model/provider/key → actual independent readiness; no YAML or host Python required; restart preserves generated DB auth | Proposed; existing SDK setup inspected |
| R-02, user import | LLD §3, DC-06 | K-04 | TXT/MD/text-PDF preview equals exact ingested text; parser config deterministic; separate equal-byte uploads keep their own names/original downloads; source hash/page/index correct; empty/encrypted/oversized rejected; warnings acknowledged; no paid extraction before import confirm | Proposed |
| R-03, inherited Sprint 1 + GUI proposal | HLD invariant 1–3, LLD §5 | K-04/05/09 | Activate v1 → ingest v2 leaves v1 current; activate v2 with stale expected current fails; failed version cannot activate; snapshot v1 stays v1 | SDK semantics inspected, GUI check proposed |
| R-04, user status | HLD failure scenarios, LLD §4/5, DC-04 | K-03 | Refresh while job running does not submit again; same idempotency key creates one job; worker kill/restart interrupts queued/running without replay; contradictory partial/failed outcomes not called completed | Proposed |
| R-05, user query | HLD §5, LLD §5/6 | K-06 | Graph/vector and chunks/answer show saved snapshot/settings; query behind report visibly queued; no_evidence distinct; explicit old snapshot never falls back; provider error actionable | Existing SDK results inspected, UI check proposed |
| R-06, user evidence | LLD §3/6, DC-05/06 | K-06/08/09 | Every active citation points to returned chunk; same text in two documents keeps both occurrences; page links use exact index mapping; external SDK data without Studio file still shows source/text; raw HTML escaped | Proposed |
| R-07, designer Impact UI | HLD §5, LLD §4/5/6, DC-05 | K-07/09 | Question revision and both snapshots fixed; text equality with changed evidence distinct; uncertainty vs execution error distinct; partial report retained; early report-ID link survives UI refresh; callback failure runs no questions | Existing SDK report checkpoints inspected; additive callback proposed |
| R-08, designer Dev handoff | HLD §3/5, LLD §6 | K-08 | Separate installed consumer uses exported host config and explicit generated DB secret to query same snapshot; exported example/API read response contains no key; no container filesystem paths leak into host config | Proposed |
| R-09, SDK compatibility | HLD dependency direction, DC-05 | K-09 | Existing Engine/CLI consumer signatures/outputs remain valid; optional Studio install not required by core; manifest helper exactly equals default ingest manifest for Unicode/source/config cases; callback None unchanged | Proposed |
| Config/run consistency, inherited identity | LLD §2/4/5 | K-02/03/04/09 | Config edit/enqueue race yields one accepted generation; after partial setup embedding immutable; failed import retries under new key-only generation with identical manifest, model change requires new version; original binding generation remains audit history; no catalog initializes unconfigured SDK | Proposed |
| Local browser boundary, DC-08 | HLD §3, LLD §2/6 | K-01/04/08 | Loopback binding, Host/origin/CSRF rejection, generated-path access, XSS text, upload limits, write-only key, explicit secret export | Proposed |
| Startup/recovery, DC-02/04 | HLD §3/6, LLD §2/4/5 | K-02/03 | Docker absent/port occupied gives terminal guidance; incomplete bootstrap retains identity/secret; conflicting DB not reset; worker supervisor never overlaps old worker; catalog/status do not claim DB capability from container liveness | Proposed |

## 2. Review findings and resolutions

The original consolidated brainstorming draft received a fresh builder check using Terra/xhigh with no material unanswered question. This split architecture pack refines its contracts and supersedes its technical sections; it receives another focused consistency check before delivery.

Designer self-review found and resolved:

1. **Accidental schema initialization from catalog reads:** existing Engine read methods call setup. K-05 and LLD gate catalog calls until explicit setup/pin completes; status uses independent observation.
2. **Weak recovery match by version name:** a ready version is insufficient proof of matching import. K-09 adds a pure SDK manifest helper sharing ingestion identity; recovery compares exact manifest.
3. **Quadratic source-map copying:** document-wide SDK source is copied into occurrences. Source now holds compact manifest reference; one Studio manifest stores page offsets, avoiding whole-map duplication per occurrence.
4. **Dual config-pointer authority:** active generation now belongs solely to SQLite, with generation files complete before pointer promotion. Old generations remain immutable; no second mutable active YAML.
5. **Interrupted jobs shown as successful:** preserve execution history and expose separate recovery observation; current target version does not recreate lost activation receipt.
6. **Ambiguous provider testing/config pin:** candidate/test/setup are explicit; provider test precedes SDK metadata; embedding pin precedes any setup writes and remains locked after partial failure.

Fresh Terra/xhigh pack review found two material cross-document contradictions; resolved before delivery:

7. **Equal-byte upload provenance collision:** prepared manifests are upload-scoped (upload_id and original_name in identity); identical bytes uploaded separately cannot borrow each other's original-file reference. Same-upload reprepare remains idempotent.
8. **Retry blocked after key-only rotation:** immutable import binding stores initial_generation for audit only; each retry pins compatible active generation and must recompute the exact same SDK manifest. Different generation UUID alone is not an immutable manifest conflict.

Reviewer confirmed HLD → Contracts → LLD requirement traceability is sufficient, then re-read K-04 and LLD and confirmed both resolutions are consistent. No material review questions remain. This is document review only, not runtime evidence; product scope and proposed decisions still await user design approval.

## 3. Decision/readiness status

**Verdict: Blocked for planning pending design approval.** Technical design is drafted; this status is not a report of implementation difficulty or runtime failure.

**Planning update — 2026-12-06:** ผู้ใช้ขอให้วาง implementation plan แล้ว จึงจัดทำ [Sprint 2 plan](../../superpowers/plans/2026-12-06-graphen-studio-sprint-02.md) เป็น draft สำหรับตรวจตาม Design ปัจจุบัน ข้อความ verdict ข้างต้นเป็นสถานะ ณ รอบออกแบบ 2026-12-05; การขอแผนอนุญาตให้ร่างแผนต่อ ไม่ได้แปลว่าได้เริ่ม Implement หรือเปลี่ยนข้อเสนอทางเทคนิคทุกข้อเป็น Accepted โดยอัตโนมัติ

| Item | Owner / needed authority | Independent work allowed / revisit condition |
|---|---|---|
| DC-01 local browser and DC-02 Docker prerequisite | User already accepted | Reuse; no repeat decision needed |
| One workspace/operator; Linux first; file formats; serial worker; deferred Agent GUI | Designer proposals, user review of this pack | Architecture review can continue; plan commits scope only after acceptance |
| DC-03..08 stack/queue/ownership/parser/config/session | Proposed with alternatives and rationale | Builder compatibility checks after approval; changed fundamental assumptions require design revision |
| Impact UI and Dev export included in Sprint 2 | Designer proposes exposing Sprint 1 and SDK reuse | User can reduce scope during review; affects planning slices |
| Corpus scale/latency/paid-model quality target | Unknown; no agreed quantitative target | No SLA invented; evaluate representative pilot separately when target/use case supplied |
| Exact dependency/image pins, upstream entrypoint, multilingual model choice | Builder compatibility / end-user model setting | Not unresolved architecture boundaries; verify during implementation; no current cross-platform/model-quality claim |

## 4. Handoff after approval

Canonical artifacts:

1. [Product brief](../../superpowers/specs/2026-12-05-graphen-studio-sprint-02-design.md)
2. [Decisions](design-decisions.md)
3. [HLD](hld.md)
4. [Contracts](contracts.md)
5. [LLD](lld.md)
6. This review/mapping.

After full design acceptance, invoke `superpowers:writing-plans` with R-01..09, DC-01..08 and K-01..09. Suggested dependency order, not an implementation plan: SDK catalog/identity/callback contracts + persistence/bootstrap → setup → import/activity/version management → query/evidence → report UI → Dev export/consumer lifecycle. UI work and backend work can be planned independently only after shared schemas are fixed.

Compatibility/rollback: additions keep current SDK defaults/signatures. Studio uses new dedicated storage, never migrates a user's populated SDK database. Stop new Compose deployment to roll back; data volumes retained. No automatic SDK schema change required for catalog/helper/callback. If future implementation requires one, update this design before proceeding. Do not delete data or rotate credentials as a recovery shortcut.

Acceptance evidence must record revision, command, installation ownership and observed outputs; deterministic tests and paid live pilot remain distinct. User-confirmed SemiGraph benchmark is not rerun. Implementation is not authorized by successful design review alone; approval gate remains in force.
