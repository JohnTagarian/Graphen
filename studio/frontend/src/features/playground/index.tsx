/* Playground (Sprint 4, D4): history rail · question/answer thread with a docked composer · evidence panel. */
import {useCallback, useEffect, useRef, useState} from 'react';
import {ApiError, api, type Job} from '../../api';
import {ConfirmDialog} from '../../ui';
import {Composer} from './Composer';
import {EvidencePanel} from './EvidencePanel';
import {History} from './History';
import {Turn, Welcome} from './Thread';
import {PAGE, clip, deleteSavedRun, errorText} from './lib';
import type {EvidenceTab, Run, Submitted} from './types';
import './playground.css';

const unique = (runs: Run[]) => runs.filter((run, index) => runs.findIndex(other => other.id === run.id) === index);

export function Playground({ready = false}: {ready?: boolean}) {
  /* ---------- History (pages of GET /queries) ---------- */
  const [runs, setRuns] = useState<Run[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [filter, setFilter] = useState('');
  const historyToken = useRef(0);
  const runsRef = useRef(runs);
  runsRef.current = runs;

  /** Reload the first `count` rows (whole pages) so additions and deletions elsewhere are reflected. */
  const reloadHistory = useCallback(async (count: number) => {
    const token = ++historyToken.current;
    setHistoryLoading(true);
    try {
      const items: Run[] = [];
      let more = false;
      for (let offset = 0; offset < Math.max(count, PAGE); offset += PAGE) {
        const page = await api.request<{items: Run[]}>(`/queries?limit=${PAGE}&offset=${offset}`);
        items.push(...page.items);
        more = page.items.length === PAGE;
        if (!more) break;
      }
      if (token !== historyToken.current) return;
      setRuns(unique(items));
      setHasMore(more);
      setHistoryError('');
    } catch (cause) {
      if (token === historyToken.current) setHistoryError(errorText(cause));
    } finally {
      if (token === historyToken.current) setHistoryLoading(false);
    }
  }, []);
  async function loadMore() {
    const token = ++historyToken.current;
    setHistoryLoading(true);
    try {
      const page = await api.request<{items: Run[]}>(`/queries?limit=${PAGE}&offset=${runsRef.current.length}`);
      if (token !== historyToken.current) return;
      setRuns(current => unique([...current, ...page.items]));
      setHasMore(page.items.length === PAGE);
      setHistoryError('');
    } catch (cause) {
      if (token === historyToken.current) setHistoryError(errorText(cause));
    } finally {
      if (token === historyToken.current) setHistoryLoading(false);
    }
  }
  useEffect(() => {
    void reloadHistory(PAGE);
    return () => { historyToken.current++; };
  }, [reloadHistory]);
  const needle = filter.trim().toLowerCase();
  const visible = needle ? runs.filter(run => run.result.question.toLowerCase().includes(needle) || run.snapshot_id.toLowerCase().includes(needle)) : runs;

  /* ---------- Selected saved run (?run=) ---------- */
  const [runId, setRunId] = useState(() => new URLSearchParams(location.search).get('run') ?? '');
  const [fetched, setFetched] = useState<Run>();
  const [runError, setRunError] = useState('');
  useEffect(() => {
    setRunError('');
    if (!runId || runsRef.current.some(run => run.id === runId)) return;
    let active = true;
    api.request<Run>('/queries/' + encodeURIComponent(runId))
      .then(value => { if (active) setFetched(value); })
      .catch(cause => { if (active) setRunError(errorText(cause)); });
    return () => { active = false; };
  }, [runId]);
  const shown = !runId ? undefined : runs.find(run => run.id === runId) ?? (fetched?.id === runId ? fetched : undefined);
  useEffect(() => {
    const url = new URL(location.href);
    if (shown) url.searchParams.set('run', shown.id);
    else if (!runId) url.searchParams.delete('run');
    else return;
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }, [shown?.id, runId]);

  /* ---------- Evidence selection (shared by citation chips and the evidence panel) ---------- */
  const [tab, setTab] = useState<EvidenceTab>('chunks');
  const [selection, setSelection] = useState<{run: string; chunk: string}>();
  const [reveal, setReveal] = useState(0);
  const selectedChunk = shown ? (selection?.run === shown.id ? selection.chunk : shown.result.chunks[0]?.chunk_id ?? '') : '';
  function selectChunk(chunkId: string, show = false) {
    if (!shown) return;
    setSelection({run: shown.id, chunk: chunkId});
    if (show) {
      setTab('chunks');
      setReveal(value => value + 1);
    }
  }

  /* ---------- Submitted execution and its job ---------- */
  const [question, setQuestion] = useState('');
  const [submitted, setSubmitted] = useState<Submitted>();
  const [showPending, setShowPending] = useState(false);
  const [snapshotRefresh, setSnapshotRefresh] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const submittedRef = useRef(submitted);
  submittedRef.current = submitted;
  const viewRef = useRef({runId, showPending});
  viewRef.current = {runId, showPending};
  const textarea = useRef<HTMLTextAreaElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const historyList = useRef<HTMLUListElement>(null);

  function onSubmitted(value: Submitted) {
    submittedRef.current = value;
    setSubmitted(value);
    setShowPending(true);
    setRunId('');
    setAnnouncement('Query submitted.');
  }
  // JobView keeps the first onUpdate it receives, so it calls through this ref to reach current state.
  const jobUpdate = useRef<(job: Job) => void>(() => undefined);
  jobUpdate.current = (job: Job) => {
    const current = submittedRef.current;
    if (!current || current.jobId !== job.id || current.state === job.state) return;
    const savedId = job.state === 'completed' && job.result_ref?.kind === 'query' ? job.result_ref.id : undefined;
    const next = {...current, state: job.state, runId: savedId ?? current.runId};
    submittedRef.current = next;
    setSubmitted(next);
    if (savedId) {
      const watching = viewRef.current.showPending && !viewRef.current.runId;
      if (watching) {
        setRunId(savedId);
        setShowPending(false);
      }
      setAnnouncement(watching ? 'Query completed. Saved execution opened.' : 'Query completed and saved to history.');
      setSnapshotRefresh(value => value + 1);
      void reloadHistory(runsRef.current.length + 1);
    } else if (job.state === 'failed' || job.state === 'interrupted') {
      setAnnouncement(`Query ${job.state}${job.error?.message ? ': ' + job.error.message : '.'}`);
    } else {
      setAnnouncement(`Query ${job.state}.`);
    }
  };
  const onJobUpdate = useCallback((job: Job) => jobUpdate.current(job), []);

  const mode = runId ? 'run' : submitted && showPending ? 'pending' : 'empty';
  const request = mode === 'pending' ? submitted : submitted?.runId && submitted.runId === runId ? submitted : undefined;

  function selectRun(id: string) {
    setRunId(id);
    setShowPending(false);
  }
  function newQuery() {
    setRunId('');
    setShowPending(false);
    textarea.current?.focus();
    textarea.current?.select();
  }
  function fillExample(example: string) {
    setQuestion(example);
    textarea.current?.focus();
  }

  /* ---------- Delete from history (DELETE /queries/{run_id}; the job stays in Activity) ---------- */
  const [deleting, setDeleting] = useState<Run>();
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const focusTarget = useRef<string | null>(null);
  useEffect(() => {
    if (focusTarget.current === null) return;
    const id = focusTarget.current;
    focusTarget.current = null;
    const row = id ? [...historyList.current?.querySelectorAll<HTMLElement>('[data-run-id]') ?? []].find(element => element.dataset.runId === id) : undefined;
    (row ?? newButton.current)?.focus();
  });
  function cancelDelete() {
    if (!deleting || deleteBusy) return;
    focusTarget.current = deleting.id;
    setDeleting(undefined);
    setDeleteError('');
  }
  async function confirmDelete() {
    const target = deleting;
    if (!target) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await deleteSavedRun(target.id);
    } catch (cause) {
      // Already gone (another tab, or a deleted document's history) counts as deleted.
      if (!(cause instanceof ApiError && cause.status === 404)) {
        setDeleteError(errorText(cause));
        setDeleteBusy(false);
        return;
      }
    }
    const index = visible.findIndex(run => run.id === target.id);
    const next = index < 0 ? undefined : visible[index + 1] ?? visible[index - 1];
    setRuns(current => current.filter(run => run.id !== target.id));
    if (runId === target.id) setRunId(next?.id ?? '');
    if (submittedRef.current?.runId === target.id) {
      submittedRef.current = undefined;
      setSubmitted(undefined);
    }
    focusTarget.current = next?.id ?? '';
    setDeleting(undefined);
    setDeleteBusy(false);
    setAnnouncement(`Deleted “${clip(target.result.question, 80)}” from history.`);
    void reloadHistory(runsRef.current.length - 1);
  }

  return <div className="workbench">
    <div className="split pg-split">
      <History runs={visible} total={runs.length} filter={filter} onFilter={setFilter} loading={historyLoading} error={historyError}
        hasMore={hasMore} selectedId={runId} pending={submitted} pendingSelected={mode === 'pending'}
        onSelect={selectRun} onSelectPending={() => { setRunId(''); setShowPending(true); }} onNew={newQuery}
        onLoadMore={() => void loadMore()} onRetry={() => void reloadHistory(Math.max(PAGE, runs.length))}
        onDelete={run => { setDeleteError(''); setDeleting(run); }} listRef={historyList} newRef={newButton}/>
      <div className="pane pg-center">
        <div className="pg-thread" role="region" aria-label="Query thread" tabIndex={0}>
          <div className="pg-thread-inner">
            {mode === 'empty' ? <Welcome onExample={fillExample}/> :
              <Turn run={shown} request={request} loading={mode === 'run' && !shown && !runError} error={runError}
                activeChunk={selectedChunk} onCite={chunkId => selectChunk(chunkId, true)} onJobUpdate={onJobUpdate} onClear={newQuery}/>}
          </div>
        </div>
        <Composer ready={ready} question={question} onQuestion={setQuestion} onSubmitted={onSubmitted} textareaRef={textarea} refreshKey={snapshotRefresh}
          previous={[...new Set(runs.map(run => run.result?.question?.trim() ?? '').filter(Boolean))]}/>
      </div>
      <EvidencePanel run={shown} tab={tab} onTab={setTab} selected={selectedChunk} onSelect={selectChunk} reveal={reveal}/>
    </div>
    <p className="pg-sr-only" role="status">{announcement}</p>
    <ConfirmDialog open={!!deleting} title="Delete query from history?" confirmLabel="Delete" tone="danger"
      busy={deleteBusy} error={deleteError} onConfirm={() => void confirmDelete()} onCancel={cancelDelete}>
      {deleting && <p>“{clip(deleting.result.question, 160)}” and its saved answer and evidence will be removed from history.
        The job record stays in Activity. This cannot be undone.</p>}
    </ConfirmDialog>
  </div>;
}
