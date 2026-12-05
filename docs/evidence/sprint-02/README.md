# Sprint 2 evidence

User authorized implementation on 2026-12-06, with test reports and footage for retrospective review.

[Open the offline terminal replay viewer](index.html).

Every command run through `scripts/evidence_run.py` stores an unedited combined-output `.log`, command/exit/time/revision `.json`, and timestamped asciicast `.cast` terminal recording. A failing RED run is expected TDD evidence, not a successful test result. No GUI footage is claimed for SDK-only steps. GUI tasks will add actual Playwright screenshots, video and traces, labelled with deterministic model use.

Implementation: branch `codex/graphen-studio-sprint-02` in the managed Sprint 2 worktree. The plan/architecture define the target; task folders and this index report only observed results. Evidence is retained rather than deleted with Superpowers scratch state, per the user's explicit request.

| Task | Status | Evidence |
|---|---|---|
| 00 baseline | 95 passed / 52 opt-in tests skipped | [baseline folder](00-baseline/) |
| 01 SDK catalog/identity | 160 passed, including real Neo4j | [report](01-sdk-catalog/report.md) |
| 02 Report creation callback | 12 passed, real Neo4j | [report](02-report-callback/report.md) |
| 03 Persistent jobs/storage | 9 passed | [report](03-storage-jobs/report.md) |
| 04 Local startup/API/UI | 16 Python + 1 UI passed; build/Compose/browser passed | [report and footage](04-local-shell/report.md) |
| 05 Worker/setup | 30 Python + 2 UI passed; browser passed | [report and footage](05-worker-setup/report.md) |
| 06 Upload/preview | 43 Python + 3 UI passed; browser passed | [report and footage](06-document-preview/report.md) |
| 07 Ingest/activation | 61 Python + 6 UI passed; real-Neo4j browser passed | [report and footage](07-version-lifecycle/report.md) |
| 08 Query/evidence | 72 Python + 9 UI passed; real-Neo4j browser passed | [report and footage](08-query-evidence/report.md) |
| 09 Impact | 88 Python + 13 UI passed; real-Neo4j browser passed | [report and footage](09-impact-reports/report.md) |
| 10 SDK handoff | 92-case suite + filename fix/installed consumer passed; 14 UI passed | [report and footage](10-sdk-handoff/report.md) |
| 11 Acceptance | 262 passed, installed Compose/SDK/browser | [report and footage](11-acceptance/report.md) |
| 12 Final review fixes | 269 passed + 21 UI/build + 5 browser phases | [review/fixes and footage](12-final-review/report.md) |
