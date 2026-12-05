# Glaucus handoff — Graphen Studio Sprint 2

Updated 2026-12-06 (Asia/Bangkok). User asked to continue from Orca/Glaucus. Start here; implementation is already done. No automatic Glaucus dispatch occurred: this Codex session has no `orca-ide` executable (`/bin/bash: orca-ide: command not found`). Never use bare `/usr/bin/orca` on this Linux host: it is the screen reader.

## Open the correct checkout

- Workspace: `/home/kantinan/.codex/worktrees/graphen-sprint-02/Graphen`
- Branch: `codex/graphen-studio-sprint-02`
- Source implementation/fix commit: `912f9765023157161dba1ab139220635b9801663`; later delivery commit contains reports/KB handoff only. Use `git log -3` for delivery HEAD.
- Base/main: `0286018`, main checkout `/home/kantinan/programming/Graphen`. Sprint 2 is not merged/pushed/published. Main has unrelated untracked design docs and `docs/sprint-01-human-review-draft.md`: preserve them. Do not clean/reset/copy over main.

```bash
cd /home/kantinan/.codex/worktrees/graphen-sprint-02/Graphen
git status --short
git log --oneline -3
```

## What is finished and verified

UI already exists: Overview, Setup, Documents, Activity, Playground/Evidence, Impact, Developer. Local React/TypeScript/Vite, FastAPI/Uvicorn, SQLite durable FIFO + one supervised spawned worker, public Graphen SDK boundary, Neo4j/APOC/GDS. SDK retains existing Agent modes; GUI uses agent=none.

Implemented setup/key handling and embedding pin; UTF-8 TXT/MD/text-PDF preview/import; immutable versions with explicit CAS activation; current/exact-snapshot graph/vector queries; saved answers and verified file/page evidence; revisioned manual question sets/Impact Reports; separate host SDK config and database-secret export.

Final observed results: **269 Python tests passed, no skips**, with real-Neo4j AND Compose opt-ins; **21 frontend tests + production build passed**; **5 installed-browser phases passed**. Installed image `graphen-studio:local` ID prefix `5026d73`; model boundaries deterministic, **no paid/live LLM pilot**. Consumer test installed the wheel outside checkout and read v1 while Studio current stayed v2.

One fresh Terra/xhigh review found five Important issues. All fixed in ONE root TDD pass: exact prepared input/draft recovery after key correction; pinned setup candidate recovery after failure/refresh; ambiguous request resolution before changed input; original generation retained on identical transport retry; session bootstrap/CSRF race recovery. No re-review was dispatched. The one deferred Minor was fixed in the Glaucus follow-up (see item 3).

## Read these, in order

1. `docs/studio-quickstart.md` — hands-on user flow and recovery.
2. `docs/sprint-02-validation.md` — exact scope, current outcome and limits.
3. `docs/evidence/sprint-02/12-final-review/report.md` — findings, RED→GREEN and real screenshots/videos/traces.
4. `docs/evidence/sprint-02/index.html` — offline terminal replay; raw command/result metadata are adjacent.
5. `docs/evidence/sprint-02/execution-ledger.md` — all tasks, rulings/costs, deferred Minor.
6. `docs/architecture/graphen-studio/contracts.md` → HLD/LLD only as needed; initial draft statements are dated history. Plan: `docs/superpowers/plans/2026-12-06-graphen-studio-sprint-02.md` (all 11 tasks done).

Code entry points: `studio/frontend/src/App.tsx`, `features/*`, `api.ts`, `PendingSubmissions.tsx` → `src/graphen_studio/api/routes/*` → services/worker → `sdk_adapter.py` → existing `src/graphen_sdk/engine.py`. Only additive SDK catalogs/manifest identity/report observer were added; no new recall benchmark.

## What to do next

1. Verify checkout/status and read the final evidence. Do not rerun 269 tests or reimplement UI by default; source is already verified. Repeat affected checks only after a change/failure.
2. Guide the user's manual GUI walkthrough: setup → v1 import/activate → question/evidence → manual question set → v2 import (v1 still current) → v2 activate → historical question → report → SDK export. Explain terms briefly, one step at a time. Record human-observed results separately from automated model-double evidence.
3. DONE (Glaucus follow-up, branch `JohnTagarian/continue-handoff-kb`): activation recovery now pages the SDK document catalog instead of reading only the first 1,000 documents. Focused test `tests/studio/test_activation_recovery.py` RED→GREEN; dev-image default suite 197 passed / 74 opt-in skipped. Installed image `5026d73` was not rebuilt, so it still contains the old behaviour until the next `docker compose ... up -d --build`.
4. A real OpenRouter pilot requires explicit user approval for paid requests/data scope. Start with a tiny synthetic document only after approval; never copy API keys into logs/KB/handoff. No claim of Thai quality, semantic judge accuracy, recall superiority or SLA yet.
5. Merge into main, push, package release/hosting or new Sprint scope only on user instruction. No remote is configured in the checked repository. Do not invent deadlines or automatically update Linear.

## Runtime and test safety

- Ordinary entrypoint from this checkout: `docker compose -f studio.compose.yaml up -d --build`; UI `http://127.0.0.1:17300`, host Bolt `17687`. Stop preserves volumes. Never `down -v` on a real installation. Existing tests used owned bind volumes because storage is tight; first check `df -h / /home` before a real model/DB installation.
- Do NOT stop/reset/remove `semigraph-controlled` or its volumes. Preserve consumer-lab and user container `graphensdk-d44abf94ea5d-neo4j-1`.
- Owned SDK test Neo4j: `graphensdk-09b8f4220dfc-neo4j-1`, Bolt18887/HTTP18874, `.scratch/neo4j-test`; marker `.graphen-test-owned` must equal workspace_id before any test reset. Only this disposable fixture may be wiped by tests.
- Compose acceptance creates unique `graphen-accept-*` resources and checks `.owned` before cleanup. Test runner alone mounts Docker socket; delivered app never does. Keep durable evidence; credentials live only in ignored fixture data/private files.
- Isolated test Chrome CDP19222, not the user's Neo4j browser tab. Test helpers: `tests/studio/live_server.py`, `tests/studio/acceptance/*`, Playwright config/spec under `studio/frontend`.
- Existing host Python: `/home/kantinan/miniconda3/envs/senior_project_py312/bin/python`; no new host env. Dependencies/build tools are inside Docker. `deployment/studio/{Dockerfile,Dockerfile.dev,*requirements.lock}` and frontend package-lock record resolution.
- User chose Native execution. Subagents, if needed, ONLY `gpt-6.1-terra` xhigh or `gpt-6-luna` max; NEVER Astra. No second final reviewer for this completed pass.

KB: `/home/kantinan/Documents/Obsidian Vault/iRAP/Graphen/Graphen - Overview.md` → `Details/Graphen Studio - Implementation and Handoff.md`. Drawdy is the historical architecture board, last checked in the Design round; no board edits or fresh Drawdy verification in this handoff.
