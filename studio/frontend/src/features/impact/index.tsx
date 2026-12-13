/* Impact: saved reports (master rail) and the question-set editor, run form and report view (detail).
   Behaviour and request contracts are unchanged from Sprint 2; this is a layout restyle (Sprint 4, D1). */
import {useEffect, useRef, useState} from 'react';
import {api, submit, type Job} from '../../api';
import {JobView} from '../../JobView';
import {EmptyState, Kpis, StatusBadge, SuggestInput} from '../../ui';
import type {Run} from '../playground/types';
import './impact.css';

type Question = {id: string, text: string};
type QuestionSet = {id: string, name: string, revision: number, questions: Question[], options: {tool: string, agent: string, top_k: number, retrieval?: unknown}};
type Item = {question: Question, execution_status: string, evidence_changed?: boolean | null, ranking_changed?: boolean | null, answer_text_changed?: boolean | null, availability_transition?: string | null, semantic_change: string, semantic_reason?: string | null, before_error?: string | null, after_error?: string | null, comparison_error?: string | null, before?: Run['result'] | null, after?: Run['result'] | null};
export type Report = {id: string, state: string, question_set_id: string, question_set_revision: number, before_snapshot: string, after_snapshot: string, counters: Record<string, number>, questions: Question[], items: Item[]};
type Snapshot = {snapshot_id: string, versions: Record<string, string>, label?: string | null};
type ReportSummary = {id: string, state: string, question_set_id: string, question_set_revision: number};

/** Readable ID from a name: lower case, words joined by "-" (letters in any script are kept). */
export const slugify = (text: string) => text.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 64);
/** Next "qN" not used by the questions yet. */
export const nextQuestionId = (questions: Question[]) => {
  const used = new Set(questions.map(q => q.id));
  for (let n = questions.length + 1; ; n++) if (!used.has('q' + n)) return 'q' + n;
};

function flag(value: boolean | null | undefined) { return value === true ? 'Changed' : value === false ? 'Same' : '—'; }
const snapshotOption = (snapshot: Snapshot) => (snapshot.label ? snapshot.label + ' · ' : '') + snapshot.snapshot_id + ' · ' + Object.entries(snapshot.versions ?? {}).map(([document, version]) => document + ':' + version).join(', ');

function Side({label, result, error}: {label: string, result?: Run['result'] | null, error?: string | null}) {
  return <div className="imp-side">
    <h4>{label}</h4>
    {error && <p role="alert">{error}</p>}
    {result ? <>
      <p className="muted small">{result.status}</p>
      <p className="answer">{result.answer ?? 'Chunks-only result'}</p>
      {result.chunks.map(chunk => <details key={chunk.chunk_id}><summary>Evidence {chunk.rank} · {chunk.chunk_id}</summary><pre>{chunk.text}</pre><pre>{JSON.stringify(chunk.sources, null, 2)}</pre></details>)}
    </> : <p className="muted">No result stored for this side.</p>}
  </div>;
}

export function ReportView({report}: {report: Report}) {
  return <section className="imp-report" aria-labelledby="imp-report-title">
    <div className="section-header"><h2 id="imp-report-title">Impact report</h2><StatusBadge state={report.state}>{report.state}</StatusBadge></div>
    <dl className="imp-meta">
      <div><dt>Report</dt><dd><code>{report.id}</code></dd></div>
      <div><dt>Question set</dt><dd>{report.question_set_id} · revision {report.question_set_revision}</dd></div>
      <div><dt>Before</dt><dd><code>{report.before_snapshot}</code></dd></div>
      <div><dt>After</dt><dd><code>{report.after_snapshot}</code></dd></div>
    </dl>
    <p className="imp-progress">Committed results: {report.items.length} / {report.questions.length}</p>
    {report.state === 'running' && <p className="muted small">SDK report remains running. If its Studio job was interrupted or failed, this report is not automatically resumed or finalized.</p>}
    {Object.keys(report.counters).length > 0 && <Kpis label="Report counters" items={Object.entries(report.counters).map(([name, count]) => ({label: name.replaceAll('_', ' '), value: count}))}/>}
    <div className="table-scroll" role="region" aria-label="Impact comparison" tabIndex={0}>
      <table className="compare" aria-label="Question impact summary">
        <thead><tr><th scope="col">QUESTION</th><th scope="col">EVIDENCE</th><th scope="col">RANKING</th><th scope="col">ANSWER TEXT</th><th scope="col">AVAILABILITY</th><th scope="col">SEMANTIC</th><th scope="col">EXECUTION</th></tr></thead>
        <tbody>{report.items.map(item => <tr key={item.question.id}>
          <th scope="row">{item.question.id}</th><td>{flag(item.evidence_changed)}</td><td>{flag(item.ranking_changed)}</td><td>{flag(item.answer_text_changed)}</td>
          <td>{item.availability_transition ?? '—'}</td><td>{item.semantic_change}</td><td>{item.execution_status}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {report.items.map(item => <section key={item.question.id} className="imp-item">
      <h3>{item.question.id} · {item.question.text}</h3>
      {item.semantic_reason && <p className="small">Semantic assessment: {item.semantic_change} · {item.semantic_reason}</p>}
      {item.comparison_error && <p role="alert">{item.comparison_error}</p>}
      <div className="imp-sides"><Side label="Before" result={item.before} error={item.before_error}/><Side label="After" result={item.after} error={item.after_error}/></div>
    </section>)}
  </section>;
}

export function Impact({ready = false}: {ready?: boolean}) {
  const [setOffset, setSetOffset] = useState(0), [reportOffset, setReportOffset] = useState(0), [snapshotOffset, setSnapshotOffset] = useState(0);
  const [sets, setSets] = useState<QuestionSet[]>([]), [snapshots, setSnapshots] = useState<Snapshot[]>([]), [reports, setReports] = useState<ReportSummary[]>();
  const [loaded, setLoaded] = useState<QuestionSet>(), [id, setId] = useState(''), [name, setName] = useState(''), [questions, setQuestions] = useState<Question[]>([{id: 'q1', text: ''}]);
  const [tool, setTool] = useState('graph'), [topK, setTopK] = useState(5), [revision, setRevision] = useState(1), [before, setBefore] = useState(''), [after, setAfter] = useState(''), [allow, setAllow] = useState(false);
  const [job, setJob] = useState(''), [jobState, setJobState] = useState(''), [reportId, setReportId] = useState(new URLSearchParams(location.search).get('report') ?? ''), [report, setReport] = useState<Report>();
  const [refresh, setRefresh] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const reportRef = useRef<HTMLDivElement>(null);
  /** The ID this form derived from the name; it follows the name until the user edits the ID. */
  const [autoId, setAutoId] = useState('');
  const [asked, setAsked] = useState<string[]>([]);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    // Questions already asked in the Playground, offered when writing a question set.
    api.request<{items?: Run[]}>('/queries?limit=100&offset=0')
      .then(value => { if (active) setAsked([...new Set((Array.isArray(value?.items) ? value.items : []).map(run => run.result?.question?.trim() ?? '').filter(Boolean))]); })
      .catch(() => { /* suggestions are optional */ });
    return () => { active = false; };
  }, [ready]);
  function changeName(value: string) {
    setName(value);
    if (loaded || (id && id !== autoId)) return;
    const next = slugify(value);
    setId(next); setAutoId(next);
  }
  useEffect(() => { const draft = sessionStorage.getItem('graphen:question-draft'); if (draft) { setQuestions([{id: 'q1', text: draft}]); sessionStorage.removeItem('graphen:question-draft'); } }, []);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    void Promise.all([
      api.request<{items: QuestionSet[]}>('/question-sets?limit=50&offset=' + setOffset),
      api.request<{items: Snapshot[]}>('/snapshots?limit=100&offset=' + snapshotOffset),
      api.request<{items: ReportSummary[]}>('/reports?limit=50&offset=' + reportOffset),
    ]).then(([s, p, r]) => { if (active) { setSets(s.items ?? []); setSnapshots(p.items ?? []); setReports(r.items ?? []); } }).catch(e => { if (active) setError(String(e)); });
    return () => { active = false; };
  }, [ready, refresh, setOffset, reportOffset, snapshotOffset]);
  useEffect(() => {
    if (!reportId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setReport(undefined);
    async function read() {
      try {
        const r = await api.request<Report>('/reports/' + reportId);
        if (!active) return;
        setReport(r);
        const url = new URL(location.href); url.searchParams.set('report', r.id); history.replaceState(null, '', url);
        if (r.state === 'running' && (!jobState || ['queued', 'running'].includes(jobState))) timer = setTimeout(() => { if (document.visibilityState === 'visible') void read(); else timer = setTimeout(() => void read(), 2000); }, 2000);
      } catch (e) { if (active) setError(String(e)); }
    }
    void read();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [reportId, jobState]);
  function populate(value: QuestionSet) { setLoaded(value); setId(value.id); setName(value.name); setQuestions(value.questions.map(q => ({...q}))); setTool(value.options.tool); setTopK(value.options.top_k); setRevision(value.revision); setAllow(false); }
  async function load(setId: string, rev?: number) { try { populate(await api.request<QuestionSet>('/question-set?' + new URLSearchParams({id: setId, ...(rev ? {revision: String(rev)} : {})}))); } catch (e) { setError(String(e)); } }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const body = {id, name, questions, options: {tool, agent: 'none', top_k: topK}, ...(loaded ? {expected_revision: loaded.revision} : {})};
      const result = await submit<{job_id: string}>('/question-sets', body, loaded ? 'question-set-replace' : 'question-set-create', loaded ? 'PUT' : 'POST');
      setJob(result.job_id); setJobState('queued');
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  async function run() {
    if (!loaded) return;
    setBusy(true); setError('');
    try {
      const result = await submit<{job_id: string}>('/reports', {question_set_id: loaded.id, question_set_revision: loaded.revision, before_snapshot: before, after_snapshot: after});
      setReportId(''); setReport(undefined); setJob(result.job_id); setJobState('queued'); setAllow(false);
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  function updated(value: Job) {
    setJobState(value.state);
    if (value.report_id) setReportId(value.report_id);
    if (value.state === 'completed' && value.result_ref?.kind === 'question_set') void api.request<QuestionSet>('/jobs/' + value.id + '/result').then(v => { populate(v); setRefresh(r => r + 1); }).catch(e => setError(String(e)));
    if (['completed', 'failed'].includes(value.state)) setRefresh(r => r + 1);
  }
  function openReport(next: string) { setJob(''); setJobState(''); setReportId(next); requestAnimationFrame(() => reportRef.current?.scrollIntoView?.({block: 'start'})); }
  function startNew() { setLoaded(undefined); setId(''); setAutoId(''); setName(''); setQuestions([{id: 'q1', text: ''}]); setTool('graph'); setTopK(5); setAllow(false); }
  const external = !!loaded && loaded.options.agent !== 'none';
  const dirty = !!loaded && JSON.stringify({name, questions, tool, topK}) !== JSON.stringify({name: loaded.name, questions: loaded.questions, tool: loaded.options.tool, topK: loaded.options.top_k});
  const snapshotSelect = (label: string, value: string, change: (value: string) => void, placeholder: string) => <label>{label}
    <select value={value} onChange={e => { change(e.target.value); setAllow(false); }}>
      <option value="">{placeholder}</option>
      {value && !snapshots.some(s => s.snapshot_id === value) && <option value={value}>{value} · selected snapshot</option>}
      {snapshots.map(s => <option key={s.snapshot_id} value={s.snapshot_id}>{snapshotOption(s)}</option>)}
    </select></label>;

  return <div className="workbench imp-workbench">
    <div className="split imp-split">
      <section className="pane rail imp-rail" aria-labelledby="imp-reports-title">
        <div className="pane-header">
          <h2 id="imp-reports-title">Saved reports</h2><span className="spacer"/>
          <button type="button" className="sm ghost" onClick={() => setRefresh(r => r + 1)}>Refresh reports</button>
        </div>
        {!reports || !reports.length ? <EmptyState title={ready ? 'No reports yet' : 'No reports'}>{ready ? 'Run a question set against two snapshots to create one.' : 'Initialize the workspace first.'}</EmptyState> :
          <ul className="list imp-report-list">{reports.map(r => <li key={r.id}>
            <button type="button" className="list-item" aria-current={r.id === reportId ? 'true' : undefined} onClick={() => openReport(r.id)}>
              <span className="title">{r.question_set_id} · revision {r.question_set_revision}</span>
              <span className="meta imp-report-meta"><StatusBadge state={r.state}>{r.state}</StatusBadge><code>{r.id.slice(0, 12)}</code></span>
            </button>
          </li>)}</ul>}
        <div className="imp-pager">
          <button type="button" className="sm" disabled={reportOffset === 0} onClick={() => setReportOffset(Math.max(0, reportOffset - 50))}>Previous reports</button>
          <button type="button" className="sm" disabled={(reports?.length ?? 0) < 50} onClick={() => setReportOffset(reportOffset + 50)}>Next reports</button>
        </div>
      </section>

      <div className="pane imp-main">
        <div className="imp-body">
          <p className="lead">Register the questions you choose, then compare an explicit revision against two saved snapshots. Reports keep earlier answers unchanged.</p>
          {!ready && <p role="alert">Initialize the workspace in Setup first.</p>}
          {error && <p role="alert">{error}</p>}

          <section className="section" aria-labelledby="imp-set-title">
            <div className="section-header">
              <h2 id="imp-set-title">{loaded ? `Question set ${loaded.id}` : 'Question set'}</h2><span className="spacer"/>
              <button type="button" className="sm" onClick={startNew}>New question set</button>
            </div>
            <div className="imp-toolbar">
              <label>Load question set<select value={loaded?.id ?? ''} onChange={e => { if (e.target.value) void load(e.target.value); }}>
                <option value="">Choose a set</option>{sets.map(s => <option key={s.id} value={s.id}>{s.name} · revision {s.revision}</option>)}
              </select></label>
              <button type="button" className="sm" disabled={setOffset === 0} onClick={() => setSetOffset(Math.max(0, setOffset - 50))}>Previous sets</button>
              <button type="button" className="sm" disabled={sets.length < 50} onClick={() => setSetOffset(setOffset + 50)}>Next sets</button>
            </div>
            {external && <p role="alert">External Agent options are read-only in Studio. Use the SDK or create a new compatible question set.</p>}
            <form className="imp-form" onSubmit={save}>
              <div className="row imp-ident-row">
                <label>Question set name<input value={name} disabled={external} onChange={e => changeName(e.target.value)} required/></label>
                <SuggestInput label="Question set ID" listLabel="ID from the name" value={id} disabled={!!loaded} onValueChange={setId} required spellCheck={false}
                  suggestions={!loaded && slugify(name) ? [{value: slugify(name), detail: 'from the name'}] : []} match="none"
                  validity={!loaded && sets.some(s => s.id === id.trim()) ? `Question set ${id.trim()} already exists. Load it to save a new revision, or choose another ID.` : ''}
                  hint={!loaded && sets.some(s => s.id === id.trim()) ? <span className="field-error">Question set {id.trim()} already exists. Load it to save a new revision, or choose another ID.</span>
                    : !loaded && id && id === autoId ? 'Filled in from the name.' : undefined}/>
              </div>
              <ol className="imp-questions" aria-label="Questions">{questions.map((q, index) => <li key={index}>
                <label>Question {index + 1} ID<input value={q.id} disabled={external} onChange={e => setQuestions(questions.map((v, i) => i === index ? {...v, id: e.target.value} : v))} required/></label>
                <SuggestInput multiline rows={2} label={`Question ${index + 1} text`} listLabel="Questions asked in the Playground" value={q.text} disabled={external} required
                  onValueChange={text => setQuestions(current => current.map((v, i) => i === index ? {...v, text} : v))}
                  suggestions={asked.filter(text => !questions.some(other => other.text.trim() === text)).map(value => ({value}))} limit={6}/>
                <button type="button" className="sm ghost" disabled={external || questions.length === 1} onClick={() => setQuestions(questions.filter((_, i) => i !== index))}>Remove question {index + 1}</button>
              </li>)}</ol>
              <div className="cluster">
                <button type="button" className="sm" disabled={external || questions.length >= 100} onClick={() => setQuestions([...questions, {id: nextQuestionId(questions), text: ''}])}>Add question</button>
              </div>
              <div className="row">
                <label>Set retrieval<select value={tool} disabled={external} onChange={e => setTool(e.target.value)}><option value="graph">Graph</option><option value="vector">Vector</option></select></label>
                <label>Set top k<input type="number" min={1} max={100} value={topK} disabled={external} onChange={e => setTopK(Number(e.target.value))}/></label>
              </div>
              {loaded && <p className="muted small">Editing loaded revision {loaded.revision}. Save uses this exact expected revision; other frozen retrieval fields are retained.</p>}
              <div className="cluster"><button disabled={!ready || busy || external} type="submit">{loaded ? 'Save new revision' : 'Create question set'}</button></div>
            </form>
            {loaded && <details className="imp-frozen"><summary>Frozen query options</summary><pre>{JSON.stringify(loaded.options, null, 2)}</pre></details>}
          </section>

          <section className="section" aria-labelledby="imp-run-title">
            <div className="section-header"><h2 id="imp-run-title">Run impact report</h2></div>
            {loaded ? <p>Pinned set: {loaded.id} · loaded revision {loaded.revision} · {loaded.questions.length} questions</p> : <p className="muted">Load or create a question set first.</p>}
            <div className="stack">
              {loaded && <div className="row">
                <label>Revision number<select value={revision} onChange={e => setRevision(Number(e.target.value))}>
                  {Array.from({length: Math.max(loaded.revision, sets.find(s => s.id === loaded.id)?.revision ?? 0)}, (_, i) => i + 1).reverse()
                    .map(n => <option key={n} value={n}>{n === loaded.revision ? `${n} · loaded` : n}</option>)}
                </select></label>
                <button type="button" onClick={() => void load(loaded.id, revision)}>Load pinned revision</button>
              </div>}
              <div className="row">
                {snapshotSelect('Before snapshot', before, setBefore, 'Choose before')}
                {snapshotSelect('After snapshot', after, setAfter, 'Choose after')}
              </div>
              <div className="cluster">
                <button type="button" className="sm" disabled={snapshotOffset === 0} onClick={() => setSnapshotOffset(Math.max(0, snapshotOffset - 100))}>Previous snapshots</button>
                <button type="button" className="sm" disabled={snapshots.length < 100} onClick={() => setSnapshotOffset(snapshotOffset + 100)}>Next snapshots</button>
              </div>
              <label><input type="checkbox" checked={allow} onChange={e => setAllow(e.target.checked)}/>Allow report queries and comparisons (may incur cost)</label>
              {dirty && <p role="alert">Save a new revision before comparing edited questions. The loaded revision remains unchanged.</p>}
              <p className="muted small">Every run is a new execution. Interrupted or failed reports are never resumed automatically.</p>
              <div className="cluster">
                <button type="button" className="primary" disabled={!ready || busy || external || dirty || !loaded || loaded.revision !== revision || loaded.questions.length > 100 || !before || !after || !allow} onClick={() => void run()}>Run impact report</button>
              </div>
            </div>
          </section>

          {job && <JobView key={job} jobId={job} onUpdate={updated}/>}
          <div ref={reportRef}>{report && <div className="section"><ReportView report={report}/></div>}</div>
        </div>
      </div>
    </div>
  </div>;
}
