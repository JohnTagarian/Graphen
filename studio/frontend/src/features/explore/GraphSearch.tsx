/* Floating entity search: finds entities already on the canvas first, then searches the corpus
   (existing GET /graph/explore?q=) and loads the chosen entity onto the canvas. */
import {useEffect, useId, useMemo, useState} from 'react';
import {api} from '../../api';
import {findNodes, type ExplorerGraph} from './graphModel';
import type {EntityRef, ExploreResult} from './types';
import {errorText, query as toQuery} from './useRead';

type Remote = {q: string; items: EntityRef[]; error?: string};

export function GraphSearch({graph, revision, snapshot, onPick}: {
  graph: ExplorerGraph | null; revision: number; snapshot: string; onPick: (entity: EntityRef) => void;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState<Remote | null>(null);
  const q = text.trim();
  const local = useMemo(() => !graph || !q ? [] : findNodes(graph, q).map(node => {
    const attrs = graph.getNodeAttributes(node);
    return {id: node, name: attrs.name, type: attrs.entityType};
    // revision: the graph is mutated in place by merges
  }), [graph, q, revision]);
  const onCanvas = new Set(local.map(entity => entity.name + '\u0000' + entity.type));
  const corpus = remote?.q === q ? remote.items.filter(entity => !onCanvas.has(entity.name + '\u0000' + entity.type)) : [];

  function search(value: string, signal?: AbortSignal): Promise<Remote> {
    return api.request<ExploreResult>('/graph/explore?' + toQuery({snapshot_id: snapshot, q: value, limit: 8, offset: 0}), {signal})
      .then(result => ({q: value, items: result.items}), error => ({q: value, items: [], error: errorText(error)}));
  }

  useEffect(() => {
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void search(q, controller.signal).then(result => { if (!controller.signal.aborted) setRemote(result); });
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
    // search only depends on the snapshot, which is listed
  }, [q, snapshot]);

  function pick(entity: EntityRef) {
    setOpen(false);
    onPick(entity);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!q) return;
    if (local[0]) return pick(local[0]);
    setOpen(true);
    const result = remote?.q === q && !remote.error ? remote : await search(q);
    setRemote(result);
    if (result.items[0] && !result.error) pick(result.items[0]);
  }

  const showResults = open && !!q;
  return <form role="search" className="gx-search" onSubmit={submit}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}>
    <label className="gx-sr" htmlFor={id + '-input'}>Find entity</label>
    <input id={id + '-input'} type="search" placeholder="Find entity…" value={text} autoComplete="off"
      aria-expanded={showResults} aria-controls={id + '-results'}
      onChange={event => { setText(event.target.value); setOpen(true); }}
      onFocus={() => setOpen(true)}
      onKeyDown={event => { if (event.key === 'Escape' && showResults) { event.preventDefault(); setOpen(false); } }}/>
    <div id={id + '-results'} className="gx-results" hidden={!showResults}>
      {showResults && <>
        {local.length > 0 && <section aria-label="On the canvas">
          <h3 className="eyebrow">On the canvas</h3>
          <ul className="list">{local.map(entity => <li key={entity.id}>
            <button type="button" className="list-item" onClick={() => pick(entity)}>
              <span className="title">{entity.name}</span><span className="meta">{entity.type}</span>
            </button></li>)}</ul>
        </section>}
        {corpus.length > 0 && <section aria-label="In the corpus">
          <h3 className="eyebrow">Load from the corpus</h3>
          <ul className="list">{corpus.map(entity => <li key={entity.name + '\u0000' + entity.type}>
            <button type="button" className="list-item" onClick={() => pick(entity)}>
              <span className="title">{entity.name}</span><span className="meta">{entity.type}</span>
            </button></li>)}</ul>
        </section>}
        {remote?.q === q && remote.error && <p className="gx-results-note" role="alert">Search failed. {remote.error}</p>}
        {!local.length && !corpus.length && remote?.q === q && !remote.error && <p className="gx-results-note">No entity matches “{q}”.</p>}
        {!local.length && !corpus.length && remote?.q !== q && q.length >= 2 && <p className="gx-results-note" role="status">Searching…</p>}
      </>}
    </div>
  </form>;
}
