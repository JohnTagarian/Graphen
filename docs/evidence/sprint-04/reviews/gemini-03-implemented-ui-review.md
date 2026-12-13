# Gemini 4 Neon (High) via Orca — review of the implemented UI (after screenshots)

2026-12-13 · read-only reviewer

### 1. Scorecard Against the Four Owner Complaints

1. **Every page was a stack of cards, hard to read, no focus — Solved (with minor console-page holdovers).**
   * *Proof:* [console-pages-01-overview.png](../../../../docs/evidence/sprint-04/after/console-pages-01-overview.png), [documents-crud-01-select-document.png](../../../../docs/evidence/sprint-04/after/documents-crud-01-select-document.png), [console-pages-02-activity.png](../../../../docs/evidence/sprint-04/after/console-pages-02-activity.png) replace the card stacks from [before/Documents.png](../../../../docs/evidence/sprint-04/before/Documents.png) with hairline split workbenches, dense tables, and one KPI strip.
   * *Falls short:* [console-pages-03-impact.png](../../../../docs/evidence/sprint-04/after/console-pages-03-impact.png) still stacks two long forms with legacy `Previous/Next` buttons next to `<select>`s, and [console-pages-02-activity.png](../../../../docs/evidence/sprint-04/after/console-pages-02-activity.png) opens to an empty right pane instead of auto-selecting the latest job.

2. **Documents only supported add — Solved.**
   * *Proof:* [documents-crud-03-renamed.png](../../../../docs/evidence/sprint-04/after/documents-crud-03-renamed.png), [documents-crud-07-deactivated.png](../../../../docs/evidence/sprint-04/after/documents-crud-07-deactivated.png), [documents-crud-09-delete-document-confirm.png](../../../../docs/evidence/sprint-04/after/documents-crud-09-delete-document-confirm.png), [documents-crud-11-import-drawer.png](../../../../docs/evidence/sprint-04/after/documents-crud-11-import-drawer.png), [documents-crud-13-snapshot-label.png](../../../../docs/evidence/sprint-04/after/documents-crud-13-snapshot-label.png). Master-detail, display title/tags editing, deactivation, blast-radius delete dialogs with type-to-confirm, slide-over import drawer, and inline snapshot renaming all work cleanly.
   * *Falls short:* Versions table clips its action buttons at 768px ([responsive-768-02-documents.png](../../../../docs/evidence/sprint-04/after/responsive-768-02-documents.png)), and `results.json` logs a 404 after delete.

3. **Graph Explorer had no insight and no real graph — Solved (with canvas-clutter rough edges).**
   * *Proof:* [graph-explorer-01-overview.png](../../../../docs/evidence/sprint-04/after/graph-explorer-01-overview.png), [graph-explorer-03-select-entity.png](../../../../docs/evidence/sprint-04/after/graph-explorer-03-select-entity.png), [graph-explorer-05-communities.png](../../../../docs/evidence/sprint-04/after/graph-explorer-05-communities.png), [graph-explorer-07-expand.png](../../../../docs/evidence/sprint-04/after/graph-explorer-07-expand.png). Opens directly on corpus insights (KPIs, hubs, bridges, clickable type/relation bars) + WebGL Sigma canvas with round degree-sized nodes, pan/zoom, drag-to-pin, Louvain communities, double-click expand, and evidence inspector.
   * *Falls short:* Edge labels collide directly onto node labels ([graph-explorer-07-expand.png](../../../../docs/evidence/sprint-04/after/graph-explorer-07-expand.png)), floating overlays crowd the canvas ([graph-explorer-08-search.png](../../../../docs/evidence/sprint-04/after/graph-explorer-08-search.png)), and mobile pushes the entire canvas below the fold ([responsive-390-03-explorer.png](../../../../docs/evidence/sprint-04/after/responsive-390-03-explorer.png)).

4. **Playground was stacked cards — Solved.**
   * *Proof:* [playground-02-saved-run.png](../../../../docs/evidence/sprint-04/after/playground-02-saved-run.png), [playground-04-facts.png](../../../../docs/evidence/sprint-04/after/playground-04-facts.png), [playground-05-sources.png](../../../../docs/evidence/sprint-04/after/playground-05-sources.png). Clean three-pane workbench (History | Thread + docked composer | Chunks/Facts/Sources), clickable `[1]` citation chips, and structured Facts table replacing raw JSON.
   * *Falls short:* The docked composer is too tall (~230px), squeezing the reading viewport.

---

### 2. Top 5 Remaining UX Problems Visible in `after/*.png`

1. **Documents Versions table clips action buttons off-screen at 768px**
   * *Seen in:* [responsive-768-02-documents.png](../../../../docs/evidence/sprint-04/after/responsive-768-02-documents.png) (`SOURCE FI` truncated; `Activate / Inspect / Delete` invisible).
   * *Cause & fix:* [documents.css](../../../../studio/frontend/src/features/documents/documents.css#L6) pins `--split-start: 360px`, leaving ~350px for detail at 768px.
   ```css
   @media (max-width: 64rem) { .doc-workbench > .doc-split { --split-start: 240px; } }
   ```

2. **Playground docked composer eats >35% of center-pane height**
   * *Seen in:* [playground-02-saved-run.png](../../../../docs/evidence/sprint-04/after/playground-02-saved-run.png), [playground-03-citation.png](../../../../docs/evidence/sprint-04/after/playground-03-citation.png) (4 stacked rows below the textarea).
   * *Cause & fix:* [playground.css](../../../../studio/frontend/src/features/playground/playground.css#L55-L61) forces `.pg-hint` onto its own full-width line (`flex: 1 1 100%`) and sets `3lh` textarea min-height.
   ```css
   .pg-composer textarea { min-block-size: calc(2lh + 14px); }
   .pg-actions > .pg-hint:first-child { flex: 0 1 auto; }
   ```
   Also set `rows={2}` in [Composer.tsx](../../../../studio/frontend/src/features/playground/Composer.tsx#L100).

3. **Graph Explorer: edge labels overwrite node labels, search dropdown covers toast, and mobile buries the canvas**
   * *Seen in:* [graph-explorer-07-expand.png](../../../../docs/evidence/sprint-04/after/graph-explorer-07-expand.png) (`CHAIRED_BY` painted directly over `Natthaya Boonsri`), [graph-explorer-08-search.png](../../../../docs/evidence/sprint-04/after/graph-explorer-08-search.png) (search menu covers `"Added 4 entities..."`), [responsive-390-03-explorer.png](../../../../docs/evidence/sprint-04/after/responsive-390-03-explorer.png) (canvas unreachable without long scroll).
   * *Fixes:*
     * In [GraphCanvas.tsx](../../../../studio/frontend/src/features/explore/GraphCanvas.tsx#L58-L59): show edge labels only on edge hover/selection (or add `labelBackground` / offset) so incident edges don't clash with node labels.
     * In [explorer.css](../../../../studio/frontend/src/features/explore/explorer.css#L44): place `.gx-notes` at `inset: auto var(--space-3) var(--space-3) auto` or auto-dismiss when search focuses.
     * In [explorer.css](../../../../studio/frontend/src/features/explore/explorer.css#L88-L92): reorder `.gx-stage { order: -1; }` on `@media (max-width: 47.999rem)` (or add Playground's `Show insights` collapse toggle) so the graph appears first on phones.

4. **Graph Explorer left rail repeats `Corpus` twice and shows conflicting relationship counts (`78` vs `60`)**
   * *Seen in:* [graph-explorer-01-overview.png](../../../../docs/evidence/sprint-04/after/graph-explorer-01-overview.png) (`Corpus` select label directly above `Corpus` KPI heading; KPI says `Relationships 78` while legend says `Showing 46 entities and 60 relationships`, and legend overlaps nodes in [graph-explorer-03-select-entity.png](../../../../docs/evidence/sprint-04/after/graph-explorer-03-select-entity.png)).
   * *Fixes:*
     * In [InsightsRail.tsx](../../../../studio/frontend/src/features/explore/InsightsRail.tsx#L56): rename the KPI section title `"Corpus"` → `"Summary"` (or omit the heading above `<Kpis>`).
     * Clarify the legend summary copy: `"Showing 46 entities · 60 grouped edges (78 assertions)"` and add a small collapse toggle on `.gx-legend`.

5. **Overview shows scary `unknown` health dots and unstyled `ok` query badges**
   * *Seen in:* [console-pages-01-overview.png](../../../../docs/evidence/sprint-04/after/console-pages-01-overview.png) (`Database ● unknown` ×5 right under `Setup ready`; `ok` badges are plain white next to green `v1`/`completed`).
   * *Fixes:* In [overview/index.tsx](../../../../studio/frontend/src/features/overview/index.tsx#L85) render `check.state === 'unknown' ? 'not checked' : check.state`, and on [overview/index.tsx](../../../../studio/frontend/src/features/overview/index.tsx#L118) swap `<span className="badge">` for `<StatusBadge state={run.result.status}>`.

---

### 3. Broken or Inconsistent Details Across Pages

* **Duplicate `Worker running` indicator:** Shown in both `.topbar-status` and `.sidebar-footer` on every desktop page—and a *third* time in Overview's health strip ([console-pages-01-overview.png](../../../../docs/evidence/sprint-04/after/console-pages-01-overview.png)). Keep it in `.topbar-status` only (or hide `.sidebar-footer .status-dot` on desktop).
* **Ghost-button inconsistency in Documents tables:** In [documents-crud-01-select-document.png](../../../../docs/evidence/sprint-04/after/documents-crud-01-select-document.png), `Inspect` ([Versions.tsx](../../../../studio/frontend/src/features/documents/Versions.tsx#L73)) is borderless between bordered `Activate` and `Delete`; in [documents-crud-13-snapshot-label.png](../../../../docs/evidence/sprint-04/after/documents-crud-13-snapshot-label.png), `Rename` ([Snapshots.tsx](../../../../studio/frontend/src/features/documents/Snapshots.tsx#L71)) floats as plain text next to the label. Use `className="action sm"` / `className="sm"` (or move `Rename` to a right-aligned `Actions` cell).
* **Redundant ID on untitled documents:** [documents-crud-01-select-document.png](../../../../docs/evidence/sprint-04/after/documents-crud-01-select-document.png) shows `MQL-SLA-009` directly above `ID MQL-SLA-009`. Hide the `ID …` subtitle when `title` is empty (as Overview already does).
* **Mixed US/UK English:** `initialization` ([App.tsx](../../../../studio/frontend/src/App.tsx#L43)) and `Organization` ([graph-explorer-01-overview.png](../../../../docs/evidence/sprint-04/after/graph-explorer-01-overview.png)) vs `colour`, `neighbours`, `centre`, `organisations`. Pick one locale across UI copy.
* **Console 404 after delete:** `results.json` logs one 404 during `documents-crud`—[documents/index.tsx](../../../../studio/frontend/src/features/documents/index.tsx#L85) refetches `/document-versions` for the deleted `selected` ID before `setSelected('')` clears it.
* **Auto-select inconsistency:** Documents selects row 1 on load; [console-pages-02-activity.png](../../../../docs/evidence/sprint-04/after/console-pages-02-activity.png) leaves the right half empty despite 47 jobs.
