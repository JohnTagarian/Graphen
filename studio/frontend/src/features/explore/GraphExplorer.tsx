/* Graph Explorer (Sprint 4, D3): insight rail · WebGL canvas · inspector.
   Default view = induced subgraph of the top-N entities by degree (GET /graph/subgraph); expanding merges
   neighbours client-side. Deep link: #Explorer?name=…&kind=… focuses an entity. */
import {useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode} from 'react';
import {api} from '../../api';
import {EmptyState, Segmented, formatNumber, shortId} from '../../ui';
import {GraphCanvas, type GraphCanvasHandle} from './GraphCanvas';
import {GraphInspector} from './GraphInspector';
import {GraphSearch} from './GraphSearch';
import {InsightsRail, type Filters} from './InsightsRail';
import {applyColors, buildGraph, findNodeByEntity, legendEntries, mergeSubgraph, rankTypes, summarize, typeColorMap, type ExplorerGraph} from './graphModel';
import type {ColorMode, EntityRef, GraphOverview, Selection, Snapshot, Subgraph} from './types';
import {errorText, query, useRead} from './useRead';
import './explorer.css';

export const DEFAULT_LIMIT = 80;
export const LIMIT_OPTIONS = [40, 80, 120, 150];
export const EXPAND_LIMIT = 40;
const noFilters: Filters = {entity_type: '', relation: ''};

function focusFromHash(): EntityRef | null {
  const [page, search = ''] = location.hash.split('?');
  if (page !== '#Explorer') return null;
  const params = new URLSearchParams(search);
  const name = params.get('name'), kind = params.get('kind');
  return name && kind ? {name, type: kind} : null;
}

function snapshotLabel(snapshot: Snapshot) {
  const count = snapshot.versions ? Object.keys(snapshot.versions).length : null;
  const size = count == null ? '' : ` · ${count} ${count === 1 ? 'document' : 'documents'}`;
  return (snapshot.label ? snapshot.label + ' · ' : '') + shortId(snapshot.snapshot_id, 14) + size;
}

export function GraphExplorer() {
  const [snapshot, setSnapshot] = useState('');
  const [focus, setFocus] = useState(() => ({entity: focusFromHash(), nonce: 0}));
  useEffect(() => {
    const changed = () => {
      const entity = focusFromHash();
      if (entity) setFocus(previous => ({entity, nonce: previous.nonce + 1}));
    };
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  const snapshots = useRead<{items: Snapshot[]}>('/snapshots?limit=100&offset=0');
  const picker = <label>Corpus
    <select value={snapshot} onChange={event => setSnapshot(event.target.value)}>
      <option value="">Current corpus</option>
      {snapshots.data?.items.map(item => <option key={item.snapshot_id} value={item.snapshot_id}>{snapshotLabel(item)}</option>)}
    </select>
    {snapshots.error && <span className="field-hint">Snapshots are unavailable: {snapshots.error}</span>}
  </label>;
  // A snapshot is a different corpus: filters, selection and canvas start over.
  return <div className="workbench gx">
    <Workspace key={snapshot} snapshot={snapshot} picker={picker} focus={focus}/>
  </div>;
}

type Message = {text: string; tone: 'info' | 'error'};

function Workspace({snapshot, picker, focus}: {snapshot: string; picker: ReactNode; focus: {entity: EntityRef | null; nonce: number}}) {
  const overview = useRead<GraphOverview>('/graph/overview?' + query({snapshot_id: snapshot, limit: 10}));
  const [filters, setFilters] = useState<Filters>(noFilters);
  const [limit, setLimit] = useState(DEFAULT_LIMIT);
  const [colorMode, setColorMode] = useState<ColorMode>('type');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [view, setView] = useState<{graph: ExplorerGraph; truncated: boolean} | null>(null);
  const [loaded, setLoaded] = useState<{key: string; error?: string}>();
  const [attempt, setAttempt] = useState(0);
  const [revision, bump] = useReducer((value: number) => value + 1, 0);
  const [, setPainted] = useState(0);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [layoutRunning, setLayoutRunning] = useState(false);
  const canvas = useRef<GraphCanvasHandle>(null);
  const stageHeading = useRef<HTMLHeadingElement>(null);
  const inspector = useRef<HTMLDivElement>(null);
  const graph = view?.graph ?? null;
  const graphRef = useRef(graph);
  graphRef.current = graph;

  const basePath = '/graph/subgraph?' + query({snapshot_id: snapshot, entity_type: filters.entity_type, relation: filters.relation, limit});
  const baseKey = attempt + '|' + basePath;
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    api.request<Subgraph>(basePath, {signal}).then(subgraph => {
      if (signal.aborted) return;
      setView({graph: buildGraph(subgraph), truncated: !!subgraph.truncated});
      setSelection(null);
      setLoaded({key: baseKey});
    }, error => {
      if (!signal.aborted) setLoaded({key: baseKey, error: errorText(error)});
    });
    return () => controller.abort();
  }, [basePath, baseKey]);
  const loading = loaded?.key !== baseKey;
  const loadError = loading ? undefined : loaded?.error;

  const typeColors = useMemo(() => typeColorMap(rankTypes(overview.data?.entity_types, graph ?? undefined)), [overview.data, graph]);
  useEffect(() => {
    if (!graph) return;
    applyColors(graph, colorMode, typeColors);
    setPainted(value => value + 1);
  }, [graph, colorMode, typeColors, revision]);

  const say = (text: string, tone: Message['tone'] = 'info') => setMessage({text, tone});

  /** Select an entity: on the canvas already → select and centre; otherwise load its neighbourhood and merge it. */
  const focusEntity = useCallback(async (entity: EntityRef) => {
    const current = graphRef.current;
    if (!current) return;
    const existing = entity.id && current.hasNode(entity.id) ? entity.id : findNodeByEntity(current, entity.name, entity.type);
    if (existing) {
      setSelection({kind: 'node', id: existing});
      canvas.current?.focusNode(existing);
      return;
    }
    setBusy(entity.id ?? entity.name);
    try {
      const subgraph = await api.request<Subgraph>('/graph/subgraph?' + query({snapshot_id: snapshot, name: entity.name, kind: entity.type, relation: filters.relation, limit: EXPAND_LIMIT}));
      if (graphRef.current !== current) return;
      const added = mergeSubgraph(current, subgraph);
      const id = subgraph.nodes.find(node => node.name === entity.name && node.type === entity.type)?.id ?? findNodeByEntity(current, entity.name, entity.type);
      bump();
      if (!id) return say(`${entity.name} is not in this selection.`, 'error');
      const neighbours = added.nodes.filter(node => node !== id).length;
      say(`Loaded ${entity.name} onto the canvas` + (neighbours ? ` with ${neighbours} new ${neighbours === 1 ? 'neighbor' : 'neighbors'}.` : '.'));
      setSelection({kind: 'node', id});
      canvas.current?.relayout(2000);
    } catch (error) {
      say(`Could not load ${entity.name}. ${errorText(error)}`, 'error');
    } finally {
      setBusy(null);
    }
  }, [snapshot, filters.relation]);

  /** Double-click or "Expand neighbours": fetch the entity's neighbourhood and merge it around the node. */
  const expand = useCallback(async (id: string) => {
    const current = graphRef.current;
    if (!current?.hasNode(id)) return;
    const {name, entityType} = current.getNodeAttributes(id);
    setBusy(id);
    try {
      const subgraph = await api.request<Subgraph>('/graph/subgraph?' + query({snapshot_id: snapshot, name, kind: entityType, relation: filters.relation, limit: EXPAND_LIMIT}));
      if (graphRef.current !== current) return;
      const added = mergeSubgraph(current, subgraph, id);
      bump();
      if (!added.nodes.length && !added.edges.length) return say(`Every neighbor of ${name} is already on the canvas.`);
      say(`Added ${added.nodes.length} ${added.nodes.length === 1 ? 'entity' : 'entities'} and ${added.edges.length} ${added.edges.length === 1 ? 'relationship' : 'relationships'} around ${name}.`);
      canvas.current?.relayout(2000);
    } catch (error) {
      say(`Could not expand ${name}. ${errorText(error)}`, 'error');
    } finally {
      setBusy(null);
    }
  }, [snapshot, filters.relation]);

  // Deep link (#Explorer?name=…&kind=…): focus once the canvas has loaded.
  const handled = useRef(-1);
  useEffect(() => {
    if (!graph || !focus.entity || handled.current === focus.nonce) return;
    handled.current = focus.nonce;
    void focusEntity(focus.entity);
  }, [graph, focus, focusEntity]);

  const closeInspector = useCallback(() => {
    const inside = inspector.current?.contains(document.activeElement) || document.activeElement === document.body;
    setSelection(null);
    // The stage heading is always rendered, so focus never falls back to <body> when the inspector unmounts.
    if (inside) stageHeading.current?.focus();
  }, []);
  useEffect(() => {
    if (!selection) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if ((event.target as Element | null)?.closest?.('dialog, [popover]')) return;
      closeInspector();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [selection, closeInspector]);

  function togglePin(id: string) {
    if (!graph?.hasNode(id)) return;
    graph.setNodeAttribute(id, 'fixed', !graph.getNodeAttribute(id, 'fixed'));
    bump();
  }
  function releasePins() {
    if (!graph) return;
    graph.updateEachNodeAttributes((_, attrs) => ({...attrs, fixed: false}));
    bump();
    canvas.current?.relayout();
  }
  function setFilter(name: keyof Filters, value: string) {
    setFilters(previous => ({...previous, [name]: value}));
  }

  const totalEntities = overview.data?.entity_types.reduce((sum, item) => sum + item.count, 0);
  const total = filters.relation ? null : filters.entity_type
    ? overview.data?.entity_types.find(item => item.name === filters.entity_type)?.count
    : totalEntities;
  const summary = graph ? summarize({entities: graph.order, relationships: graph.size, truncated: !!view?.truncated, total}) : '';
  const legend = graph ? legendEntries(graph, colorMode, typeColors) : [];
  const pins = graph ? graph.filterNodes((_, attrs) => !!attrs.fixed).length : 0;
  const filtered = !!(filters.entity_type || filters.relation);
  const empty = !!graph && graph.order === 0;
  const selected = selection && graph && (selection.kind === 'node' ? graph.hasNode(selection.id) : graph.hasEdge(selection.id)) ? selection : null;

  return <div className="split gx-split">
    <InsightsRail overview={overview.data} error={overview.error} loading={overview.loading} retry={overview.retry}
      typeColors={typeColors} filters={filters} onFilter={setFilter} onFocus={entity => void focusEntity(entity)}
      selectedId={selected?.kind === 'node' ? selected.id : undefined} snapshotPicker={picker}/>

    <section className="gx-stage" aria-labelledby="gx-stage-title" aria-busy={loading || !!busy}>
      <h2 id="gx-stage-title" className="gx-sr" tabIndex={-1} ref={stageHeading}>Graph canvas</h2>
      {graph && !empty && <GraphCanvas ref={canvas} graph={graph} selection={selected} label={summary}
        onSelect={setSelection} onExpand={id => void expand(id)} onPinsChange={bump} onLayoutChange={setLayoutRunning}/>}

      <div className="gx-top">
        <div className="gx-float gx-find">
          <GraphSearch graph={graph} revision={revision} snapshot={snapshot} onPick={entity => void focusEntity(entity)}/>
          {filtered && <div className="gx-filters" aria-label="Active filters" role="group">
            {filters.entity_type && <button type="button" className="sm gx-chip" onClick={() => setFilter('entity_type', '')}>
              Type: {filters.entity_type}<span className="gx-sr">, remove filter</span><span aria-hidden="true"> ×</span></button>}
            {filters.relation && <button type="button" className="sm gx-chip" onClick={() => setFilter('relation', '')}>
              Relation: {filters.relation}<span className="gx-sr">, remove filter</span><span aria-hidden="true"> ×</span></button>}
            <button type="button" className="sm ghost" onClick={() => setFilters(noFilters)}>Clear filters</button>
          </div>}
        </div>
        <div className="gx-float gx-tools" role="group" aria-label="Graph view">
          <Segmented label="Color nodes by" value={colorMode} onChange={setColorMode}
            options={[{value: 'type', label: 'Type'}, {value: 'community', label: 'Community'}]}/>
          <label>Entities
            <select value={limit} onChange={event => setLimit(Number(event.target.value))}>
              {LIMIT_OPTIONS.map(option => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
          <button type="button" className="sm" onClick={() => canvas.current?.relayout()} disabled={!graph || empty}>
            {layoutRunning ? 'Laying out…' : 'Re-run layout'}</button>
          <button type="button" className="sm" onClick={releasePins} disabled={!pins}>Release pins{pins ? ` (${pins})` : ''}</button>
        </div>
        <div className="gx-notes">
        {message && <div className={'gx-float gx-message' + (message.tone === 'error' ? ' banner danger' : ' banner info')}>
          <span role={message.tone === 'error' ? 'alert' : 'status'}>{message.text}</span>
          <button type="button" className="icon-btn sm ghost" aria-label="Dismiss message" onClick={() => setMessage(null)}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
        </div>}
        {(loading || busy) && graph && <p className="gx-float gx-busy" role="status">{busy ? 'Loading neighbors…' : 'Loading graph…'}</p>}
        </div>
      </div>

      {graph && !empty && <div className="gx-float gx-zoom" role="group" aria-label="Zoom">
        <button type="button" className="icon-btn sm" aria-label="Zoom in" title="Zoom in" onClick={() => canvas.current?.zoomIn()}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14"/></svg></button>
        <button type="button" className="icon-btn sm" aria-label="Zoom out" title="Zoom out" onClick={() => canvas.current?.zoomOut()}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 12h14"/></svg></button>
        <button type="button" className="icon-btn sm" aria-label="Fit graph to view" title="Fit to view" onClick={() => canvas.current?.fit()}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
      </div>}

      {graph && !empty && <div className="gx-float gx-legend">
        <p className="gx-summary" role="status">{summary}</p>
        <h3 className="eyebrow">{colorMode === 'type' ? 'Color = entity type' : 'Color = community (Louvain)'}</h3>
        <ul aria-label="Legend">{legend.map(entry => <li key={entry.key}>
          <span className="gx-swatch" aria-hidden="true" style={{['--gx-swatch' as string]: entry.color}}/>
          <span className="truncate">{entry.label}</span><span className="num muted">{formatNumber(entry.count)}</span>
        </li>)}</ul>
        <p className="gx-hint muted">Size = relationships · drag to pin · double-click to expand</p>
      </div>}

      {loading && !graph && <div className="gx-overlay" role="status"><span className="gx-spinner" aria-hidden="true"/>Loading graph…</div>}
      {loadError && <div className="gx-overlay"><div className="empty">
        <h3>The graph could not load</h3>
        <p role="alert">{loadError}</p>
        <button type="button" onClick={() => setAttempt(value => value + 1)}>Retry</button>
      </div></div>}
      {!loading && !loadError && empty && <div className="gx-overlay">
        {filtered ? <EmptyState title="No entities match these filters" action={<button type="button" onClick={() => setFilters(noFilters)}>Clear filters</button>}>
          Try another entity type or relation.
        </EmptyState> : <EmptyState title="No entities yet" action={<a className="action primary" href="#Documents">Add documents</a>}>
          Import documents to extract entities and relationships, then come back to explore them.
        </EmptyState>}
      </div>}
    </section>

    {selected && graph && <div ref={inspector} className="gx-inspector-slot">
      <GraphInspector key={selected.kind + ':' + selected.id} graph={graph} selection={selected} snapshot={snapshot} typeColors={typeColors}
        onClose={closeInspector} onFocus={entity => void focusEntity(entity)} onExpand={id => void expand(id)}
        onCenter={id => canvas.current?.focusNode(id)} onTogglePin={togglePin} expanding={busy === selected.id}/>
    </div>}
  </div>;
}
