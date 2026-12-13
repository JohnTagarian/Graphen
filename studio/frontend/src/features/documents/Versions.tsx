import {useId, useState} from 'react';
import {submit} from '../../api';
import {describeError} from '../../JobView';
import {ConfirmDialog, EmptyState, RelativeTime, StatusBadge} from '../../ui';
import {HistoryNote, SnapshotImpact} from './Lifecycle';
import {type DocumentSummary, type JobRef, type SnapshotState, type Track, type VersionRecord} from './shared';

export const VERSION_PAGE = 50;

function chunkCount(version: VersionRecord) {
  return Array.isArray(version.outcomes) && version.outcomes.length ? version.outcomes.length : null;
}

/** Versions of one document: activate (compare-and-set on the expected current), inspect, delete a non-current version. */
export function VersionsTab({document, versions, error, offset, onOffset, snapshots, track}: {
  document: DocumentSummary, versions?: VersionRecord[], error: string, offset: number, onOffset: (offset: number) => void,
  snapshots: SnapshotState, track: Track,
}) {
  const noteId = useId();
  const [activating, setActivating] = useState<{version: string, expected_current: string | null}>();
  const [deleting, setDeleting] = useState<VersionRecord>();
  const [busy, setBusy] = useState(false), [dialogError, setDialogError] = useState('');
  const current = document.current_version;
  const id = document.document_id;
  const total = Math.max(document.version_count ?? 0, (versions?.length ?? 0) + offset);
  const showCreated = !!versions?.some(version => version.created_at);

  async function activate() {
    if (!activating) return;
    setBusy(true); setDialogError('');
    try {
      const ref = await submit<JobRef>('/activations', {document_id: id, version: activating.version, expected_current: activating.expected_current});
      track({jobId: ref.job_id, kind: 'activate', document_id: id, version: activating.version, label: `Activate ${id} · ${activating.version}`});
      setActivating(undefined);
    } catch (cause) { setDialogError(describeError(cause)); } finally { setBusy(false); }
  }
  async function remove() {
    if (!deleting) return;
    setBusy(true); setDialogError('');
    try {
      const ref = await submit<JobRef>('/deletions', {document_id: id, version: deleting.version, expected_current: null}, `deletion:${id}:${deleting.version}`);
      track({jobId: ref.job_id, kind: 'delete-version', document_id: id, version: deleting.version, label: `Delete ${id} · ${deleting.version}`});
      setDeleting(undefined);
    } catch (cause) { setDialogError(describeError(cause)); } finally { setBusy(false); }
  }
  function close() { setActivating(undefined); setDeleting(undefined); setDialogError(''); }

  return <div className="doc-tab">
    <p className="muted small doc-tab-intro">Ready and current are independent: a ready version is used by queries on the current corpus only after you activate it. Version labels are sorted as text and do not imply a date.</p>
    {error && <p role="alert">{error}</p>}
    {versions && versions.length === 0 && offset === 0 && !error ? <EmptyState title="No versions yet">Its first import has not created a version yet.</EmptyState> :
      <div className="table-scroll">
        <table aria-label={`Versions of ${id}`}>
          <thead><tr>
            <th scope="col">Version</th><th scope="col">State</th><th scope="col" className="num">Chunks</th>
            {showCreated && <th scope="col">Created</th>}
            <th scope="col"><span className="doc-sr">Actions</span></th>
          </tr></thead>
          <tbody>{(versions ?? []).map(version => {
            const isCurrent = current === version.version;
            const ready = version.status === 'ready';
            const source = typeof version.source?.original_name === 'string' ? version.source.original_name : '';
            const chunks = chunkCount(version);
            return <tr key={version.version}>
              <th scope="row" className="doc-version-cell"><code>{version.version}</code>
                {source && <span className="cell-sub truncate" title={source}>{source}</span>}</th>
              <td>{isCurrent ? <StatusBadge state="current">Current</StatusBadge> : ready ? <StatusBadge state="inactive">Inactive</StatusBadge> : <StatusBadge state={version.status}>{version.status}</StatusBadge>}</td>
              <td className="num">{chunks == null ? <span className="muted">—</span> : chunks.toLocaleString('en')}</td>
              {showCreated && <td><RelativeTime value={version.created_at}/></td>}
              <td className="actions"><span className="cluster doc-row-actions">
                <button type="button" className="sm" aria-label={`Activate ${version.version}`} disabled={!ready || isCurrent || busy}
                  onClick={() => { setDialogError(''); setActivating({version: version.version, expected_current: current ?? null}); }}>Activate</button>
                {ready && <a className="action sm" aria-label={`Inspect ${version.version}`}
                  href={'#Inspector?' + new URLSearchParams({document_id: id, version: version.version, index: '0'})}>Inspect</a>}
                <button type="button" className="sm danger-outline" aria-label={`Delete version ${version.version}`} disabled={isCurrent || busy}
                  aria-describedby={isCurrent ? noteId : undefined} title={isCurrent ? 'The current version cannot be deleted' : undefined}
                  onClick={() => { setDialogError(''); setDeleting(version); }}>Delete</button>
              </span></td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
    {current && <p id={noteId} className="field-hint doc-tab-note">The current version ({current}) cannot be deleted. Activate another version or deactivate the document first.</p>}
    {(offset > 0 || (versions?.length ?? 0) >= VERSION_PAGE) && <div className="cluster doc-pager-inline">
      <button type="button" className="sm" disabled={offset === 0} onClick={() => onOffset(Math.max(0, offset - VERSION_PAGE))}>Previous versions</button>
      <button type="button" className="sm" disabled={(versions?.length ?? 0) < VERSION_PAGE} onClick={() => onOffset(offset + VERSION_PAGE)}>Next versions</button>
    </div>}

    <ConfirmDialog open={!!activating} title="Confirm current version" confirmLabel="Confirm activation" busy={busy} error={dialogError}
      onCancel={close} onConfirm={() => void activate()}>
      {activating && <>
        <p>Activate <strong>{activating.version}</strong> for <strong>{id}</strong>. Expected current: <strong>{activating.expected_current ?? 'none'}</strong>.</p>
        <p className="muted small">Queries on the current corpus will use this version. If another tab changes the current version first, this activation fails; refresh and confirm again.</p>
      </>}
    </ConfirmDialog>
    <ConfirmDialog open={!!deleting} tone="danger" title={`Delete version ${deleting?.version ?? ''} of ${id}?`} confirmLabel="Delete version" busy={busy} error={dialogError}
      onCancel={close} onConfirm={() => void remove()}>
      {deleting && <>
        <p>This permanently deletes version <strong>{deleting.version}</strong> and cannot be undone. It is not current, so queries on the current corpus already ignore it. It removes:</p>
        <ul className="impact-list">
          <li>Version {deleting.version} and its chunk occurrences</li>
          <li>Chunks and extracted facts that no other version uses, and entities left without a mention</li>
          <SnapshotImpact snapshots={snapshots} document_id={id} version={deleting.version}/>
          {total <= 1 && <li>The document <strong>{id}</strong> itself, because this is its last version</li>}
        </ul>
        <HistoryNote/>
      </>}
    </ConfirmDialog>
  </div>;
}
