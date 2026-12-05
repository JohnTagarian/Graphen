# Task 10 — SDK handoff outside the checkout

The non-secret ZIP contains host-port configuration, a selected-snapshot query example and usage notes. A separate CSRF-protected action downloads `graphen.env`, matching the exported relative secrets_file. No LLM key is exported and neither export changes current or rotates credentials.

Observed: 92-case Python suite passed before the browser filename correction; after correction all 4 export/installed-consumer tests passed. All 14 UI tests and production build passed. The consumer installs the wheel into a disposable Python environment inside the test container, removes PYTHONPATH, runs outside checkout and verifies historical v1 evidence while current stays v2. Embedding is deterministic; this is not a live-model pilot or all-Python-version compatibility claim.

- [Non-secret bundle action](browser/01-nonsecret-bundle.png)
- [Separate explicit credential action](browser/02-separate-explicit-credential-action.png)
- [Actual video](browser/page@f6c82cbd803e74b5486f2e9f3f3ac1d3.webm)
- [Non-secret downloaded ZIP](browser/graphen-sdk-workspace.zip)
- [Trace before credential action](browser/trace-before-secret.zip), [trace after](browser/trace-after-secret.zip), [assertions](browser/report.json)
- [Terminal evidence](../index.html): Task 10.

Credential response contents are deliberately excluded from traces; no credential file is saved to retained evidence. Tests verify secret separation, exact host URI/workspace/embedding/snapshot, relative paths, same-origin/CSRF, no-store and unchanged credentials/current. The browser first revealed Chrome renaming a leading-dot `.env` to `env`; config, download and docs now consistently use `graphen.env`. The failed attempt is retained separately.

An initial installed-consumer attempt failed because the isolated dev image lacked setuptools/wheel. Those build tools were added only inside Docker; the failure was not accepted as feature RED. The canonical dev Dockerfile and resolved tool snapshot were updated. No host Conda environment was added or modified.
