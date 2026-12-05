# Final fresh review and one fix pass

Reviewer: gpt-6.1-terra, xhigh, fresh context, read-only. Frozen review range `0286018..ca0c66e`. No reviewer tests or live API calls; root owns verification. Candidate full installed gate passed **262 tests** with both Neo4j/Compose opt-ins, before the material review fixes below.

Accepted Important findings:
1. Reopen original saved preparation after navigation/key correction, preserving exact upload-scoped identity.
2. Restore a pinned setup candidate after failure/death before first config promotion.
3. Resolve an ambiguous pending submission before changed input can use a new key.
4. Identical transport retry retains its original server-selected generation after active settings change.
5. Serialize same-tab session bootstrap and safely refresh a stale CSRF token across tabs, preserving job keys.

One root TDD fix pass completed in `912f976`; no re-review was dispatched. **269 Python tests passed in 487.64s**, with both Neo4j and Compose enabled and no skips. **21 frontend tests + build passed**. All five browser phases passed against installed runtime `5026d73` with actual Neo4j/APOC/GDS and deterministic model doubles. No paid calls.

RED→GREEN: 7 backend regressions failed, then 25 targeted queue/import/recovery tests passed. Four client transport/session regressions and three GUI regressions failed, then all 21 frontend tests passed. Full suite and extended installed-browser acceptance passed after the fix pass.

| Browser proof | Screenshot | Video / trace |
|---|---|---|
| Failed setup after pin → refresh → explicit recovery | [recovered candidate](browser/setup-recovery/00-pinned-candidate-recovered-after-refresh.png) | [video](browser/setup-recovery/studio-installed-local-Studio-lifecycle-and-retained-results/video.webm) / [trace](browser/setup-recovery/studio-installed-local-Studio-lifecycle-and-retained-results/trace.zip) |
| PDF v1 10 days → v2 15 days, historical query + report | [Impact](browser/lifecycle/07-impact-10-to-15-days.png) | [video](browser/lifecycle/studio-installed-local-Studio-lifecycle-and-retained-results/video.webm) / [trace](browser/lifecycle/studio-installed-local-Studio-lifecycle-and-retained-results/trace.zip) |
| Correct key and retry exact saved original; cross-tab cookie; accepted-but-lost response | [same-source retry](browser/recovery/11-same-original-retried-after-key-correction.png), [pending request](browser/recovery/13-changed-request-blocked-until-resolution.png) | [video](browser/recovery/studio-installed-local-Studio-lifecycle-and-retained-results/video.webm) / [trace](browser/recovery/studio-installed-local-Studio-lifecycle-and-retained-results/trace.zip) |
| Restart keeps original query/report without replay | [restored report](browser/restore/09-restored-report-no-replay.png) | [video](browser/restore/studio-installed-local-Studio-lifecycle-and-retained-results/video.webm) / [trace](browser/restore/studio-installed-local-Studio-lifecycle-and-retained-results/trace.zip) |
| Host port collision preserves state/auth | [restored after collision](browser/restore-collision/09-restored-report-no-replay.png) | [video](browser/restore-collision/studio-installed-local-Studio-lifecycle-and-retained-results/video.webm) / [trace](browser/restore-collision/studio-installed-local-Studio-lifecycle-and-retained-results/trace.zip) |

Exact commands/revisions/exit codes: [terminal replay](../index.html), raw timestamped files in this directory. The parent pytest also installed a fresh SDK wheel outside checkout and read the exported v1 snapshot while current stayed v2.

Minor deferred: activation recovery currently reads only the first 1,000 documents; a later document may be described as current=None. This is a read-only recovery-message limitation; activation writes still require CAS. Root accepts Minor, records the limit, and does not add an unrelated pagination fix in this pass.

Declined behavior rulings: explicit deferred hosted/LAN/multiuser/OCR/graph editor/notifications/new recall benchmark/paid pilot remain out of scope. Root verifies final test outcomes and result-only documentation separately; reviewer did not claim those checks passed.
