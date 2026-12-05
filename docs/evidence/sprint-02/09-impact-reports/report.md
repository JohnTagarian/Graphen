# Task 09 — Explicit question sets and durable Impact Reports

**Observed:** 88 Python tests passed in 92.13s, including real-Neo4j report lifecycle; 13 UI tests and TypeScript/Vite build passed. Browser flow uses real Neo4j and deterministic models, including an explicit simulated provider failure. No paid calls.

- [Manually registered questions](browser/01-manually-registered-questions.png)
- [Complete report, independent flags](browser/02-complete-with-independent-flags.png)
- [Before/after saved evidence](browser/03-before-after-saved-evidence.png)
- [Old report after question revision changes](browser/04-old-report-after-set-revision2.png)
- [Partial report, failed Studio job](browser/05-partial-report-failed-job.png)
- [Explicit new execution history](browser/06-explicit-new-execution-history.png)
- [Actual browser video](browser/page@e8387f6909607b1d556267490656a8cf.webm), [trace](browser/trace.zip), [assertions](browser/report.json)
- [All terminal evidence](../index.html): Task 09.

Tests verify exact pinned revision/snapshots, durable ID visible before queries, stale revision CAS, 101-question rejection before enqueue, unsupported external Agent refusal, preserved unexposed retrieval settings on edits, known-ID observer/persistence failure, uncommitted ID not claimed durable, partial/all-failed jobs retaining results, unchanged answer with changed evidence, valid uncertainty, and interruption with a fresh explicit retry rather than resume. Reopened Engine reads the same report after set/current edits. Set-write result reads return the exact written revision.

The blocked-report→queued-query/status scenario deferred from Task 08 passed here. UI requires saving dirty question edits before running their revision. Explicit Playground add copies only the chosen question into an editable draft. Flags and before/after errors remain independent; absent error-side results are not labelled no_evidence. Report evidence displays saved text/SDK source; verified page/download inspection remains in Playground. Added paging for older sets/reports/snapshots; paging retains explicit snapshot selections. The final pagination controls were added after the recorded main flow and verified by UI tests/build.

Failed attempts retained: missing feature modules/components; stale revision error classification; frozen retrieval fields being reset; a test fixture syntax error (not accepted as contract RED), unsupported RTL test option during typecheck, unsaved-editor scope, and missing pagination controls. Browser attempts also retained a prefilled-textarea label mismatch and a read-only API connection reset while the server stayed alive. The final runner uses one network-only GET retry, never POST/PUT retry, and unique test set IDs. Failed traces/videos remain in sibling folders. The successful flow verifies the original saved query answer and old report remain byte-equivalent after later operations.
