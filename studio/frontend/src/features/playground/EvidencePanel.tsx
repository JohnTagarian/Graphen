import {useEffect, useId, useMemo, useRef, useState} from 'react';
import {api} from '../../api';
import {EmptyState, Tabs} from '../../ui';
import {Citation} from './Answer';
import {distinctFacts, distinctSources, errorText, formatScore, inspectHref, occurrenceLabel, scoreTitle, type Fact, type SourceVersion} from './lib';
import type {Chunk, EvidenceTab, EvidenceView, Run, Source} from './types';

type Props = {
  run?: Run;
  tab: EvidenceTab;
  onTab: (tab: EvidenceTab) => void;
  /** Open chunk ('' = none). */
  selected: string;
  /** Select a chunk; `reveal` switches to Chunks and scrolls it into view (citation chips). */
  onSelect: (chunkId: string, reveal?: boolean) => void;
  /** Incremented by explicit reveal requests. */
  reveal: number;
};

/** Right panel: ranked chunks, extracted facts and the document versions behind one saved result. */
export function EvidencePanel({run, tab, onTab, selected, onSelect, reveal}: Props) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const handled = useRef(reveal);
  const chunks = useMemo(() => run?.result.chunks ?? [], [run]);
  const facts = useMemo(() => distinctFacts(chunks), [chunks]);
  const sources = useMemo(() => distinctSources(chunks), [chunks]);
  useEffect(() => {
    if (reveal === handled.current) return;
    handled.current = reveal;
    panel.current?.querySelector<HTMLElement>('[data-open-chunk]')?.scrollIntoView?.({block: 'nearest'});
  }, [reveal]);
  const cite = (chunkId: string) => onSelect(chunkId, true);
  return <aside className="pane rail pg-evidence" aria-labelledby={titleId} ref={panel}>
    <div className="pane-header">
      <h2 id={titleId}>Evidence</h2>
      <span className="spacer"/>
      {run && <span className="muted small">{chunks.length === 1 ? '1 chunk' : `${chunks.length} chunks`}</span>}
    </div>
    {!run ? <EmptyState title="No evidence yet">Run or open a saved query to see its ranked chunks, extracted facts and sources.</EmptyState> :
      <Tabs label="Evidence views" selected={tab} onSelect={id => onTab(id as EvidenceTab)} tabs={[
        {id: 'chunks', label: 'Chunks', count: chunks.length},
        {id: 'facts', label: 'Facts', count: facts.length},
        {id: 'sources', label: 'Sources', count: sources.length},
      ]}>
        {tab === 'chunks' && <ChunkList key={run.id} runId={run.id} chunks={chunks} selected={selected}
          onToggle={id => onSelect(id === selected ? '' : id)} onShowFacts={() => onTab('facts')}/>}
        {tab === 'facts' && <FactsTable facts={facts} selected={selected} onCite={cite}/>}
        {tab === 'sources' && <SourcesTable sources={sources} onCite={cite}/>}
      </Tabs>}
  </aside>;
}

function ChunkList({runId, chunks, selected, onToggle, onShowFacts}: {runId: string; chunks: Chunk[]; selected: string; onToggle: (id: string) => void; onShowFacts: () => void}) {
  if (!chunks.length) return <EmptyState title="No chunks retrieved">This execution found no evidence in its snapshot.</EmptyState>;
  return <ol className="list pg-chunks" aria-label="Ranked chunks">
    {chunks.map(chunk => <ChunkItem key={chunk.chunk_id} runId={runId} chunk={chunk} open={chunk.chunk_id === selected}
      onToggle={() => onToggle(chunk.chunk_id)} onShowFacts={onShowFacts}/>)}
  </ol>;
}

function ChunkItem({runId, chunk, open, onToggle, onShowFacts}: {runId: string; chunk: Chunk; open: boolean; onToggle: () => void; onShowFacts: () => void}) {
  const titleId = useId(), metaId = useId(), excerptId = useId(), bodyId = useId();
  const source = chunk.sources[0];
  const match = chunk.matches?.[0];
  return <li className="pg-chunk" data-open-chunk={open ? '' : undefined}>
    <button type="button" className="list-item pg-chunk-head" aria-expanded={open} aria-controls={open ? bodyId : undefined}
      aria-labelledby={titleId} aria-describedby={open ? metaId : `${metaId} ${excerptId}`} onClick={onToggle}>
      <span className="pg-chunk-line">
        <span id={titleId} className="title">Chunk {chunk.rank}</span>
        <span id={metaId} className="pg-chunk-meta">
          <span className="truncate">{source ? `${source.document_id} · ${source.version}` : 'Source unavailable'}</span>
          {match && <span className="pg-score" title={scoreTitle(match)}>score {formatScore(match)}</span>}
        </span>
      </span>
      {!open && <span id={excerptId} className="pg-excerpt pg-clamp">{chunk.text}</span>}
    </button>
    {open && <ChunkDetail id={bodyId} runId={runId} chunk={chunk} onShowFacts={onShowFacts}/>}
  </li>;
}

function ChunkDetail({id, runId, chunk, onShowFacts}: {id: string; runId: string; chunk: Chunk; onShowFacts: () => void}) {
  const token = useRef(0);
  const [view, setView] = useState<EvidenceView>();
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  // Selecting another chunk unmounts this detail; late source responses for it are then ignored.
  useEffect(() => () => { token.current++; }, []);
  async function verify(source: Source) {
    const current = ++token.current;
    setError('');
    setView(undefined);
    setChecking(true);
    try {
      const value = await api.request<EvidenceView>('/queries/' + encodeURIComponent(runId) + '/source?' + new URLSearchParams({chunk_id: chunk.chunk_id, occurrence_id: source.occurrence_id}));
      if (current === token.current) setView(value);
    } catch (cause) {
      if (current === token.current) setError(errorText(cause));
    } finally {
      if (current === token.current) setChecking(false);
    }
  }
  const entities = (chunk.entities ?? []).filter(entity => entity.name);
  const facts = chunk.assertions?.length ?? 0;
  return <div id={id} className="pg-chunk-body">
    <div className="prose pg-chunk-text">{chunk.text}</div>
    {entities.length > 0 && <div>
      <h3 className="pg-subhead">Mentions</h3>
      <ul className="pg-tags">{entities.map((entity, index) => <li key={index} className="tag" title={entity.evidence_quote ?? undefined}>
        {entity.name}{entity.type && <span className="muted">&nbsp;· {entity.type}</span>}
      </li>)}</ul>
    </div>}
    {facts > 0 && <p className="pg-inline-action"><button type="button" className="ghost sm" onClick={onShowFacts}>Show {facts === 1 ? '1 extracted fact' : `${facts} extracted facts`}</button></p>}
    <div>
      <h3 className="pg-subhead">Source occurrences</h3>
      {chunk.sources.length === 0 ? <p className="muted small">Source provenance is unavailable for this chunk.</p> : <>
        <p className="muted small pg-note">Verify an occurrence to map it to its original file and page.</p>
        <ul className="pg-occurrences">{chunk.sources.map(source => <li key={source.occurrence_id}>
          <button type="button" className="sm" onClick={() => void verify(source)}>{occurrenceLabel(source)}</button>
          <a className="action sm ghost" href={inspectHref(source)} aria-label={`Inspect ${occurrenceLabel(source)}`}>Inspect</a>
        </li>)}</ul>
      </>}
    </div>
    {checking && <p className="muted small" role="status">Verifying source…</p>}
    {error && <p role="alert">{error}</p>}
    {view && <Verified view={view}/>}
  </div>;
}

function Verified({view}: {view: EvidenceView}) {
  const name = String(view.source.source.original_name ?? 'Original file');
  return <div className="pg-verified">
    <h3 className="pg-subhead">Verified source</h3>
    <p className="small">{occurrenceLabel(view.source)}</p>
    {view.upload_id ? <>
      <p className="small">{name} · {view.page_number === null ? 'Text document' : `Page ${view.page_number}`} · offsets [{view.source_start}, {view.source_end})</p>
      <p><a className="action sm" href={'/api/v1/uploads/' + encodeURIComponent(view.upload_id) + '/original'} download>Download original</a></p>
      <p className="muted small">If the original file is unavailable, its download returns 404. The saved evidence text above stays readable.</p>
    </> : <p className="muted small">File and page mapping unavailable. The SDK source and saved evidence stay readable.</p>}
    <details><summary className="small">Saved SDK source</summary><pre>{JSON.stringify(view.source, null, 2)}</pre></details>
  </div>;
}

function FactsTable({facts, selected, onCite}: {facts: Fact[]; selected: string; onCite: (chunkId: string) => void}) {
  if (!facts.length) return <EmptyState title="No extracted facts">None of the retrieved chunks has extracted facts.</EmptyState>;
  return <div className="table-scroll flush">
    <table className="pg-facts">
      <caption className="pg-sr-only">Facts extracted from the retrieved chunks, each followed by its evidence quote</caption>
      <thead><tr><th scope="col">Subject</th><th scope="col">Relation</th><th scope="col">Object</th></tr></thead>
      {facts.map(fact => {
        const mark = fact.chunk.chunk_id === selected ? 'selected' : undefined;
        return <tbody key={fact.key}>
          <tr className={mark}>
            <td>{fact.head || '—'}{fact.head_type && <span className="cell-sub">{fact.head_type}</span>}</td>
            <td><code className="pg-relation">{fact.relation || '—'}</code>{fact.relation_description && <span className="cell-sub pg-relation-note">{fact.relation_description}</span>}</td>
            <td>{fact.tail || '—'}{fact.tail_type && <span className="cell-sub">{fact.tail_type}</span>}</td>
          </tr>
          <tr className={mark}>
            <td colSpan={3} className="pg-fact-evidence">
              <span className="pg-sr-only">Evidence: </span>
              {fact.evidence_quote ? <q>{fact.evidence_quote}</q> : <span className="muted">No evidence quote saved</span>}
              <Citation chunk={fact.chunk} label={`Open chunk ${fact.chunk.rank}`} onSelect={onCite}/>
            </td>
          </tr>
        </tbody>;
      })}
    </table>
  </div>;
}

function SourcesTable({sources, onCite}: {sources: SourceVersion[]; onCite: (chunkId: string) => void}) {
  if (!sources.length) return <EmptyState title="No source provenance">The retrieved chunks carry no document version.</EmptyState>;
  return <div className="table-scroll flush">
    <table className="pg-sources">
      <caption className="pg-sr-only">Document versions that supplied the retrieved chunks</caption>
      <thead><tr><th scope="col">Document version</th><th scope="col">Chunks</th><th scope="col"><span className="pg-sr-only">Actions</span></th></tr></thead>
      <tbody>{sources.map(source => <tr key={source.key}>
        <td><span className="pg-source-id">{source.document_id}</span><span className="cell-sub">{source.version}{source.name ? ' · ' + source.name : ''}</span></td>
        <td><span className="pg-cite-row">{source.chunks.map(chunk => <Citation key={chunk.chunk_id} chunk={chunk} label={`Open chunk ${chunk.rank}`} onSelect={onCite}/>)}</span></td>
        <td className="actions"><a className="action sm ghost" href={inspectHref(source.first)} aria-label={`Inspect ${source.document_id} · ${source.version}`}>Inspect</a></td>
      </tr>)}</tbody>
    </table>
  </div>;
}
