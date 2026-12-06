# Sprint 2 — validation record

**Final verified 2026-12-06:** 269 Python tests passed with Neo4j + Compose opt-ins, no skips; 21 frontend tests + production build passed; all 5 installed-browser phases passed. Source implementation `912f976`, runtime image `5026d73`. One fresh Terra/xhigh review; all five Important findings fixed by root with RED→GREEN, one Minor deferred.

Implementation branch: `codex/graphen-studio-sprint-02`, based on `0286018`. Task 1–10 commits end at `49c071c`; Task 11 completes installed delivery and final review. Source of truth for exact tested revisions, UTC times, commands, exit codes and unedited output: [evidence index](evidence/sprint-02/index.html). A pre-commit test records its parent revision; the following delivery commit contains the tested diff.

## What exists

Local browser Studio: Setup/provider test, immutable config generations/embedding pin, original upload and chunk preview, document versions with explicit activation, graph/vector questions with saved snapshot/evidence/page mapping, manual revisioned question sets, before/after Impact Reports, and a separate SDK config/credential export. One supervised spawned worker executes a persistent serial SQLite queue. SDK and Neo4j retain domain state; Studio retains its files and execution history.

SDK changes are additive catalogs/manifest identity and an after-commit report-ID observer; Sprint 1 behavior remains under the original test suite. No new Graph-versus-Vector recall claim was measured.

## Observed checks

- Baseline before Sprint 2: 95 passed, 52 opt-in tests skipped.
- Task 1–10: individual actual counts/RED→GREEN logs and screenshots/videos linked in [task reports](evidence/sprint-02/README.md).
- Task 11 boundary regression: four failures observed before fixes; seven bootstrap/boundary cases passed after fixes. A further route test verifies retry links reach job metadata without leaking into operation payloads. A real fresh-boot failure exposed randomly generated passwords starting with `-`, which upstream Neo4j CLI treats as an option; a forced regression failed, the generator was corrected without rotating existing passwords, and all **9 bootstrap/boundary tests passed**.
- Offline complete suite: **180 passed, 75 skipped** before the extra retry-route case. Skips explicitly include real-Neo4j and Compose opt-in tests; this is not the integration verdict.
- Frontend: **14 tests passed**, TypeScript check/Vite production build passed.

Final installed Compose/integration results and review are recorded below after their runs; incomplete checks are not counted as success.

## Reproduce

The dev image is test-only and optional; ordinary use needs only `studio.compose.yaml`. Tests do not create a host Conda/venv. The dev runtime uses source mounts for unit/integration checks; the acceptance app imports the **installed wheel and bundled static UI**, not checkout `src`.

```bash
docker build -f deployment/studio/Dockerfile -t graphen-studio:local .
docker build -f deployment/studio/Dockerfile.dev -t graphen-studio-dev:sprint02 .
docker run --rm -v "$PWD:/app" graphen-studio-dev:sprint02 python -m pytest tests -q
docker run --rm -v "$PWD:/app" -w /app/studio/frontend node:24-alpine sh -c 'npm ci && npm run test:unit -- --run && npm run build'
```

Compose acceptance is gated by `GRAPHEN_STUDIO_RUN_COMPOSE_TESTS=1`. It allocates a unique project, free loopback ports, `.scratch/acceptance/<owned-id>` bind data and an ownership marker; cleanup removes only its project containers/named volumes, retaining bind data. It uses real Neo4j/APOC/GDS and test-only deterministic model dependency injection; no production HTTP test-mode switch and no external model/API calls.

Browser tests require an **isolated** Chromium CDP endpoint (default `http://127.0.0.1:19222`, override `STUDIO_TEST_CDP`), a test Node/Playwright installation and Playwright ffmpeg under `.scratch/ms-playwright`. Do not point it at a user's browser session. The tested host used Chrome 138 headless and Node 24 Alpine; actual videos and traces are in Task 11. `npm run test:e2e` is the actual Playwright runner, invoked with `STUDIO_TEST_ORIGIN`, `STUDIO_TEST_STATE`, `STUDIO_TEST_OUTPUT`, and phase `lifecycle` or `restore`. The pytest fixture supplies these variables.

A test runner using Docker control must have the Docker CLI/Compose plugin and daemon socket **only in that test runner**. The delivered app has no Docker socket. When running in a container, mount the checkout at its same absolute host path as well as `/app`, set `GRAPHEN_COMPOSE_REPO` to that host path, and expose the test CDP endpoint via host networking. Optional `GRAPHEN_STUDIO_PLUGIN_CACHE_WORKSPACE` reuses jars only from a marker-verified test workspace; otherwise plugins download normally. The integration `GRAPHEN_TEST_WORKSPACE` must also have a matching `.graphen-test-owned` marker; tests destructively reset **only that disposable fixture**.

## Runtime and limitations

Runtime target checked here: Linux Docker Engine/Compose v2, Python 3.12, CPU, single local operator. Base pins are in Dockerfile/Compose: Python 3.12 slim, Node 24 Alpine, Neo4j 2025.04 Community. CPU Torch 2.9.1+cpu is explicitly installed; resolved Python dependencies are in `deployment/studio/runtime-dependencies.lock` and installed freeze in the image `/app/runtime-requirements.txt`. Frontend resolution is `package-lock.json`; test runtime snapshot is `deployment/studio/test-requirements.lock`.

Tests substitute extraction/embedding/synthesis/comparison models; they establish storage, orchestration, retrieval scope, provenance and history behavior. They do **not** establish live OpenRouter compatibility for every selected model, Thai quality, semantic-judge accuracy, retrieval superiority, multiuser security or throughput/SLA. No paid live pilot, public package publication, remote push or merge is included.

Build note: the first replacement image build was cancelled when root storage filled; only two owned obsolete Sprint 2 images and their exact cache layer were removed. The locked rebuild then passed. A test-server import initially depended on pytest, which is correctly absent from the delivered runtime; acceptance doubles were made self-contained. These are harness/build corrections, not feature RED evidence.

The complete opt-in suite after test dependency repair ran **260 passed / 1 failed**; the remaining failure was the acceptance reader racing first browser-session establishment after restart. The reader now waits for UI readiness. The final rebuilt-image whole-suite gate below supersedes this candidate result when it passes. Failed attempts and their actual results remain in Task 11.

## Final fresh review

Terra/xhigh reviewed frozen code `0286018..ca0c66e` read-only. Candidate installed whole-suite gate subsequently passed **262 tests**, no skips, with both real-Neo4j and Compose acceptance enabled. The reviewer found five Important GUI/session/idempotency recovery gaps; the root accepted all five and implemented one TDD fix pass in `912f976`. Backend recovery regression: **7 RED → 25 targeted GREEN** including existing queue/import checks. Client/GUI regressions: **4 + 3 RED → GREEN**; complete frontend now **21 passed + build passed**. Installed image rebuilt with these fixes; final full-suite verdict is **269 passed in 487.64s**, with all five installed-browser phases green.

Former deferred Minor (fixed 2026-12-06 follow-up): activation recovery read only the first 1,000 documents. It now pages the SDK catalog until the document is found; covered by `tests/studio/test_activation_recovery.py` (RED→GREEN, dev-image default suite 197 passed / 74 opt-in skipped). The real-Neo4j/Compose/browser gates and image `5026d73` predate this change and were not re-run. Activation writes still enforce CAS. No scale/throughput SLA is claimed. [Review/fix evidence](evidence/sprint-02/12-final-review/report.md).

Test storage note: this host has little free root/Docker storage. Acceptance uses marker-owned bind data on `/home` and deterministic tiny embeddings. A fresh ordinary installation still needs space for Neo4j data and real embedding downloads; the test result does not establish that this nearly-full host can provision those default volumes. No unrelated images or user databases were cleaned.

## Glaucus follow-up 2026-12-06

GUI restyled to the React-Portfolio design system and activation-recovery paging fixed on branch `JohnTagarian/continue-handoff-kb`. Rebuilt image passed the installed Compose acceptance with all five browser phases (274.67s, model doubles, no paid calls); frontend 21 tests + build passed. Whole-suite real-Neo4j gate not re-run. Evidence: [13-glaucus-followup](evidence/sprint-02/13-glaucus-followup/README.md). Whole suite on the merged source (`2464507`) with real Neo4j/APOC/GDS opt-in: **270 passed, 1 skipped in 151.40s**; the skip is the Compose acceptance, which passed separately on the same source above.
