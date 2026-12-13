/* Overview dashboard (Sprint 4, D5): KPIs, a one-line health strip, recent documents/queries/jobs and a next step.
   Each source loads independently, so one failing endpoint never hides the others. */
import {useEffect, useState, type ReactNode} from 'react';
import {api} from '../../api';
import type {Status} from '../../App';
import {Kpis, RelativeTime, StatusBadge, formatNumber} from '../../ui';
import {jobLabel} from '../activity/labels';
import './overview.css';

type DocumentSummary = {document_id: string, current_version: string | null, title?: string | null, version_count?: number | null, updated_at?: string | null};
type QueryRun = {id: string, snapshot_id?: string, created_at?: string, result?: {question?: string, status?: string, output?: string}};
type JobItem = {id: string, kind: string, state: string, stage?: string, created_at?: string};
type Count = {name: string, count: number};
type Graph = {entity_types?: Count[], relations?: Count[]};
type Source<T> = {data?: T, error?: string};

const DOCUMENT_CAP = 100, QUERY_CAP = 50;
const checkLabels: Record<string, string> = {database: 'Database', plugins: 'Plugins', indexes: 'Indexes', embedding: 'Embedding', provider: 'Provider'};
const dotState = (state: string) => ['ok', 'ready', 'passed', 'completed'].includes(state) ? 'ok' : ['failed', 'error', 'unavailable', 'offline'].includes(state) ? 'error' : ['checking', 'running', 'queued', 'initializing'].includes(state) ? 'checking' : state;
const items = <T,>(value: unknown): T[] => (value && typeof value === 'object' && Array.isArray((value as {items?: unknown}).items) ? (value as {items: T[]}).items : []);
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const sum = (list?: Count[]) => (Array.isArray(list) ? list : []).reduce((total, item) => total + (Number(item.count) || 0), 0);
const capped = (count: number, cap: number) => count >= cap ? `${cap}+` : formatNumber(count);

function useSource<T>(load: (() => Promise<T>) | null, key: string): Source<T> {
  const [state, setState] = useState<Source<T>>({});
  useEffect(() => {
    if (!load) { setState({}); return; }
    let active = true;
    load().then(data => { if (active) setState({data}); }).catch(error => { if (active) setState({error: message(error)}); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

export function Overview({status}: {status?: Status}) {
  const ready = status?.setup_state === 'ready';
  const documents = useSource(ready ? async () => items<DocumentSummary>(await api.request(`/documents?limit=${DOCUMENT_CAP}&offset=0`)) : null, 'documents:' + ready);
  const queries = useSource(async () => items<QueryRun>(await api.request(`/queries?limit=${QUERY_CAP}&offset=0`)), 'queries');
  const jobs = useSource(async () => items<JobItem>(await api.request('/jobs?limit=5&offset=0')), 'jobs');
  const graph = useSource<Graph>(ready ? async () => {
    try { return await api.request<Graph>('/graph/overview?limit=5'); }
    catch { return await api.request<Graph>('/graph/statistics'); }
  } : null, 'graph:' + ready);

  const docs = documents.data;
  const active = docs?.filter(doc => doc.current_version).length;
  const recentDocs = [...(docs ?? [])].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '')).slice(0, 5);
  const runningJobs = jobs.data?.filter(job => job.state === 'queued' || job.state === 'running').length;
  const failedJobs = jobs.data?.filter(job => job.state === 'failed' || job.state === 'interrupted').length ?? 0;
  const pending = (source: Source<unknown>, gated = false) => source.error ? 'Unavailable' : gated && !ready ? 'After setup' : undefined;
  const topType = Array.isArray(graph.data?.entity_types) && graph.data!.entity_types!.length ? [...graph.data!.entity_types!].sort((a, b) => b.count - a.count)[0] : undefined;

  const kpis: {label: string, value: ReactNode, hint?: ReactNode}[] = [
    {label: 'Documents', value: docs ? capped(docs.length, DOCUMENT_CAP) : '—', hint: pending(documents, true)},
    {label: 'Active versions', value: active != null ? formatNumber(active) : '—', hint: pending(documents, true) ?? (docs ? `of ${capped(docs.length, DOCUMENT_CAP)} documents` : undefined)},
    {label: 'Entities', value: graph.data ? formatNumber(sum(graph.data.entity_types)) : '—', hint: pending(graph, true) ?? (topType ? `Most: ${topType.name}` : graph.data ? 'In the current corpus' : undefined)},
    {label: 'Relationships', value: graph.data ? formatNumber(sum(graph.data.relations)) : '—', hint: pending(graph, true) ?? (graph.data ? 'In the current corpus' : undefined)},
    {label: 'Saved queries', value: queries.data ? capped(queries.data.length, QUERY_CAP) : '—', hint: pending(queries)},
    {label: 'Active jobs', value: runningJobs != null ? capped(runningJobs, 5) : '—', hint: pending(jobs) ?? (jobs.data ? failedJobs ? `${failedJobs} failed recently` : 'Queue idle' : undefined)},
  ];

  const worker = !status ? 'connecting' : status.worker_alive ? 'running' : 'offline';
  const failures = [documents.error && 'documents', queries.error && 'saved queries', jobs.error && 'jobs', graph.error && 'graph totals'].filter(Boolean);

  let next: {title: string, body: string, href: string, action: string} | undefined;
  if (status && !ready) next = {title: 'Start with setup', body: 'Choose a language model and an embedding model, test the provider, then initialize the workspace.', href: '#Setup', action: 'Open setup'};
  else if (ready && docs && docs.length === 0) next = {title: 'Import your first document', body: 'Upload a TXT, Markdown or text PDF file, review its exact chunks, then import it. Nothing is sent to a model before you import.', href: '#Documents', action: 'Go to Documents'};
  else if (ready && docs && docs.length > 0 && active === 0) next = {title: 'Activate a version', body: 'Your documents are imported but none is current, so queries on the current corpus have nothing to search.', href: '#Documents', action: 'Choose versions'};

  return <div className="page ov-page">
    <section className="section ov-summary" aria-labelledby="ov-summary-title">
      <h2 id="ov-summary-title" className="ov-sr">Summary</h2>
      {next && <div className="banner info ov-next">
        <div className="ov-next-text"><span className="eyebrow">Next step</span><strong>{next.title}</strong><span>{next.body}</span></div>
        <a className="action primary sm" href={next.href}>{next.action}</a>
      </div>}
      <Kpis label="Workspace totals" items={kpis}/>
      <ul className="ov-health" aria-label="Workspace health">
        <li><span className="ov-health-label">Worker</span><span className="status-dot" data-state={worker === 'running' ? 'ready' : worker === 'connecting' ? 'checking' : 'offline'}>{worker}</span></li>
        <li><span className="ov-health-label">Setup</span><span className="status-dot" data-state={dotState(status?.setup_state ?? 'checking')}>{status?.setup_state ?? 'connecting'}</span></li>
        {(status?.checks ?? []).map(check => <li key={check.name} title={check.message ?? undefined}>
          <span className="ov-health-label">{checkLabels[check.name] ?? check.name}</span>
          <span className="status-dot" data-state={dotState(check.state)}>{check.state === 'unknown' ? 'not checked' : check.state}</span>
        </li>)}
        <li className="ov-health-more"><a href="#Setup">Setup details</a></li>
      </ul>
      {failures.length > 0 && <p role="alert" className="small ov-failures">Some figures are unavailable ({failures.join(', ')}). The rest of the overview is current.</p>}
    </section>

    <div className="section grid-2 ov-recent">
      <section aria-labelledby="ov-docs">
        <div className="section-header"><h2 id="ov-docs">Recent documents</h2><span className="spacer"/><a className="small" href="#Documents">All documents</a></div>
        {!ready ? <p className="muted">Documents appear after setup.</p> :
          documents.error ? <p className="error">Documents are unavailable: {documents.error}</p> :
          !docs ? <p className="muted">Loading…</p> :
          !recentDocs.length ? <p className="muted">No documents yet.</p> :
          <div className="table-scroll"><table aria-label="Recent documents">
            <thead><tr><th scope="col">Document</th><th scope="col">Current</th><th scope="col">Updated</th></tr></thead>
            <tbody>{recentDocs.map(doc => <tr key={doc.document_id}>
              <th scope="row" className="ov-name"><a href={'#Documents?document=' + encodeURIComponent(doc.document_id)}>{doc.title?.trim() || doc.document_id}</a>
                {doc.title?.trim() && <span className="cell-sub">{doc.document_id}</span>}</th>
              <td>{doc.current_version ? <StatusBadge state="current">{doc.current_version}</StatusBadge> : <span className="badge">Inactive</span>}</td>
              <td><RelativeTime value={doc.updated_at}/></td>
            </tr>)}</tbody>
          </table></div>}
      </section>
      <section aria-labelledby="ov-queries">
        <div className="section-header"><h2 id="ov-queries">Recent queries</h2><span className="spacer"/><a className="small" href="#Playground">Playground</a></div>
        {queries.error ? <p className="error">Saved queries are unavailable: {queries.error}</p> :
          !queries.data ? <p className="muted">Loading…</p> :
          !queries.data.length ? <p className="muted">No saved queries yet. Ask a question in the Playground.</p> :
          <div className="table-scroll"><table aria-label="Recent queries">
            <thead><tr><th scope="col">Question</th><th scope="col">Result</th><th scope="col">Asked</th></tr></thead>
            <tbody>{queries.data.slice(0, 5).map(run => <tr key={run.id}>
              <th scope="row" className="ov-name"><a className="ov-question" href={'?run=' + encodeURIComponent(run.id) + '#Playground'} title={run.result?.question}>{run.result?.question || run.id}</a></th>
              <td>{run.result?.status ? <StatusBadge state={run.result.status === 'no_evidence' ? 'warning' : run.result.status}>{run.result.status.replaceAll('_', ' ')}</StatusBadge> : <span className="muted">—</span>}</td>
              <td><RelativeTime value={run.created_at}/></td>
            </tr>)}</tbody>
          </table></div>}
      </section>
    </div>

    <section className="section" aria-labelledby="ov-jobs">
      <div className="section-header"><h2 id="ov-jobs">Recent jobs</h2><span className="spacer"/><a className="small" href="#Activity">All jobs</a></div>
      {jobs.error ? <p className="error">Jobs are unavailable: {jobs.error}</p> :
        !jobs.data ? <p className="muted">Loading…</p> :
        !jobs.data.length ? <p className="muted">No jobs yet.</p> :
        <div className="table-scroll"><table aria-label="Recent jobs">
          <thead><tr><th scope="col">Operation</th><th scope="col">State</th><th scope="col">Stage</th><th scope="col">Job</th><th scope="col">Created</th></tr></thead>
          <tbody>{jobs.data.map(job => <tr key={job.id}>
            <th scope="row"><a href={'?job=' + encodeURIComponent(job.id) + '#Activity'}>{jobLabel(job.kind)}</a></th>
            <td><StatusBadge state={job.state}/></td>
            <td className="muted">{job.stage && job.stage !== job.state ? job.stage : '—'}</td>
            <td><code className="ov-id" title={job.id}>{job.id.slice(0, 10)}</code></td>
            <td><RelativeTime value={job.created_at}/></td>
          </tr>)}</tbody>
        </table></div>}
    </section>
  </div>;
}
