/* Right-hand inspector for the selected node or edge. Evidence locations come from the existing
   GET /graph/explore endpoint (assertion occurrences with document, version and chunk index). */
import {useId, useState} from 'react';
import {Kpis, formatNumber} from '../../ui';
import {colorForType, sourceHref, type ExplorerGraph} from './graphModel';
import type {EntityRef, ExploreResult, Occurrence, Selection} from './types';
import {query, useRead} from './useRead';

const EVIDENCE_PREVIEW = 6;

function EvidenceList({occurrences, total}: {occurrences: Occurrence[]; total: number}) {
  const [all, setAll] = useState(false);
  const shown = all ? occurrences : occurrences.slice(0, EVIDENCE_PREVIEW);
  return <>
    <ul className="gx-evidence">
      {shown.map((item, index) => <li key={index}>
        {item.evidence_quote ? <blockquote>{item.evidence_quote}</blockquote> : <p className="muted small">No quote recorded.</p>}
        <p className="small gx-fact">{item.head} <span className="badge mono">{item.relation}</span> {item.tail}</p>
        <a href={sourceHref(item)} className="small">Open source · {item.document_id} · {item.version} · chunk {item.input_index + 1}</a>
      </li>)}
    </ul>
    {occurrences.length > EVIDENCE_PREVIEW && <button type="button" className="sm ghost" onClick={() => setAll(!all)} aria-expanded={all}>
      {all ? 'Show fewer' : `Show all ${occurrences.length}`}
    </button>}
    {total > occurrences.length && <p className="muted small">Showing the first {occurrences.length} of {formatNumber(total)} source occurrences.</p>}
  </>;
}

type Neighbor = {key: string; name: string; type: string; id?: string; count: number};
type Group = {key: string; relation: string; direction: 'out' | 'in'; neighbors: Map<string, Neighbor>};

/** Relations of a node grouped by relation type and direction: canvas edges first, corpus occurrences fill in the rest. */
export function relationGroups(graph: ExplorerGraph, node: string, occurrences: Occurrence[] = []): Group[] {
  const groups = new Map<string, Group>();
  const add = (relation: string, direction: 'out' | 'in', neighbor: Omit<Neighbor, 'key' | 'count'>, count: number, fromCanvas: boolean) => {
    const groupKey = relation + '|' + direction;
    const group = groups.get(groupKey) ?? {key: groupKey, relation, direction, neighbors: new Map()};
    groups.set(groupKey, group);
    const key = neighbor.name + '\u0000' + neighbor.type;
    const existing = group.neighbors.get(key);
    if (existing && fromCanvas) existing.count = count;
    else if (existing) { if (!existing.id) existing.count += count; }
    else group.neighbors.set(key, {...neighbor, key, count});
  };
  graph.forEachOutEdge(node, (_, attrs, _source, target) => {
    const other = graph.getNodeAttributes(target);
    add(attrs.relation, 'out', {id: target, name: other.name, type: other.entityType}, attrs.count, true);
  });
  graph.forEachInEdge(node, (_, attrs, source) => {
    const other = graph.getNodeAttributes(source);
    add(attrs.relation, 'in', {id: source, name: other.name, type: other.entityType}, attrs.count, true);
  });
  const self = graph.getNodeAttributes(node);
  for (const item of occurrences) {
    const isHead = item.head === self.name && item.head_type === self.entityType;
    const isTail = item.tail === self.name && item.tail_type === self.entityType;
    if (isHead) add(item.relation, 'out', {name: item.tail, type: item.tail_type}, 1, false);
    else if (isTail) add(item.relation, 'in', {name: item.head, type: item.head_type}, 1, false);
  }
  return [...groups.values()].sort((a, b) => a.relation.localeCompare(b.relation) || (a.direction === 'out' ? -1 : 1));
}

type Props = {
  graph: ExplorerGraph; selection: Selection; snapshot: string; typeColors: Map<string, string>;
  onClose(): void; onFocus(entity: EntityRef): void; onExpand(id: string): void; onCenter(id: string): void; onTogglePin(id: string): void;
  expanding: boolean;
};

export function GraphInspector(props: Props) {
  const {graph, selection, onClose} = props;
  const heading = useId();
  const valid = selection.kind === 'node' ? graph.hasNode(selection.id) : graph.hasEdge(selection.id);
  if (!valid) return null;
  const title = selection.kind === 'node' ? graph.getNodeAttribute(selection.id, 'name')
    : `${graph.getNodeAttribute(graph.source(selection.id), 'name')} → ${graph.getEdgeAttribute(selection.id, 'relation')} → ${graph.getNodeAttribute(graph.target(selection.id), 'name')}`;
  return <aside className="pane gx-inspector" aria-labelledby={heading}>
    <div className="pane-header">
      <div className="gx-inspector-title">
        <span className="eyebrow">{selection.kind === 'node' ? 'Entity' : 'Relationship'}</span>
        <h2 id={heading} className="truncate" title={title}>{title}</h2>
      </div>
      <span className="spacer"/>
      <button type="button" className="icon-btn sm ghost" aria-label="Close inspector" title="Close (Esc)" onClick={onClose}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </button>
    </div>
    <div className="pane-body">
      {selection.kind === 'node' ? <NodeDetails {...props} id={selection.id}/> : <EdgeDetails {...props} id={selection.id}/>}
    </div>
  </aside>;
}

function NodeDetails({graph, id, snapshot, typeColors, onFocus, onExpand, onCenter, onTogglePin, expanding}: Props & {id: string}) {
  const attrs = graph.getNodeAttributes(id);
  const explore = useRead<ExploreResult>('/graph/explore?' + query({snapshot_id: snapshot, name: attrs.name, kind: attrs.entityType, limit: 1, offset: 0}));
  const groups = relationGroups(graph, id, explore.data?.edges);
  return <div className="stack">
    <div className="cluster">
      <span className="badge"><span className="gx-swatch" aria-hidden="true" style={{['--gx-swatch' as string]: colorForType(typeColors, attrs.entityType)}}/>{attrs.entityType}</span>
      {attrs.fixed && <span className="badge">Pinned</span>}
      {attrs.community != null && attrs.community >= 0 && <span className="badge">Community {attrs.community + 1}</span>}
    </div>
    <Kpis label="Entity metrics" items={[
      {label: 'Relationships', value: formatNumber(attrs.degree)},
      {label: 'Mentions', value: formatNumber(attrs.mentions), hint: 'chunks'},
      {label: 'Documents', value: formatNumber(attrs.documents)},
    ]}/>
    <div className="cluster">
      <button type="button" className="sm primary" onClick={() => onExpand(id)} disabled={expanding}>{expanding ? 'Expanding…' : 'Expand neighbors'}</button>
      <button type="button" className="sm" onClick={() => onCenter(id)}>Center on canvas</button>
      <button type="button" className="sm" onClick={() => onTogglePin(id)}>{attrs.fixed ? 'Release pin' : 'Pin in place'}</button>
    </div>

    <section className="section gx-section">
      <div className="section-header"><h3>Relations</h3></div>
      {groups.length ? <div className="stack gx-relations">
        {groups.map(group => <div key={group.key}>
          <h4 className="gx-relation-title">
            {group.direction === 'in' && <span aria-hidden="true">← </span>}{group.relation}{group.direction === 'out' && <span aria-hidden="true"> →</span>}
            <span className="gx-sr">{group.direction === 'out' ? ' (outgoing)' : ' (incoming)'}</span>
            <span className="muted"> · {group.neighbors.size}</span>
          </h4>
          <ul className="gx-chips">{[...group.neighbors.values()].map(neighbor => <li key={neighbor.key}>
            <button type="button" className="sm gx-chip" onClick={() => onFocus({id: neighbor.id, name: neighbor.name, type: neighbor.type})}
              title={`${neighbor.type}${neighbor.id ? '' : ' · not on the canvas yet'}`}>
              <span className="gx-swatch" aria-hidden="true" style={{['--gx-swatch' as string]: colorForType(typeColors, neighbor.type)}}/>
              {neighbor.name}
              {neighbor.count > 1 && <><span className="muted" aria-hidden="true"> ×{neighbor.count}</span><span className="gx-sr">, {neighbor.count} assertions</span></>}
              {!neighbor.id && <span className="gx-sr"> (load onto the canvas)</span>}
            </button>
          </li>)}</ul>
        </div>)}
      </div> : explore.loading ? <p className="muted" role="status">Loading relations…</p> : <p className="muted">No relationships in this selection.</p>}
    </section>

    <section className="section gx-section">
      <div className="section-header"><h3>Evidence</h3></div>
      {explore.error ? <div role="alert"><p>{explore.error}</p><button type="button" className="sm" onClick={explore.retry}>Retry</button></div>
        : explore.loading ? <p className="muted" role="status">Loading evidence…</p>
        : explore.data?.edges.length ? <EvidenceList occurrences={explore.data.edges} total={explore.data.edge_total}/>
        : <p className="muted">No source quotes for this entity in this selection.</p>}
    </section>
  </div>;
}

function EdgeDetails({graph, id, snapshot, typeColors, onFocus}: Props & {id: string}) {
  const attrs = graph.getEdgeAttributes(id);
  const sourceId = graph.source(id), targetId = graph.target(id);
  const source = graph.getNodeAttributes(sourceId), target = graph.getNodeAttributes(targetId);
  const explore = useRead<ExploreResult>('/graph/explore?' + query({snapshot_id: snapshot, name: source.name, kind: source.entityType, relation: attrs.relation, limit: 1, offset: 0}));
  const occurrences = explore.data?.edges.filter(item => item.relation === attrs.relation &&
    item.head === source.name && item.head_type === source.entityType && item.tail === target.name && item.tail_type === target.entityType) ?? [];
  const quotes = attrs.evidence.filter(Boolean);
  const end = (nodeId: string, node: typeof source, role: string) =>
    <button type="button" className="sm gx-chip" onClick={() => onFocus({id: nodeId, name: node.name, type: node.entityType})}>
      <span className="gx-swatch" aria-hidden="true" style={{['--gx-swatch' as string]: colorForType(typeColors, node.entityType)}}/>
      <span className="gx-sr">{role}: </span>{node.name}<span className="muted"> · {node.entityType}</span>
    </button>;
  return <div className="stack">
    <div className="gx-triple">
      {end(sourceId, source, 'Source')}
      <span className="gx-arrow" aria-hidden="true">↓</span>
      <span className="badge mono">{attrs.relation}</span>
      <span className="gx-arrow" aria-hidden="true">↓</span>
      {end(targetId, target, 'Target')}
    </div>
    <Kpis label="Relationship metrics" items={[{label: 'Assertions', value: formatNumber(attrs.count)}, {label: 'Sources found', value: explore.data ? formatNumber(occurrences.length) : '…'}]}/>
    <section className="section gx-section">
      <div className="section-header"><h3>Evidence</h3></div>
      {explore.error ? <div role="alert"><p>{explore.error}</p><button type="button" className="sm" onClick={explore.retry}>Retry</button></div>
        : explore.loading ? <p className="muted" role="status">Loading evidence…</p>
        : occurrences.length ? <EvidenceList occurrences={occurrences} total={occurrences.length}/>
        : quotes.length ? <>
          <ul className="gx-evidence">{quotes.map((quote, index) => <li key={index}><blockquote>{quote}</blockquote></li>)}</ul>
          <p className="muted small">The exact chunks for these quotes are not available in this selection.</p>
        </> : <p className="muted">No source quotes recorded for this relationship.</p>}
    </section>
  </div>;
}
