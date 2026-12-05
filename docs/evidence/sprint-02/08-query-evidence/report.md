# Task 08 — Snapshot queries and exact saved evidence

**Observed:** 72 Python tests passed in 81.82s, including both retrieval modes and real shared-artifact provenance; 9 UI tests and TypeScript/Vite build passed. Browser exercises real Neo4j with deterministic extraction, embedding and synthesis (echoed evidence), not a live-provider quality benchmark.

- [Current graph answer and PDF page 1](browser/01-current-answer-page1.png)
- [Form scope change preserves saved answer](browser/02-form-scope-does-not-rewrite-answer.png)
- [Explicit v2 vector evidence, PDF page 2](browser/03-explicit-v2-vector-page2.png)
- [Saved text after original returns 404](browser/04-saved-evidence-after-original-missing.png)
- [No evidence is a completed result](browser/05-no-evidence-completed.png)
- [Actual browser video](browser/page@24fce07d85d4ab31206ea9a96b6b9a52.webm), [trace](browser/trace.zip), [assertions](browser/report.json)
- [All terminal runs](../index.html): Task 08 retains failed attempts and green evidence.

Queries capture current at worker start or pass an explicit snapshot unchanged. End-to-end monotonic duration excludes queue waiting. Saved query row and terminal job commit atomically after file publication; crash injection leaves no falsely committed query. A returned snapshot mismatch fails without saving an answer. History reads never rerun.

Evidence resolution verifies returned chunk/occurrence, document/version binding, immutable prepared manifest, upload/hash/name, input index and exact text before attaching page/offset/download mapping. Unit tests distinguish shared text on different PDF pages and reject altered source hashes. Real integration confirms equal-byte TXT/MD uploads share one SDK artifact while retaining two original-file identities. Missing original preserves saved text. Unknown citations are plain text; source/model HTML is escaped. A delayed source response is discarded after chunk selection changes.

Failures retained: missing modules/components, wrong-snapshot acceptance and stale source response; fixed and verified. Integration initially lacked its deterministic query-model seam; no external model call was accepted. First browser attempt timed out during seeding; second used an overly exact SELECT label. Both failed traces/videos are retained in sibling attempt folders; corrected browser passed. Final build also corrects hover contrast and the chunks-only heading after these screenshots.

The blocked-report scenario named by Task 08 depends on Task 09's handler. This task verifies queue/status responsiveness behind a blocked provider; the exact blocked-report case is carried to Task 09 in the ledger. No paid calls or user-database mutations.
