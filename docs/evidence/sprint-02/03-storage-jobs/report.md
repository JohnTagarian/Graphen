# Task 03 — Durable Studio storage and serial queue

SQLite schema v1 uses WAL, foreign keys, FULL sync and 5000ms busy timeout. Files publish immutably with fsync and directory-relative no-follow opens. Enqueue, idempotency, capacity and generation checks use one immediate transaction.

- RED: missing Studio package; later immutable-import test failed for absent reservation API.
- GREEN: **9 passed** using real temporary SQLite/files and two independent connections.
- Verified same-key concurrent submission, changed payload conflict, queue capacity, exclusive FIFO claim, interruption without terminal rewrite, unknown-schema refusal, path/symlink rejection, immutable files and import identity with generation retained as audit.

[Replay recordings](../index.html), select Task 03. Offline; no models or GUI involved.
