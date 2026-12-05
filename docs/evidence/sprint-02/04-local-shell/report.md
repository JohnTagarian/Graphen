# Task 04 — Local API, Docker delivery and web shell

**Observed:** 16 Studio Python tests passed in Docker; 1 Vitest polling test passed; TypeScript/Vite production build passed. Runtime image includes CPU PyTorch and Studio extras. Compose started an isolated installation at 18300/18687; shell stayed accessible while Neo4j warmed up. Two restarts preserved workspace identity and the database credential. No host packages installed.

- [Overview screenshot](browser-success/01-overview.png)
- [Setup placeholder screenshot](browser-success/02-setup-placeholder.png) — Setup execution is Task 05.
- [Actual browser video](browser-success/page@b574e2af3b6d22e94c9c20a191d5db52.webm)
- [Playwright trace](browser-success/trace.zip)
- [Browser assertions](browser-success/report.json)
- [Terminal replay](../index.html): select Task 04 for exact commands, red/green, build/start/restart output.

Boundary tests cover fresh browser session, exact Host/Origin, cross-site bootstrap rejection, CSRF, sanitized validation, JSON API 404 and no implicit SDK setup. Bootstrap tests cover credential preservation and missing identity refusal. Browser checks navigation/rendering and no JS errors.

Failed attempts retained: first UI command raced dependency installation and lacked Vitest (not accepted as TDD RED); next RED demonstrated missing component. First browser run overlapped the restart test and got connection reset; it was rerun sequentially and passed. Intermediate API failures identified method fallback (405) and initial-page session deadlock, then fixed and verified.

`runtime-requirements.lock` and `test-requirements.lock` record observed resolved dependencies; frontend uses package-lock. Final clean installed-distribution acceptance remains Task 11. No paid provider calls.
