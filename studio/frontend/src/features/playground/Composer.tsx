import {useEffect, useId, useRef, useState, type Ref} from 'react';
import {api, submit} from '../../api';
import {Segmented, SuggestInput, shortId} from '../../ui';
import {MAX_QUESTION, PAGE, errorText} from './lib';
import type {Output, QueryRequest, Snapshot, Submitted, Tool} from './types';

const apple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

function snapshotText(snapshot: Snapshot) {
  const versions = Object.entries(snapshot.versions).map(([document, version]) => document + ':' + version).join(', ') || 'no documents';
  return `${snapshot.label ? snapshot.label + ' · ' : ''}${shortId(snapshot.snapshot_id, 12)} · ${versions}`;
}

type Props = {
  ready: boolean;
  question: string;
  onQuestion: (value: string) => void;
  onSubmitted: (value: Submitted) => void;
  textareaRef: Ref<HTMLTextAreaElement>;
  /** Bumped when a query finished: executions on "current" capture new snapshots. */
  refreshKey: number;
  /** Earlier questions (newest first), offered while typing so a question can be asked again or refined. */
  previous?: string[];
};

/** Docked composer. Submitting never changes an earlier saved answer; each run is a new durable job. */
export function Composer({ready, question, onQuestion, onSubmitted, textareaRef, refreshKey, previous = []}: Props) {
  const inputId = useId(), hintId = useId();
  const [tool, setTool] = useState<Tool>('graph');
  const [output, setOutput] = useState<Output>('answer');
  const [topK, setTopK] = useState('5');
  const [snapshot, setSnapshot] = useState('');
  const [allow, setAllow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [snapshotPages, setSnapshotPages] = useState(1);
  const [moreSnapshots, setMoreSnapshots] = useState(false);
  const [snapshotError, setSnapshotError] = useState('');
  const allowRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    (async () => {
      const items: Snapshot[] = [];
      let more = false;
      for (let page = 0; page < snapshotPages; page++) {
        const value = await api.request<{items: Snapshot[]}>(`/snapshots?limit=${PAGE}&offset=${page * PAGE}`);
        items.push(...value.items);
        more = value.items.length === PAGE;
        if (!more) break;
      }
      if (!active) return;
      setSnapshots(items);
      setMoreSnapshots(more);
      setSnapshotError('');
    })().catch(cause => { if (active) setSnapshotError(errorText(cause)); });
    return () => { active = false; };
  }, [ready, snapshotPages, refreshKey]);

  const length = Array.from(question.trim()).length;
  const k = Number(topK);
  const topKValid = topK.trim() !== '' && Number.isInteger(k) && k >= 1 && k <= 100;
  const needsAllow = output === 'answer' && !allow;
  const canRun = ready && !busy && length > 0 && length <= MAX_QUESTION && topKValid && !needsAllow;

  async function run(event: React.FormEvent) {
    event.preventDefault();
    if (!canRun) {
      if (ready && !busy && length > 0 && needsAllow) allowRef.current?.focus();
      return;
    }
    setBusy(true);
    setError('');
    const body: QueryRequest = {question: question.trim(), tool, output, top_k: k, snapshot_id: snapshot || null};
    try {
      const ref = await submit<{job_id: string}>('/queries', body);
      setAllow(false);
      onSubmitted({...body, jobId: ref.job_id});
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  function key(event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    // Plain Enter is a newline; Ctrl/Cmd+Enter runs (no IME conflict, so no composition check is needed).
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  return <form className="pg-composer" aria-label="Query composer" onSubmit={run}>
    <div className="pg-composer-inner">
      {!ready && <p className="banner"><span>Initialize the workspace in Setup before submitting queries.</span> <a href="#Setup">Open setup</a></p>}
      {error && <p role="alert" className="pg-composer-error">{error}</p>}
      {snapshotError && <p role="alert" className="pg-composer-error">Snapshots unavailable: {snapshotError}</p>}
      <label htmlFor={inputId} className="pg-sr-only">Question</label>
      <SuggestInput multiline id={inputId} inputRef={textareaRef as Ref<HTMLInputElement | HTMLTextAreaElement>} value={question} onValueChange={onQuestion} onKeyDown={key}
        suggestions={previous.map(text => ({value: text}))} listLabel="Earlier questions" minChars={2} limit={6}
        required rows={2} placeholder="Ask a question about your documents…" aria-describedby={hintId}
        aria-keyshortcuts="Control+Enter Meta+Enter" aria-invalid={length > MAX_QUESTION || undefined}/>
      <div className="pg-controls">
        <label className="pg-field">
          <span>Snapshot</span>
          <select aria-label="Query snapshot" value={snapshot} onChange={event => setSnapshot(event.target.value)}>
            <option value="">Current at worker execution</option>
            {snapshot && !snapshots.some(item => item.snapshot_id === snapshot) && <option value={snapshot}>{shortId(snapshot, 12)} · selected snapshot</option>}
            {snapshots.map(item => <option key={item.snapshot_id} value={item.snapshot_id}>{snapshotText(item)}</option>)}
          </select>
        </label>
        {moreSnapshots && <button type="button" className="ghost sm" onClick={() => setSnapshotPages(pages => pages + 1)}>More snapshots</button>}
        <div className="pg-field">
          <span aria-hidden="true">Retrieval</span>
          <Segmented<Tool> label="Retrieval" value={tool} onChange={setTool}
            options={[{value: 'graph', label: 'Graph'}, {value: 'vector', label: 'Vector'}]}/>
        </div>
        <label className="pg-field">
          <span>Output</span>
          <select value={output} onChange={event => { setOutput(event.target.value as Output); setAllow(false); }}>
            <option value="answer">Answer</option>
            <option value="chunks">Chunks only</option>
          </select>
        </label>
        <label className="pg-field">
          <span>Top k</span>
          <input type="number" min={1} max={100} step={1} inputMode="numeric" value={topK} onChange={event => setTopK(event.target.value)} aria-invalid={!topKValid || undefined}/>
        </label>
      </div>
      <div className="pg-actions">
        <p id={hintId} className="pg-hint">
          <span data-over={length > MAX_QUESTION ? '' : undefined}>{length.toLocaleString('en')} / {MAX_QUESTION.toLocaleString('en')}</span>
          {' · '}<kbd>{apple ? '⌘' : 'Ctrl'}</kbd>+<kbd>Enter</kbd> to run
          {!topKValid && <span className="pg-invalid"> · Top k must be a whole number from 1 to 100</span>}
        </p>
        <span className="spacer"/>
        {output === 'answer'
          ? <label className="check pg-allow"><input ref={allowRef} type="checkbox" checked={allow} onChange={event => setAllow(event.target.checked)}/> Allow answer generation (may incur cost)</label>
          : <span className="pg-hint">Retrieval only · no answer generation</span>}
        <button type="submit" className="primary" disabled={!canRun} aria-busy={busy || undefined}>Run query</button>
      </div>
    </div>
  </form>;
}
