/* Lifecycle confirmations for a whole document: deactivate (keeps data) and delete (type-to-confirm, states the blast radius). */
import {useState} from 'react';
import {submit} from '../../api';
import {describeError} from '../../JobView';
import {ConfirmDialog} from '../../ui';
import {displayTitle, plural, snapshotName, type DocumentSummary, type JobRef, type SnapshotState, type Track, type VersionRecord} from './shared';

const LISTED = 5;
/** One impact-list item naming the snapshots a deletion removes, or the rule when the list cannot be read. */
export function SnapshotImpact({snapshots, document_id, version}: {snapshots: SnapshotState, document_id: string, version: string | null}) {
  const target = version ? <>version <strong>{version}</strong></> : <>any version of <strong>{document_id}</strong></>;
  if (snapshots.loading) return <li>Checking which saved snapshots select {target}…</li>;
  if (snapshots.error || snapshots.truncated) return <li>Every saved snapshot that selects {target}. Those snapshots can no longer be reproduced.</li>;
  const matches = snapshots.items.filter(snapshot => version ? snapshot.versions?.[document_id] === version : document_id in (snapshot.versions ?? {}));
  if (!matches.length) return <li>No saved snapshot selects {target}, so no snapshot is removed.</li>;
  const names = matches.slice(0, LISTED).map(snapshotName);
  return <li><strong>{plural(matches.length, 'saved snapshot')}</strong> that select {target}: {names.join(', ')}{matches.length > LISTED ? `, and ${matches.length - LISTED} more` : ''}. They can no longer be reproduced.</li>;
}

export function HistoryNote() {
  return <p className="muted small">Saved query answers and impact reports stay readable as history; their source links may report the source as deleted.</p>;
}

export function DeactivateDialog({document, open, onClose, track}: {document: DocumentSummary, open: boolean, onClose: () => void, track: Track}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const current = document.current_version;
  async function confirm() {
    setBusy(true); setError('');
    try {
      const ref = await submit<JobRef>('/deactivations', {document_id: document.document_id, expected_current: current}, 'deactivation:' + document.document_id);
      track({jobId: ref.job_id, kind: 'deactivate', document_id: document.document_id, label: `Deactivate ${document.document_id}`});
      onClose();
    } catch (cause) { setError(describeError(cause)); } finally { setBusy(false); }
  }
  return <ConfirmDialog open={open} title={`Deactivate ${displayTitle(document)}?`} confirmLabel="Deactivate" busy={busy} error={error}
    onCancel={() => { setError(''); onClose(); }} onConfirm={() => void confirm()}>
    <p>Removes <strong>{document.document_id}</strong> from the current corpus. Queries on the current corpus stop using it.</p>
    <ul className="impact-list">
      <li>Current version now: <strong>{current ?? 'none'}</strong>. If another tab changes it first, this fails and nothing changes.</li>
      <li>All versions, saved snapshots, answers and reports are kept. Activate a version to bring it back.</li>
    </ul>
  </ConfirmDialog>;
}

export function DeleteDocumentDialog({document, versions, snapshots, open, onClose, onDeactivateInstead, track}: {
  document: DocumentSummary, versions: VersionRecord[], snapshots: SnapshotState, open: boolean,
  onClose: () => void, onDeactivateInstead: () => void, track: Track,
}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const count = Math.max(document.version_count ?? 0, versions.length);
  const names = versions.map(version => version.version);
  async function confirm() {
    setBusy(true); setError('');
    try {
      const ref = await submit<JobRef>('/deletions', {document_id: document.document_id, version: null, expected_current: document.current_version ?? null}, 'deletion:' + document.document_id + ':*');
      track({jobId: ref.job_id, kind: 'delete-document', document_id: document.document_id, version: null, label: `Delete ${document.document_id}`});
      onClose();
    } catch (cause) { setError(describeError(cause)); } finally { setBusy(false); }
  }
  return <ConfirmDialog open={open} tone="danger" title={`Delete ${displayTitle(document)}?`} confirmLabel="Delete document" confirmText={document.document_id}
    busy={busy} error={error} onCancel={() => { setError(''); onClose(); }} onConfirm={() => void confirm()}>
    <p>This permanently deletes <strong>{document.document_id}</strong> and cannot be undone. It removes:</p>
    <ul className="impact-list">
      <li>{count ? <>All <strong>{plural(count, 'version')}</strong>{names.length ? ` (${names.slice(0, 8).join(', ')}${names.length > 8 ? ', …' : ''})` : ''}</> : 'Every version'} and their chunk occurrences</li>
      <li>Chunks and extracted facts that no other document uses, and entities left without a mention</li>
      <SnapshotImpact snapshots={snapshots} document_id={document.document_id} version={null}/>
    </ul>
    <HistoryNote/>
    {document.current_version
      ? <div className="banner info doc-alternative"><span><strong>Keep the data?</strong> Deactivate removes it from the current corpus and keeps every version.</span>
          <button type="button" className="sm" onClick={onDeactivateInstead}>Deactivate instead</button></div>
      : <p className="muted small">It is already inactive, so queries on the current corpus do not use it. Keeping it costs only storage.</p>}
  </ConfirmDialog>;
}
