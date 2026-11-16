# Sprint 1 validation

Started: 2026-11-16. Delivery verification: 2026-11-17. Native execution in the managed `graphen-sprint-01` worktree.

## Verified implementation

- Immutable document versions and source occurrences, manual CAS activation, and corpus snapshots.
- Snapshot-scoped vector retrieval, all graph seed modes, GDS PPR, relation hints, and Agent callbacks.
- Persistent named question sets with immutable revisions and CAS edits.
- Blocking Answer Impact Reports with independent evidence/ranking/text/semantic flags, execution errors, and per-item durable checkpoints.
- Legacy schema/API compatibility, typed capability errors, and a public SDK example.

## Evidence

Before final review, all **141 tests passed**, with no skips, in 49.27 seconds:

```bash
PYTHONPATH=src:tests/integration python -m pytest tests --run-neo4j -q -p no:cacheprovider --tb=short
```

The run used Python 3.12 and a disposable test-owned Neo4j instance with APOC/GDS. Tests never connected to the user's existing databases. The integration fixture can create its own disposable workspace when `GRAPHEN_TEST_WORKSPACE` is unset; the implementation run reused one explicitly test-owned workspace and reset only that database between tests.

Distribution acceptance built a wheel using `pip wheel --no-deps --no-build-isolation` and an sdist using the setuptools backend. The wheel was installed in a temporary consumer venv using already installed dependencies. A subprocess with no `PYTHONPATH`, outside the checkout, verified the installed import path, packaged Compose, CLI help, public exports, and the example lifecycle through Engine restart. This checks installed distribution behavior; it is not a clean dependency-resolution test across all supported Python versions.

External extraction, embedding, and LLM calls used deterministic doubles. Neo4j storage, constraints, transactions, vector similarity, GDS projection/PPR, and report persistence were real. Tests cover inactive-version isolation, shared-text source occurrences, competing activation/replacement, stale leases, failed-version retries, mid-report input changes, malformed verifier replies, interrupted executions, and report-store failures.

## Limits

- No paid/live LLM pilot was run. Semantic comparison remains a model judgment, with explicit uncertainty and error states.
- The user confirmed the existing SemiGraph benchmark as the baseline and instructed that it not be checked or rerun. This Sprint produces no new Graph-versus-Vector recall result.
- Exact eligible-vector scans and snapshot projections have corpus-dependent cost. No new latency or scale SLA is asserted.
- Automatic migration, resume, notifications, access control, source deletion, and publishing to a package index remain outside this Sprint.

## Final review

The completed fresh-context review identified three Important issues and one Minor issue. The executor regraded the latter as Important because losing projection ownership after a failed eviction breaks recovery. All four entered one fix pass:

1. Old lease release could clear a successor's ownership after waiting on its transaction. Release now acquires the guard before reading owner/fence.
2. A transaction-clock expiry check could publish after waiting beyond expiry. Lease checks and TTL updates now use the realtime clock after acquiring the guard.
3. Public direct/Agent query wrappers hid cache saturation as a backend failure. All three Agent modes now preserve `WorkspaceBusy`.
4. Failed eviction discarded ownership bookkeeping before the server drop succeeded. The entry is now retained until drop completes.

The six regression cases first failed for the intended reasons (two lease interleavings, three public query modes, and one eviction recovery case). After fixes, the targeted set passed **16/16** in 21.45 seconds. The full suite then exposed an outdated result double missing `consume()`; its DB-result interface was updated and its stale-writer assertion passed. Final whole-suite confirmation is recorded below.

The first reviewer was interrupted when the user disallowed Astra. The replacement review completed on GPT-6.1 Sol/xhigh. No further subagents were dispatched after the user's latest restriction to Terra/xhigh or Luna/max; the root executor implemented the fixes. No second review was dispatched.

The root filesystem filled during review and the disposable DB entered a panic state. Only this Sprint's test-owned container/volumes were removed. The same disposable service was recreated with data/log/plugin bind mounts on `/home`, and remaining temporary test files were placed there. Product Compose/config defaults and the user's existing databases were unchanged.

No deferred Minor findings remain: the sole Minor finding was regraded and fixed.

## Execution rulings

- Ruling: Preflight invalid input/config raises typed exception before creating an execution; failed report is reserved for an execution that started but evaluated no items — reconciles spec ready-before-execution with report statuses — cost if wrong: caller expects persisted records for invalid requests.
- Task 2: Ruling: Reuse one execution-owned disposable Neo4j service across pytest invocations via GRAPHEN_TEST_WORKSPACE; each test resets only that service and final cleanup removes it — avoids repeated one-minute server startups — cost if interrupted: temporary test container remains until cleanup.
- Task 2: Ruling: prepare_artifact consumes already validated extraction rather than invoking an extractor itself — checkpoint must commit before embedding so retries avoid another LLM call — cost if wrong: internal adapter signature differs from plan prose, public API unchanged.
- Task 3: Ruling: Failed-version fixture must use new content; the original reused a complete v1 artifact and correctly bypassed the injected embedding failure — change fixture text and assert failed status before activation — cost if wrong: fixture would test reuse rather than rejection of an incomplete version.
- Task 9: Ruling: Preserve the native-managed detached HEAD instead of creating a second named-branch worktree — the user selected Native and the host owns this worktree — cost if wrong: integration requires explicitly naming a branch later.
- Final: Ruling: Recreate only the test-owned Neo4j service with data/log/plugin bind mounts on /home and worktree-local TMPDIR — root filesystem exhaustion had panicked the disposable DB — cost if wrong: final verification uses a different local storage mount layout, not the unchanged product Compose volume layout.
- Final: Ruling: SemiGraph baseline: honor the user prohibition on rechecking/rerunning and make no new recall claim — their confirmed result is the accepted baseline — cost if wrong: recall drift in Graphen remains unmeasured.
- Final: Ruling: Live LLM judgment: accept deterministic contract validation for this implementation and explicitly disclose that no live pilot ran — no model-quality claim is made — cost if wrong: deployment may need model-specific changes.
- Final: Ruling: Production scale/latency/byte budgets: retain documented corpus-dependent costs without inventing an SLA — none was approved — cost if wrong: large deployments need additional capacity work.
- Final: Ruling: Resume/purge/migration/notifications/multitenancy: retain the stated non-goals — application/platform work remains separate — cost if wrong: adopters must build those capabilities.
- Final: Ruling: External DB tampering: snapshot immutability covers SDK-owned writes, not administrator edits/deletions of artifacts or pinned graphs — that is the lifecycle this SDK controls — cost if wrong: external mutation can invalidate historical retrieval.
- Final: Ruling: Extra normalization: preserve NFC and canonical JSON ordering without equating numeric types or line endings — avoids silently changing caller content — cost if wrong: apparently equivalent edits require a new version.
- Final: Ruling: Mutable returned containers/live Engine reconfiguration: persisted JSON history remains authoritative and dynamic Engine reconfiguration stays unsupported — no persistent mutation path was found — cost if wrong: callers must create a new Engine for config changes.
- Final: Ruling: Recovered Agent subsearch failures: retain successful query semantics with attempt errors in trace — a recovered attempt is not entire-query failure — cost if wrong: report error counters omit recovered attempts.
- Final: Ruling: Adapter construction failure: retain a non-ready reservation and immutable pipeline identity — it cannot activate or publish ready state — cost if wrong: changing extraction configuration may require a new version label.
- Final: Ruling: Provider usage totals: do not infer token/cost totals from traces without provider instrumentation — no such totals are promised — cost if wrong: applications need their own billing instrumentation.

## Final confirmation

All **147 tests passed**, with no skips, in **59.51 seconds** on 2026-11-17 after the fix pass. This includes rebuilding wheel/sdist and rerunning the installed consumer lifecycle. The command above was rerun with `TMPDIR` and `GRAPHEN_TEST_WORKSPACE` pointing to the test-owned worktree scratch. `git diff --check` also passed. All four review findings are fixed; no Minor findings are deferred.

## Local integration

On 2026-11-17, the primary checkout at `/home/kantinan/programming/Graphen` was clean and `main` was fast-forwarded from `a1addcc` to the reviewed Sprint commit `44cb41b`. No conflicts or existing user edits were overwritten. Runtime source, tests, examples, and packaging files were verified identical to that tested commit.

Post-integration verification from the primary checkout: **95 passed, 52 skipped** in 10.98 seconds using `PYTHONPATH=src python -m pytest tests -q -p no:cacheprovider --tb=short`. The 52 disposable-Neo4j tests require explicit opt-in and were not rerun for this source-identical fast-forward; their full result remains the 147/147 run above. The managed Native worktree is preserved. Nothing was pushed or published.
