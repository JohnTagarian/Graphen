import {useState} from 'react';
import {api, submit} from '../../api';
import {describeError} from '../../JobView';
import {EmptyState, RelativeTime, Segmented, SuggestInput, type Suggestion} from '../../ui';
import {localDay, snapshotCreated, type DocumentSummary, type JobRef, type Snapshot, type SnapshotState, type Track} from './shared';

/** Snapshots pin one version of each current document. Capture saves the current corpus; labels are Studio-only and editable. */
export function SnapshotsTab({document, snapshots, onChanged, track}: {document: DocumentSummary, snapshots: SnapshotState, onChanged: () => void, track: Track}) {
  const id = document.document_id;
  const [scope, setScope] = useState<'document' | 'all'>('document');
  const [label, setLabel] = useState(''), [capturing, setCapturing] = useState(false), [error, setError] = useState('');
  const [editing, setEditing] = useState(''), [draft, setDraft] = useState(''), [saving, setSaving] = useState(false), [renameError, setRenameError] = useState('');
  const selecting = snapshots.items.filter(snapshot => id in (snapshot.versions ?? {}));
  const shown = [...(scope === 'document' ? selecting : snapshots.items)].sort((a, b) => (snapshotCreated(b) ?? '').localeCompare(snapshotCreated(a) ?? ''));
  const showCreated = shown.some(snapshot => snapshotCreated(snapshot));
  // Label suggestions: labels already in use (newest first) and one built from this document, its version and the date.
  const usedLabels = [...new Set([...snapshots.items].sort((a, b) => (snapshotCreated(b) ?? '').localeCompare(snapshotCreated(a) ?? ''))
    .map(snapshot => snapshot.label?.trim() ?? '').filter(Boolean))];
  const ideas = (version: string | null | undefined, date: string | null | undefined, detail: string): Suggestion[] => [
    {value: `${id}${version ? ' ' + version : ''} · ${localDay(date)}`, detail},
    ...usedLabels.map(value => ({value, detail: 'used before'})),
  ];

  async function capture(event: React.FormEvent) {
    event.preventDefault(); setCapturing(true); setError('');
    try {
      const ref = await submit<JobRef>('/snapshots', {label: label.trim() || null});
      track({jobId: ref.job_id, kind: 'snapshot', document_id: id, label: label.trim() ? `Capture snapshot “${label.trim()}”` : 'Capture snapshot'});
      setLabel('');
    } catch (cause) { setError(describeError(cause)); } finally { setCapturing(false); }
  }
  function startRename(snapshot: Snapshot) { setEditing(snapshot.snapshot_id); setDraft(snapshot.label ?? ''); setRenameError(''); }
  async function rename(event: React.FormEvent) {
    event.preventDefault(); setSaving(true); setRenameError('');
    try {
      await api.request('/snapshots/' + encodeURIComponent(editing) + '/label', {method: 'PUT', body: JSON.stringify({label: draft.trim()})});
      setEditing(''); onChanged();
    } catch (cause) { setRenameError(describeError(cause)); } finally { setSaving(false); }
  }

  return <div className="doc-tab">
    <div className="doc-tab-toolbar">
      <Segmented label="Show snapshots" value={scope} onChange={setScope}
        options={[{value: 'document', label: `Selecting ${id}`}, {value: 'all', label: 'All snapshots'}]}/>
      <span className="spacer"/>
      <form className="doc-capture" onSubmit={capture}>
        <SuggestInput label="Snapshot label (optional)" listLabel="Label ideas" value={label} onValueChange={setLabel} maxLength={200}
          placeholder="e.g. Before Q3 policy update" suggestions={ideas(document.current_version, null, 'this document · today')}/>
        <button type="submit" className="secondary" disabled={capturing}>Capture snapshot</button>
      </form>
    </div>
    <p className="muted small doc-tab-intro">A snapshot pins one version of every current document, so queries and impact reports can be reproduced later. Capture saves the whole current corpus. Labels are for you; the snapshot itself never changes.</p>
    {error && <p role="alert">{error}</p>}
    {snapshots.error && <p role="alert">Snapshots are unavailable: {snapshots.error}</p>}
    {snapshots.truncated && <p className="muted small">Showing the first {snapshots.items.length.toLocaleString('en')} snapshots.</p>}
    {snapshots.loading && !snapshots.items.length ? <p className="muted">Loading snapshots…</p> :
      !shown.length ? <EmptyState title={scope === 'document' ? `No snapshot selects ${id} yet` : 'No snapshots yet'}>
        Activating a version and running a query on the current corpus capture snapshots automatically, or capture one above.
      </EmptyState> :
      <div className="table-scroll">
        <table aria-label="Saved snapshots">
          <thead><tr>
            <th scope="col">Label</th><th scope="col">Snapshot</th><th scope="col">{id}</th><th scope="col" className="num">Documents</th>
            {showCreated && <th scope="col">Created</th>}
          </tr></thead>
          <tbody>{shown.map(snapshot => {
            const short = snapshot.snapshot_id.slice(0, 12);
            const name = snapshot.label?.trim() || short;
            return <tr key={snapshot.snapshot_id}>
              <td className="doc-label-cell">{editing === snapshot.snapshot_id
                ? <form className="doc-rename" onSubmit={rename} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setEditing(''); } }}>
                    <SuggestInput aria-label="Snapshot label" listLabel="Label ideas" value={draft} onValueChange={setDraft} maxLength={200} autoFocus placeholder="No label"
                      suggestions={ideas(snapshot.versions?.[id], snapshotCreated(snapshot), 'its version · capture date')}/>
                    <button type="submit" className="sm primary" disabled={saving}>Save</button>
                    <button type="button" className="sm ghost" onClick={() => setEditing('')}>Cancel</button>
                    {renameError && <p role="alert" className="doc-rename-error">{renameError}</p>}
                  </form>
                : <span className="doc-label-view">
                    {snapshot.label?.trim() ? <span>{snapshot.label}</span> : <span className="muted">No label</span>}
                    <button type="button" className="sm" aria-label={`Rename ${name}`} onClick={() => startRename(snapshot)}>Rename</button>
                  </span>}</td>
              <td><code title={snapshot.snapshot_id}>{short}…</code></td>
              <td>{snapshot.versions?.[id] ? <code>{snapshot.versions[id]}</code> : <span className="muted">—</span>}</td>
              <td className="num">{Object.keys(snapshot.versions ?? {}).length.toLocaleString('en')}</td>
              {showCreated && <td><RelativeTime value={snapshotCreated(snapshot)}/></td>}
            </tr>;
          })}</tbody>
        </table>
      </div>}
  </div>;
}
