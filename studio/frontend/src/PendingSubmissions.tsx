import {useEffect, useId, useState} from 'react';
import {pendingSubmissions, onPendingChange, resolvePendingSubmission, retryPendingSubmission, type JobRef, type Submission} from './api';

const kinds: [string, string][] = [
  ['/queries', 'Question'], ['/imports', 'Document import'], ['/deletions', 'Deletion'], ['/deactivations', 'Deactivation'],
  ['/metadata', 'Document details'], ['/activations', 'Activation'], ['/snapshots', 'Snapshot capture'], ['/question-sets', 'Question set'],
  ['/reports', 'Impact report'], ['/prepare', 'Chunk preview'], ['/setup', 'Workspace setup'], ['/provider-tests', 'Provider test'],
];
const kind = (submission: Submission) => kinds.find(([fragment]) => submission.path?.includes(fragment))?.[1] ?? 'Workspace operation';

/** Requests whose response was lost after sending. Checking never resubmits; retrying sends the identical request and key. */
export function PendingSubmissions() {
  const titleId = useId();
  const [pending, setPending] = useState(pendingSubmissions), [accepted, setAccepted] = useState<JobRef>(), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => onPendingChange(() => setPending(pendingSubmissions())), []);
  async function resolve(action: string, retry = false) {
    setBusy(true); setError('');
    try { setAccepted(await (retry ? retryPendingSubmission(action) : resolvePendingSubmission(action))); }
    catch (cause) { setError(String(cause) + (retry ? '' : ' No accepted job was found. You may explicitly retry the original request; no new work was started by this check.')); }
    finally { setBusy(false); }
  }
  if (!pending.length && !accepted) return null;
  return <section aria-labelledby={titleId} className="stack" style={{gap: 'var(--space-2)'}}>
    <div>
      <h2 id={titleId} style={{fontSize: 'var(--text-ui)'}}>Unconfirmed requests</h2>
      <p className="small" style={{margin: 0}}>A response may have been lost after the server accepted the work. Check it before sending a changed request.</p>
    </div>
    {pending.length > 0 && <ul className="list" style={{borderBlockStart: '1px solid var(--border)'}}>
      {pending.map(submission => <li key={submission.action} className="cluster" style={{paddingBlock: 'var(--space-2)'}}>
        <strong style={{minInlineSize: '9rem'}}>{kind(submission)}</strong>
        <details style={{flex: '1 1 14rem'}}>
          <summary className="small">Original request details</summary>
          <pre>{JSON.stringify(submission.body ?? 'Original request unavailable in this older session', null, 2)}</pre>
        </details>
        <span className="cluster">
          <button type="button" className="sm" disabled={busy} onClick={() => void resolve(submission.action)}>Check accepted job</button>
          {submission.path && <button type="button" className="sm ghost" disabled={busy} onClick={() => void resolve(submission.action, true)}>Retry original request (may incur cost)</button>}
        </span>
      </li>)}
    </ul>}
    {error && <p role="alert" style={{margin: 0}}>{error}</p>}
    {accepted && <p className="small" style={{margin: 0}}>Previous request resolved. <a href={'?job=' + encodeURIComponent(accepted.job_id) + '#Activity'}>Open accepted job</a>. A changed form requires a separate explicit submission.</p>}
  </section>;
}
