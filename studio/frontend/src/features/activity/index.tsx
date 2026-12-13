/* Activity: saved job history (master) and one job's status, recovery inspection and saved result (detail). */
import {useEffect, useState} from 'react';
import {api, type Job} from '../../api';
import {JobView} from '../../JobView';
import {shortId, EmptyState, RelativeTime, Segmented, StatusBadge} from '../../ui';
import {jobLabel} from './labels';
import './activity.css';

type HistoryJob = Job & {created_at: string};
type Filter = 'all' | 'active' | 'failed';
const PAGE = 50;
const matches = (job: Job, filter: Filter) => filter === 'all' || (filter === 'active' ? ['queued', 'running'].includes(job.state) : ['failed', 'interrupted'].includes(job.state));
/** Result kinds whose receipt is stored as results/{job}.json and served by /jobs/{id}/result. */
const RECEIPTS = ['ingestion', 'activation', 'snapshot', 'question_set', 'deactivation', 'deletion'];

export function Activity() {
  const [jobs, setJobs] = useState<HistoryJob[]>(), [offset, setOffset] = useState(0), [filter, setFilter] = useState<Filter>('all'), [listError, setListError] = useState('');
  const [selected, setSelected] = useState(new URLSearchParams(location.search).get('job') ?? ''), [current, setCurrent] = useState<Job>();
  const [value, setValue] = useState<unknown>(), [recovery, setRecovery] = useState<unknown>(), [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      try { const result = await api.request<{items?: HistoryJob[]}>('/jobs?limit=' + PAGE + '&offset=' + offset); if (active) { setJobs(Array.isArray(result?.items) ? result.items : []); setListError(''); } }
      catch (cause) { if (active) setListError(String(cause)); }
    }
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 2000);
    return () => { active = false; clearInterval(timer); };
  }, [offset]);
  function select(id: string) {
    setSelected(id); setCurrent(undefined); setValue(undefined); setRecovery(undefined); setError('');
    const url = new URL(location.href); url.searchParams.set('job', id); history.replaceState(null, '', url);
  }
  async function updated(job: Job) {
    setCurrent(job);
    if (!job.result_ref) return;
    const ref = job.result_ref;
    const path = ref.kind === 'preparation' ? '/preparations/' + ref.id : ref.kind === 'query' ? '/queries/' + ref.id : ref.kind === 'report' ? '/reports/' + ref.id :
      RECEIPTS.includes(ref.kind) ? '/jobs/' + job.id + '/result' : null;
    if (path) { try { setValue(await api.request(path)); } catch (cause) { setError(String(cause)); } }
  }
  async function inspect() { try { setRecovery(await api.request('/jobs/' + selected + '/recovery')); } catch (cause) { setError(String(cause)); } }
  const shown = (jobs ?? []).filter(job => matches(job, filter));
  // Wide layouts show the detail pane beside the list: open the newest job instead of an empty pane.
  // Narrow layouts stack the panes, so nothing is selected until the user picks a job.
  useEffect(() => {
    if (selected || !shown.length || typeof matchMedia !== 'function' || !matchMedia('(min-width: 64rem)').matches) return;
    select(shown[0].id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, shown[0]?.id]);
  const listed = jobs?.find(job => job.id === selected);
  const kind = current?.kind ?? listed?.kind;
  const interrupted = (current?.state ?? listed?.state) === 'interrupted';

  return <div className="workbench act-workbench">
    <div className="split act-split">
      <section className="pane act-master" aria-labelledby="act-jobs-title">
        <div className="pane-header">
          <h2 id="act-jobs-title">Jobs</h2>
          <span className="spacer"/>
          <Segmented label="Filter jobs" value={filter} onChange={setFilter} options={[{value: 'all', label: 'All'}, {value: 'active', label: 'Active'}, {value: 'failed', label: 'Failed'}]}/>
        </div>
        <p className="act-intro">Saved execution history. Opening a job or refreshing this page never resubmits it.</p>
        {listError && <p role="alert" className="act-intro">{listError}</p>}
        {jobs && !shown.length ? <EmptyState title={jobs.length ? 'No jobs match this filter' : 'No jobs yet'}>{jobs.length ? 'Choose All to see every job on this page.' : 'Uploads, imports, queries and other operations appear here.'}</EmptyState> :
          <div className="table-scroll flush act-table">
            <table aria-label="Saved execution history">
              <thead><tr><th scope="col">Job</th><th scope="col">Operation</th><th scope="col">State</th><th scope="col">Created</th></tr></thead>
              <tbody>{shown.map(job => <tr key={job.id} aria-selected={job.id === selected} onClick={() => select(job.id)}>
                <th scope="row"><button type="button" className="row-button act-id" title={job.id} aria-label={job.id} onClick={event => { event.stopPropagation(); select(job.id); }}>{shortId(job.id, 8)}</button></th>
                <td className="act-op">{jobLabel(job.kind)}</td>
                <td><StatusBadge state={job.state}/></td>
                <td className="act-time"><RelativeTime value={job.created_at}/></td>
              </tr>)}</tbody>
            </table>
          </div>}
        <div className="act-pager">
          <button type="button" className="sm" aria-label="Previous jobs" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</button>
          <span className="muted small">{jobs?.length ? `${offset + 1}–${offset + jobs.length}` : ''}</span>
          <button type="button" className="sm" aria-label="Next jobs" disabled={(jobs?.length ?? 0) < PAGE} onClick={() => setOffset(offset + PAGE)}>Next</button>
        </div>
      </section>
      <section className="pane act-detail" aria-label="Job details">
        {!selected ? <EmptyState title="Select a job">Its status, error and saved result appear here.</EmptyState> : <>
          <header className="act-head">
            <h2>{kind ? jobLabel(kind) : 'Job'}</h2>
            <code>{selected}</code>
          </header>
          <div className="act-body">
            <JobView key={selected} jobId={selected} activityLink={false} onUpdate={job => void updated(job)}/>
            {interrupted && <div className="banner"><span><strong>Interrupted work was not replayed.</strong> Inspect the domain before submitting a new operation.</span>
              <button type="button" className="sm" onClick={() => void inspect()}>Inspect recovery</button></div>}
            {error && <p role="alert">{error}</p>}
            {recovery !== undefined && <section className="act-result"><h3>Recovery inspection</h3><pre>{JSON.stringify(recovery, null, 2)}</pre></section>}
            {value !== undefined && <section className="act-result"><h3>Saved result</h3><pre>{JSON.stringify(value, null, 2)}</pre></section>}
          </div>
        </>}
      </section>
    </div>
  </div>;
}
