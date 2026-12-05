# Task 02 — Durable report creation callback

Added optional `on_created` and public `ReportObserverError`. The callback runs after the report commits, before any question. Callback failure carries the durable report ID and leaves its state running without executing questions.

- RED: missing callback parameter, one failed / one passed.
- GREEN: **12 passed in 21.94s**, including all report integration tests on isolated Neo4j.
- Tests read the report from a separate Engine inside the callback and verify empty committed items and callback ordering. Failure test verifies no queries and preserved report.

[Replay command recordings](../index.html), select Task 02. No paid model calls; no GUI footage for this SDK step.
