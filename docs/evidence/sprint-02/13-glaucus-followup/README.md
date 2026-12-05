# Glaucus follow-up — installed acceptance on restyled image

Run 2026-12-06 from worktree branch `JohnTagarian/continue-handoff-kb` (commits `4f4c623` activation-recovery paging, `38e3345` React-Portfolio design system, plus the `details` wrap fix committed with this evidence). Image `graphen-studio:local` `98022c505f2b` built from that source with cached dependency layers.

Command (tests/studio/acceptance only, not the 269-test whole suite): dev image `graphen-studio-dev:sprint02`, `GRAPHEN_STUDIO_RUN_COMPOSE_TESTS=1`, plugin jars copied from the marker-verified `.scratch/neo4j-test` of the sprint-02 worktree, isolated test Chrome CDP 19222. Result: **1 passed in 274.67s**; all five browser phases (setup-recovery, lifecycle, recovery, restore, restore-collision) and the installed host SDK consumer check printed PASS. Real Neo4j/APOC/GDS, deterministic model doubles, zero paid calls. Raw output: `acceptance-pytest.log` and `*-runner.log`.

A first run on the previous build of this branch also passed (281.44s); its screenshots showed an evidence-ID overflow in the Impact Before/After cards, fixed by `details { overflow-wrap:anywhere }` and re-verified here. Not re-run: real-Neo4j integration suite and the whole 269-test gate.
