import {useId, useState, type Ref} from 'react';
import {Menu, RelativeTime, StatusBadge} from '../../ui';
import {clip, outputLabel, toolLabel} from './lib';
import type {Run, Submitted} from './types';

type Props = {
  runs: Run[];
  total: number;
  filter: string;
  onFilter: (value: string) => void;
  loading: boolean;
  error: string;
  hasMore: boolean;
  selectedId: string;
  pending?: Submitted;
  pendingSelected: boolean;
  onSelect: (id: string) => void;
  onSelectPending: () => void;
  onNew: () => void;
  onLoadMore: () => void;
  onRetry: () => void;
  onDelete: (run: Run) => void;
  listRef: Ref<HTMLUListElement>;
  newRef: Ref<HTMLButtonElement>;
};

/** Left rail: saved executions, newest first. Filtering applies to the pages already loaded. */
export function History(props: Props) {
  const {runs, total, filter, loading, error, hasMore, selectedId, pending, pendingSelected} = props;
  const titleId = useId(), bodyId = useId();
  const [open, setOpen] = useState(false);
  const empty = !loading && !error && total === 0 && !pending;
  /** Up/Down move between rows (Tab still reaches each row's actions menu). */
  function arrows(event: React.KeyboardEvent<HTMLUListElement>) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>(':scope > li > .list-item')];
    const index = items.indexOf(event.target as HTMLElement);
    if (index < 0) return;
    event.preventDefault();
    items[Math.min(items.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  }
  return <aside className="pane rail pg-history" aria-labelledby={titleId} data-open={open ? '' : undefined}>
    <div className="pane-header">
      <h2 id={titleId}>History</h2>
      <span className="spacer"/>
      <button type="button" className="ghost sm pg-history-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(value => !value)}>
        {open ? 'Hide list' : `Show list (${total.toLocaleString('en')})`}
      </button>
      <button type="button" className="sm" ref={props.newRef} onClick={props.onNew}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14"/></svg>
        New query
      </button>
    </div>
    <div id={bodyId} className="pg-history-body">
      <div className="pg-history-filter">
        <input type="search" aria-label="Filter history" placeholder="Filter loaded queries" value={filter} onChange={event => props.onFilter(event.target.value)}/>
      </div>
      {error && <div className="pg-history-status" role="alert">{error} <button type="button" className="sm" onClick={props.onRetry}>Retry</button></div>}
      <ul className="list" ref={props.listRef} aria-label="Saved queries" onKeyDown={arrows}>
        {pending && !pending.runId && <li>
          <button type="button" className="list-item" aria-current={pendingSelected ? 'true' : undefined} onClick={props.onSelectPending}>
            <span className="title pg-clamp">{pending.question}</span>
            <span className="meta pg-row-meta">
              <StatusBadge state={pending.state ?? 'queued'}>{pending.state ?? 'submitted'}</StatusBadge>
              <span className="tag">{toolLabel(pending.tool)}</span><span className="tag">{outputLabel(pending.output)}</span>
            </span>
          </button>
        </li>}
        {runs.map(run => <li key={run.id} className="pg-history-row">
          <button type="button" className="list-item" data-run-id={run.id} aria-current={run.id === selectedId ? 'true' : undefined} onClick={() => props.onSelect(run.id)}>
            <span className="title pg-clamp">{run.result.question}</span>
            <span className="meta pg-row-meta">
              <RelativeTime value={run.created_at}/>
              <span className="tag">{toolLabel(run.result.tool)}</span>
              <span className="tag">{outputLabel(run.result.output)}</span>
              {run.result.status === 'no_evidence' && <StatusBadge state="warning">No evidence</StatusBadge>}
            </span>
          </button>
          <Menu label={`Actions for “${clip(run.result.question, 48)}”`}
            items={[{label: 'Delete from history', danger: true, onSelect: () => props.onDelete(run)}]}/>
        </li>)}
      </ul>
      {loading && <p className="pg-history-status" role="status">Loading history…</p>}
      {empty && <p className="pg-history-status">No saved queries yet. Run one to start your history.</p>}
      {!loading && filter && total > 0 && runs.length === 0 && <p className="pg-history-status">No loaded query matches “{clip(filter, 40)}”.</p>}
      {hasMore && <div className="pg-history-more">
        <button type="button" className="sm" disabled={loading} onClick={props.onLoadMore}>Load more</button>
      </div>}
    </div>
  </aside>;
}
