/* Left rail of Graph Explorer: corpus insight first (D3). Every entity in it is a button that focuses or
   loads that entity on the canvas; distributions filter the canvas. */
import type {ReactNode} from 'react';
import {Kpis, formatNumber, shortId} from '../../ui';
import {colorForType, sourceHref} from './graphModel';
import type {Count, EntityRef, GraphOverview} from './types';

export type Filters = {entity_type: string; relation: string};

/** BarList variant with a pressed state, so an active filter is announced (local; ui/BarList has no selection). */
function FilterBars({label, items, active, onToggle, colorOf}: {
  label: string; items: Count[]; active: string; onToggle: (name: string) => void; colorOf?: (name: string) => string;
}) {
  const max = Math.max(1, ...items.map(item => item.count));
  return <ul className="bar-list gx-filter-bars" aria-label={label}>
    {items.map(item => <li key={item.name} className={'selectable' + (active === item.name ? ' gx-active' : '')}>
      <button type="button" className="bar-target truncate" aria-pressed={active === item.name} onClick={() => onToggle(item.name)}>
        {colorOf && <span className="gx-swatch" aria-hidden="true" style={{['--gx-swatch' as string]: colorOf(item.name)}}/>}
        {item.name}
      </button>
      <span className="num muted">{formatNumber(item.count)}</span>
      <span className="bar" aria-hidden="true"><span style={{inlineSize: `${(item.count / max) * 100}%`, ['--bar-color' as string]: colorOf?.(item.name)}}/></span>
    </li>)}
  </ul>;
}

function Section({title, hint, children}: {title: string; hint?: ReactNode; children: ReactNode}) {
  return <section className="section gx-section">
    <div className="section-header"><h3>{title}</h3>{hint && <><span className="spacer"/><span className="muted small">{hint}</span></>}</div>
    {children}
  </section>;
}

export function InsightsRail({overview, error, loading, retry, typeColors, filters, onFilter, onFocus, selectedId, snapshotPicker}: {
  overview?: GraphOverview; error?: string; loading: boolean; retry: () => void;
  typeColors: Map<string, string>; filters: Filters;
  onFilter: (name: keyof Filters, value: string) => void;
  onFocus: (entity: EntityRef) => void;
  selectedId?: string;
  snapshotPicker: ReactNode;
}) {
  const entities = overview?.entity_types.reduce((sum, item) => sum + item.count, 0) ?? 0;
  const relationships = overview?.relations.reduce((sum, item) => sum + item.count, 0) ?? 0;
  const titles = new Map(overview?.documents.map(doc => [doc.document_id, doc.title || doc.document_id]) ?? []);
  const toggle = (name: keyof Filters) => (value: string) => onFilter(name, filters[name] === value ? '' : value);
  return <aside className="pane rail gx-rail" aria-labelledby="gx-rail-title">
    <div className="pane-header"><h2 id="gx-rail-title">Insights</h2></div>
    <div className="pane-body">
      <div className="gx-snapshot">{snapshotPicker}</div>
      {error ? <div role="alert" className="gx-rail-error">
        <p>Insights are unavailable. {error}</p>
        <button type="button" className="sm" onClick={retry}>Retry</button>
      </div> : loading || !overview ? <div role="status" className="gx-skeleton" aria-label="Loading insights">
        {[0, 1, 2, 3].map(index => <span key={index}/>)}
      </div> : <>
        <Section title="Summary">
          <Kpis label="Graph totals" items={[
            {label: 'Entities', value: formatNumber(entities)},
            {label: 'Relationships', value: formatNumber(relationships), hint: 'extracted facts'},
            {label: 'Documents', value: formatNumber(overview.documents.length)},
            {label: 'Isolated', value: formatNumber(overview.isolated_entities), hint: 'no relationship'},
          ]}/>
        </Section>

        <Section title="Most connected" hint="relationships">
          {overview.top_entities.length ? <ul className="list gx-entity-list">
            {overview.top_entities.map(entity => <li key={entity.id}>
              <button type="button" className="list-item" aria-current={selectedId === entity.id ? 'true' : undefined}
                onClick={() => onFocus({id: entity.id, name: entity.name, type: entity.type})}>
                <span className="title truncate">{entity.name}</span>
                <span className="meta">
                  <span className="gx-swatch" aria-hidden="true" style={{['--gx-swatch' as string]: colorForType(typeColors, entity.type)}}/>
                  {entity.type} · {formatNumber(entity.degree)} relationships · {formatNumber(entity.documents)} {entity.documents === 1 ? 'document' : 'documents'}
                </span>
              </button>
            </li>)}
          </ul> : <p className="muted">No relationships yet.</p>}
        </Section>

        <Section title="Bridges" hint="shared by documents">
          {overview.bridges.length ? <ul className="list gx-entity-list">
            {overview.bridges.map(bridge => <li key={bridge.id}>
              <button type="button" className="list-item" aria-current={selectedId === bridge.id ? 'true' : undefined}
                onClick={() => onFocus({id: bridge.id, name: bridge.name, type: bridge.type})}>
                <span className="title truncate">{bridge.name}</span>
                <span className="meta">{bridge.type} · in {bridge.documents.length} documents</span>
                <span className="gx-docs">{bridge.documents.map(id => <span key={id} className="tag" title={id}>{shortId(titles.get(id) ?? id, 18)}</span>)}</span>
              </button>
            </li>)}
          </ul> : <p className="muted">No entity is mentioned by more than one document yet.</p>}
        </Section>

        <Section title="Entity types" hint={filters.entity_type ? 'filtering' : 'select to filter'}>
          <FilterBars label="Entity types" items={overview.entity_types} active={filters.entity_type}
            onToggle={toggle('entity_type')} colorOf={type => colorForType(typeColors, type)}/>
        </Section>

        <Section title="Relations" hint={filters.relation ? 'filtering' : 'select to filter'}>
          {overview.relations.length ? <FilterBars label="Relations" items={overview.relations} active={filters.relation} onToggle={toggle('relation')}/>
            : <p className="muted">No relations yet.</p>}
        </Section>

        <Section title="Documents" hint="contribution">
          {overview.documents.length ? <div className="table-scroll gx-docs-table">
            <table>
              <thead><tr><th scope="col">Document</th><th scope="col" className="num">Chunks</th><th scope="col" className="num">Entities</th><th scope="col" className="num">Facts</th></tr></thead>
              <tbody>{overview.documents.map(doc => <tr key={doc.document_id + '@' + doc.version}>
                <th scope="row"><a href={sourceHref({document_id: doc.document_id, version: doc.version})} title={`Inspect ${doc.document_id} · ${doc.version}`}>
                  <span className="truncate">{doc.title || doc.document_id}</span></a>
                  <span className="cell-sub">{shortId(doc.version, 12)}</span></th>
                <td className="num">{formatNumber(doc.chunks)}</td>
                <td className="num">{formatNumber(doc.entities)}</td>
                <td className="num">{formatNumber(doc.assertions)}</td>
              </tr>)}</tbody>
            </table>
          </div> : <p className="muted">No documents in this selection.</p>}
        </Section>
      </>}
    </div>
  </aside>;
}
