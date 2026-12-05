# Task 11 — installed delivery acceptance

The final gate runs the whole Python suite with both real-Neo4j and Compose opt-ins enabled. Compose uses a unique marker-owned installation, installed SDK/Studio/static assets, stock init and real Neo4j/APOC/GDS. Only the model boundary is replaced by deterministic test dependencies; no paid external calls.

## Recorded behavior

The already-passed lifecycle phase verifies fresh GUI setup, PDF v1 with **10 days**, explicit activation, graph answer + exact PDF page, manual question-set registration, TXT v2 with **15 days**, v2 ready preserving v1, explicit v2 activation, vector current evidence, graph historical evidence, before/after report, unchanged original query and refresh without resubmission. The full final gate also requires restart/read retained query/report, installed host-style SDK export and port-collision recovery.

The completed candidate gate and footage are linked below; the final review-fix gate is reported separately in Task 12.

## Failures preserved and corrected

- Four boundary regression failures: completed bootstrap with missing metadata, retained Neo4j with missing identity, direct host default bind, and explicit retry request fields. All pass after fixes.
- A later real fresh boot found a generated password beginning with `-`, which upstream Neo4j CLI parsed as an option. A forced generator test failed first; fresh passwords now have a CLI-safe prefix, preserving entropy and existing credentials. **9 bootstrap/boundary tests passed**.
- Initial image build cancelled on disk exhaustion; exact owned obsolete images/cache removed, locked rebuild passed. User databases were untouched.
- Test-only server initially imported pytest through a fixture module. Doubles are now self-contained in the installed runtime.
- Early browser attempts: waited only for HTTP rather than Neo4j health; an exact Question label stopped matching a filled textarea; a protected restore read preceded local-session initialization. These were harness corrections. Attempts remain in named folders and are not presented as product RED.
- Complete candidate suite before the final fixes: **260 passed / 1 acceptance harness failure**. An earlier test image also lacked the optional `deepagents` dependency for seven original SDK tests. Dev image/tool lock corrected; the delivered Studio GUI still uses agent=none.

Raw commands, result metadata and actual terminal replays: [Task 11 in the viewer](../index.html). Generated Playwright error contexts and logs remain unedited. Explicit database credential exports are held only in ignored disposable fixture data, never in retained traces/evidence.

## Completed candidate gate

`ca0c66e`: **262 passed in 451.84s**, both integration opt-ins enabled, no skips. Stock installed image/GUI, lifecycle, retained query/report after restart, host-style installed SDK snapshot query and port collision all passed. Final delivery includes the five review fixes and stronger acceptance in [Task 12](../12-final-review/report.md).

[Impact screenshot](browser/lifecycle/07-impact-10-to-15-days.png) · [Lifecycle video](browser/lifecycle/studio-installed-local-Studio-lifecycle-and-retained-results/video.webm) · [Restored report](browser/restore/09-restored-report-no-replay.png).
