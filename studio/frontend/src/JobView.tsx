import {useEffect, useRef, useState} from 'react';
import {api, type Job} from './api';

/** Plain-language follow-up for error codes a user can act on. The server message is always shown as well. */
const hints: Record<string, string> = {
  VERSION_CONFLICT: 'The current version changed after this page loaded. Refresh, check the current version and confirm again.',
  VERSION_IS_CURRENT: 'The current version cannot be deleted. Activate another version or deactivate the document first.',
  WORKSPACE_BUSY: 'Another operation is updating the workspace. Wait for it to finish, then try again.',
  PREPARATION_IN_USE: 'An imported version or a queued job still uses this preview. Delete that version or wait for the job first.',
  NOT_FOUND: 'It no longer exists. Refresh to see the latest state.',
  IDEMPOTENCY_CONFLICT: 'A different request already used this submission. Resolve it under Unconfirmed requests first.',
};
export const errorHint = (code?: string | null) => (code && hints[code]) || '';

/** Readable message for a thrown request error: the server message followed by the matching hint. */
export function describeError(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as {code: unknown}).code) : '';
  const message = error instanceof Error ? error.message : String(error);
  const hint = errorHint(code);
  return hint && !message.includes(hint) ? `${message} ${hint}` : message;
}

const active = (state?: string) => state === 'queued' || state === 'running';

export function JobView({jobId, onUpdate, activityLink = true}: {jobId: string, onUpdate?: (job: Job) => void, activityLink?: boolean}) {
  const [job, setJob] = useState<Job>();
  const [error, setError] = useState('');
  const update = useRef(onUpdate);
  update.current = onUpdate;
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      try {
        const value = await api.request<Job>('/jobs/' + encodeURIComponent(jobId));
        if (cancelled) return;
        setJob(value); setError(''); update.current?.(value);
        if (active(value.state)) timer = setTimeout(() => {
          if (document.visibilityState === 'visible') void refresh(); else timer = setTimeout(() => void refresh(), 2000);
        }, 2000);
      } catch (cause) {
        if (!cancelled) { setError(String(cause)); timer = setTimeout(() => void refresh(), 2000); }
      }
    }
    const focus = () => { if (timer) clearTimeout(timer); void refresh(); };
    void refresh();
    window.addEventListener('focus', focus);
    window.addEventListener('online', focus);
    return () => { cancelled = true; if (timer) clearTimeout(timer); window.removeEventListener('focus', focus); window.removeEventListener('online', focus); };
  }, [jobId]);
  const code = (job?.error as {code?: string} | undefined)?.code;
  return <section className="job" aria-label="Job status">
    {job ? <>
      <span className="badge" data-state={job.state} aria-live="polite"><strong>{job.state}</strong></span>
      {job.stage && job.stage !== job.state && <span>{job.stage}</span>}
    </> : <span className="muted">Loading saved job…</span>}
    <code title="Job ID">{jobId}</code>
    {activityLink && <a className="small" href={'?job=' + encodeURIComponent(jobId) + '#Activity'}>Open in Activity</a>}
    {job?.error && <p role="alert">{job.error.message}</p>}
    {job?.error && errorHint(code) && <p className="muted" style={{flexBasis: '100%', margin: 0}}>{errorHint(code)}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
