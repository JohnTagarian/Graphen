# Task 07 — Real version lifecycle through Studio

**Observed:** 61 Python tests passed in 76.57s, including real-Neo4j lifecycle and setup integration; all 6 UI tests and production build passed. Browser import/activation/history flow passed on marked test-owned Neo4j with deterministic extractor/embedder, no paid calls.

- [v1 ready, no current](browser/01-ready-is-not-current.png)
- [v1 explicitly activated](browser/02-v1-current.png)
- [v2 ready, v1 remains current](browser/03-v2-ready-v1-current.png)
- [Stale activation rejected](browser/04-stale-activation-failed.png)
- [Saved receipt after refresh](browser/05-saved-receipt-after-refresh.png)
- [Actual browser video](browser/page@874abe73a6af75c516c5e8d9a88bdfdb.webm), [trace](browser/trace.zip), [assertions](browser/report.json)
- [All terminal runs](../index.html): Task 07 includes every red, failed attempt and final green.

Verified atomic import-binding/enqueue rollback, same-key deduplication, immutable source/model/text identity, key-only-generation retry with original generation retained as audit, warning acknowledgement, 4 bounded readers, unconfigured gate before Engine construction, slot release after close failure, sanitized stored provider errors, exact NFC SDK IDs without trimming, and provider-required rejection before binding.

Real integration verifies v2-ready does not affect v1 query scope, stale CAS never silently overrides, extraction failure retains current with a readable failed result, and death after Neo4j commit is observed through the exact manifest while the original job stays interrupted. Browser Activity reload did not add jobs. Fixture service stopped before the final test suite; user databases untouched.

Failures retained also document corrected test doubles: retrieval uses the encoder `encode` protocol, and a deterministic raised extraction error is required to test failure (unsupported quotes alone can legitimately produce SDK warnings). Query-validator and domain-ID whitespace cases were fixed with explicit SDK identity validation. Cost confirmation resets when active settings change.

Contract clarification: added read-only `/jobs/{id}/result` for persisted ingestion/activation/snapshot results; dedicated query/report/preparation routes remain authoritative. No operation is rerun by a result read.
