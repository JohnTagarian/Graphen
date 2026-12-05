# Task 01 — SDK catalog and manifest identity

Implemented paginated document/version/snapshot catalogs and a pure manifest identity helper. Ingestion shares normalization and preserves custom extractor identity behavior.

- RED: 11 expected missing-contract failures, recorded in `20261205T173941117287Z-red.*`.
- GREEN unit: 11 passed in 1.80s, `20261205T174101857255Z-green-unit.*`.
- Full SDK suite with isolated real Neo4j: **160 passed in 106.69s**, `20261205T174129321710Z-green-suite.*`.
- Integration verifies lexical pagination, unchanged current, unknown documents, and helper equality with the real default ingestion reservation. No paid model calls.

Open [terminal replay](../index.html) and select Task 01. Each recording has exact command, timestamps and exit status in its matching JSON. SDK-only step: no GUI footage exists yet.
