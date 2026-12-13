/* Developer: export a snapshot-pinned SDK bundle, and the database credential as a separate explicit action. Layout restyle (Sprint 4, D1). */
import {useEffect, useState} from 'react';
import {api} from '../../api';
import './developer.css';

type Snapshot = {snapshot_id: string, versions: Record<string, string>, label?: string | null};
const describe = (snapshot: Snapshot) => (snapshot.label ? snapshot.label + ' · ' : '') + snapshot.snapshot_id + ' · ' + Object.entries(snapshot.versions ?? {}).map(([document, version]) => document + ':' + version).join(', ');

export function Developer({ready = false}: {ready?: boolean}) {
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]), [offset, setOffset] = useState(0), [selected, setSelected] = useState(''), [secret, setSecret] = useState(false);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  useEffect(() => {
    if (!ready) return;
    let active = true;
    void api.request<{items: Snapshot[]}>('/snapshots?limit=50&offset=' + offset).then(v => { if (active) setSnapshots(v.items ?? []); }).catch(e => { if (active) setError(String(e)); });
    return () => { active = false; };
  }, [ready, offset]);
  async function download(database = false) {
    setBusy(true); setError('');
    try {
      if (database) { await api.download('/developer/database-secret', 'graphen.env', {method: 'POST'}); setSecret(false); }
      else await api.download('/developer/config?' + new URLSearchParams({snapshot_id: selected}), 'graphen-sdk-workspace.zip');
      setMessage('Download started. Keep Studio Compose running for SDK access.');
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  const chosen = snapshots.find(snapshot => snapshot.snapshot_id === selected);
  return <div className="page dev-page">
    <p className="lead">Use the same corpus from your Python application. Export an exact snapshot and host configuration; credentials are a separate action.</p>
    {!ready && <p role="alert">Initialize the workspace before exporting.</p>}
    <section className="section dev-section">
      <div className="dev-intro"><span className="dev-step" aria-hidden="true">1</span><div><h2>Non-secret SDK bundle</h2>
        <p>Includes graphen.yaml, a snapshot-pinned query example, and installation notes. No API key or database password is included.</p></div></div>
      <div className="dev-fields">
        <label>Export snapshot<select value={selected} onChange={e => setSelected(e.target.value)}>
          <option value="">Choose a saved snapshot</option>
          {selected && !snapshots.some(s => s.snapshot_id === selected) && <option value={selected}>{selected} · selected</option>}
          {snapshots.map(s => <option key={s.snapshot_id} value={s.snapshot_id}>{describe(s)}</option>)}
        </select></label>
        <div className="cluster">
          <button type="button" className="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Previous snapshots</button>
          <button type="button" className="sm" disabled={snapshots.length < 50} onClick={() => setOffset(offset + 50)}>Next snapshots</button>
        </div>
        {chosen && <div className="table-scroll"><table aria-label="Versions in the chosen snapshot">
          <thead><tr><th scope="col">Document</th><th scope="col">Version</th></tr></thead>
          <tbody>{Object.entries(chosen.versions ?? {}).map(([document, version]) => <tr key={document}><th scope="row">{document}</th><td><code>{version}</code></td></tr>)}</tbody>
        </table></div>}
        <div className="cluster"><button type="button" className="primary" disabled={!ready || busy || !selected} onClick={() => void download()}>Download SDK bundle</button></div>
      </div>
    </section>
    <section className="section dev-section">
      <div className="dev-intro"><span className="dev-step" aria-hidden="true">2</span><div><h2>Database credential</h2>
        <p>Save graphen.env beside the exported config. Add your own LLM_API_KEY locally for answer generation; Studio never exports that key.</p></div></div>
      <div className="dev-fields">
        <label><input type="checkbox" checked={secret} onChange={e => setSecret(e.target.checked)}/>Export the database credential separately</label>
        <div className="cluster"><button type="button" disabled={!ready || busy || !secret} onClick={() => void download(true)}>Download database .env</button></div>
      </div>
    </section>
    {message && <p role="status" className="dev-message">{message}</p>}
    {error && <p role="alert">{error}</p>}
    <p className="muted small dev-footnote">Use your existing Python environment and your team's SDK wheel. Studio Compose owns the database containers and volumes. The exported example uses Engine against the published loopback Bolt port.</p>
  </div>;
}
