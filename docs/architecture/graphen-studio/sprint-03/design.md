# Sprint 3 · Explore and inspect
2026-12-12 · Design for implementation · main dfa9eef plus existing uncommitted responsive shell, CSS, tests and page edits. Preserve those edits. Local single-workspace Studio.

## Decisions and HLD
D1 Keep Neo4j as the only graph store. React → same-origin FastAPI → guarded CatalogReader → SDKAdapter → public Engine → versioned Neo4j. No new index service, model calls, writes to corpus or background jobs. This avoids a second synchronized store and trades extra read queries for low disk usage.
D2 Resolve current through document pointers or use a saved snapshot's SELECTS. Assertions qualify by source_chunk_id, not just shared endpoints. Count distinct artifacts separately from document occurrences. Inspect any explicitly selected ready version, including historical versions. No raw vector, query language or private settings cross the boundary.
D3 Use responsive SVG for a focused neighborhood, accessible list controls and progressive disclosure instead of sending the full graph. Recenter to walk multiple hops. Preserve legacy tabs, keyboard navigation and worker-independent reads.

## Contracts and LLD
Read-only GET under /api/v1. Same keyword names on Engine. JSON objects. Optional snapshot_id defaults to current. Page with limit (1–100) and offset (>=0); stable order. Existing 409 setup, 404 missing, 422 invalid and 503 unavailable behavior.
* graph_statistics(snapshot_id=None) → /graph/statistics → {documents,chunks,occurrences,entities,assertions,entity_types:[{name,count}],relations:[{name,count}]}. Counts cover whole selection.
* explore_graph(snapshot_id=None,q='',entity_type='',name='',kind='',relation='',limit=20,offset=0) → /graph/explore → {items:[{name,type}],total,focus:{name,type}|null,edges:[{head,head_type,relation,tail,tail_type,evidence_quote,document_id,version,input_index}],edge_total}. Search by substring and exact entity_type. Explicit name+kind chooses focus, else first result. Incident assertions with source and optional relation filter, bounded to 40. Include isolated entities.
* inspect_document(document_id,version,limit=20,offset=0) → /documents/inspect → {document_id,version,total,items:[{input_index,chunk_id,text,entities,assertions}]}. Stored facts use retrieval/documents.py keys. Preserve repeated occurrences. UI links edge to exact chunk.
* React GraphExplorer and Inspector live under features/explore. Jump through #Inspector?document_id=…&version=…&index=… . Setup-aware shell. All state keyed to selection, reject stale responses.

## Review and handoff
S3-01 D1/D2 SDK + API → real disposable Neo4j, current vs historical, duplicate sources, bounds, missing records. S3-02 D3 graph → browser search, refocus, filters, statistics. S3-03 D2/D3 inspector → source jump, highlight, pagination. S3-04 shell and evidence → desktop/mobile, regressions, HTML. No deployment or migration. Full-graph analytics, editing, community detection and shortest paths remain follow-ups.

## Implementation review · 2026-12-12
* Opus 5.5 reviewed the contracts in Orca (task_a9a1d58c1851). Its three concerns were current selection writes, deduplicated chunks losing source occurrences, and deep links within Inspector.
* Engine reads pin ready version IDs in one read transaction per request. They do not invoke setup or resolve_view. Use a saved snapshot for agreement across requests during concurrent activations. Catalog listing endpoints retain their existing setup checks. The four-reader semaphore now allows up to 500 ms for a previous page to drain, then returns CATALOG_BUSY.
* An absent explicit focus yields null. Missing snapshot/version returns 404. A non-ready version returns 409. Distinct assertions are counted once in statistics, whereas edge_total counts every selected source. Input indices are contiguous on ready ingestion, from enumerate(texts). UI numbers add one.
* Inspector remounts on any hash change including an index-only jump. Browser checks cover direct reload, second page and history. UI tests reject stale data and verify Unicode offsets.
* The graph shows four adjacent entities per view and up to 40 assertion sources per focus. Statistics are computed on demand, including a relationship scan. Large-corpus performance and concurrent activation stress remain unmeasured. Rollback removes the additive views and routes without a data migration.
