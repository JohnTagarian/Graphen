# Task 05 — Configuration and supervised execution

**Observed:** 30 Python tests passed in 24.93s, including 4 real-Neo4j setup cases; 2 frontend tests and production build passed. Actual browser setup flow passed through HTTP and a spawned worker using the test-only deterministic adapter (no paid calls).

- [Candidate form](browser/01-candidate-form.png)
- [Provider check](browser/02-provider-checked.png)
- [Ready and pinned embedding](browser/03-ready-locked.png)
- [Successful browser video](browser/page@8f228933b8fee5287d3ce50d205108ed.webm)
- [Playwright trace](browser/trace.zip) and [assertions](browser/report.json)
- [Terminal replay](../index.html): Task 05 includes all failed and successful commands.

Tests verify private generation files, key-free SQLite/API/validation output, stable key-reference identity, explicit reuse, pinned embedding, generation/queue barrier, provider failure before pin, setup failure after pin, preserved active config on preflight failure, status responsiveness during a blocked provider, worker death without replay, and refusal to overlap a live worker. SIGSTOP/SIGKILL tests operate only on spawned test workers.

Integration: real test-owned Neo4j success and wrong-password failure; plugin/index failure is injected at the capability boundary after a real SDK setup. Embedding validation is doubled, not a downloaded-model benchmark. Browser adapter is fully simulated; its green status is not evidence of live-provider readiness.

RED/GREEN also caught stale saved-candidate actions after form edits and incorrect degradation of prior active config on preflight failure. First browser attempt preceded fixture readiness; retained as failed harness output, then rerun with readiness polling. Smaller WebM is that failed attempt. Test-only HTTP fixture and owned Compose services were stopped afterward; persistent data/evidence retained.
