import {useEffect, useState} from 'react';
import {api, submit} from '../../api';
import {describeError} from '../../JobView';
import {SuggestInput, type Suggestion} from '../../ui';
import {plural, suggestNextVersion, type DocumentSummary, type Manifest, type VersionRecord} from './shared';

export type ImportTarget = {document_id: string, version: string};

const SUGGEST_LIMIT = 20;

/** Final import step. `prefill` comes from "Import new version" and wins over the saved draft for this preview.
    Document ID suggests existing documents; choosing one fills the next free version ("auto version"), which the
    user can still change. A version that already exists for the document is rejected before submitting. */
export function ImportForm({manifest, generation, onSubmitted, prefill}: {manifest: Manifest, generation: string, onSubmitted: (jobId: string, target: ImportTarget) => void, prefill?: Partial<ImportTarget>}) {
  function draft(): Partial<{document: string, version: string}> {
    try { return JSON.parse(sessionStorage.getItem('graphen:import-draft:' + manifest.manifest_id) ?? '{}'); } catch { return {}; }
  }
  const [document, setDocument] = useState<string>(() => prefill?.document_id || draft().document || '');
  const [version, setVersion] = useState<string>(() => (prefill?.document_id ? prefill.version : '') || draft().version || '');
  /** The last version this form filled in by itself; while the field still holds it, a new suggestion may replace it. */
  const [autoVersion, setAutoVersion] = useState<string>(() => (prefill?.document_id ? prefill.version ?? '' : ''));
  const [allow, setAllow] = useState(false), [ack, setAck] = useState<string[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => { setAllow(false); }, [generation]);
  useEffect(() => { sessionStorage.setItem('graphen:import-draft:' + manifest.manifest_id, JSON.stringify({document, version})); }, [manifest.manifest_id, document, version]);

  // Existing documents matching the typed ID (server search on ID and title, debounced).
  const id = document.trim();
  const [found, setFound] = useState<{q: string, items: DocumentSummary[], failed: boolean}>();
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      const params = new URLSearchParams({limit: String(SUGGEST_LIMIT), offset: '0'});
      if (id) params.set('q', id);
      api.request<{items?: DocumentSummary[]}>('/documents?' + params)
        .then(value => { if (active) setFound({q: id, items: Array.isArray(value?.items) ? value.items : [], failed: false}); })
        .catch(() => { if (active) setFound({q: id, items: [], failed: true}); });
    }, id ? 200 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [id]);
  const settled = found?.q === id && !found.failed;
  /** undefined while checking (or unknown), null for a new ID, otherwise the existing document. */
  const existing = !id || !settled ? undefined : found.items.find(item => item.document_id === id) ?? null;

  // Versions of an existing document, for the next free label and the duplicate check.
  const [known, setKnown] = useState<{id: string, versions: string[]}>();
  const existingId = existing?.document_id;
  useEffect(() => {
    if (!existingId) return;
    let active = true;
    api.request<{items?: VersionRecord[]}>('/document-versions?' + new URLSearchParams({document_id: existingId, limit: '100', offset: '0'}))
      .then(value => { if (active) setKnown({id: existingId, versions: (Array.isArray(value?.items) ? value.items : []).map(item => item.version)}); })
      .catch(() => { if (active) setKnown({id: existingId, versions: []}); });
    return () => { active = false; };
  }, [existingId]);
  const versions = existingId && known?.id === existingId ? known.versions : undefined;
  const next = existing === null ? 'v1' : versions ? suggestNextVersion(versions) : '';

  // Auto version: fill the field while it is empty or still holds the previous automatic value.
  useEffect(() => {
    if (!next || (version.trim() && version !== autoVersion)) return;
    setVersion(next); setAutoVersion(next);
  }, [next]); // eslint-disable-line react-hooks/exhaustive-deps -- runs when the suggestion changes, reading this render's field

  const label = version.trim();
  const duplicate = !!versions && versions.includes(label);
  const versionError = duplicate ? `${label} already exists for ${id}. Choose a new version${next ? `, for example ${next}` : ''}.` : '';
  const isAuto = !!label && label === autoVersion && label === next;

  const documentSuggestions: Suggestion[] = (found?.items ?? []).map(item => ({
    value: item.document_id,
    label: item.title?.trim() || undefined,
    detail: (item.current_version ? `current ${item.current_version}` : 'no current version') +
      (item.version_count ? ` · ${plural(item.version_count, 'version')}` : ''),
  }));
  const versionSuggestions: Suggestion[] = next && next !== label ? [{value: next, detail: existing ? 'next free version' : 'first version'}] : [];

  const documentHint = !id ? 'Choose an existing document to add a version, or type a new ID.'
    : existing === undefined ? (found?.failed ? 'Could not check existing documents.' : 'Checking existing documents…')
    : existing === null ? 'New document. The ID is a permanent key; you can set a display title later.'
    : <>Existing document{existing.title?.trim() ? <> “{existing.title.trim()}”</> : null}
      {' · '}{existing.current_version ? `current ${existing.current_version}` : 'no current version'}. This import adds a new version.</>;
  const versionHint = versionError ? <span className="field-error">{versionError}</span>
    : versions?.length ? <>Existing: {versions.join(', ')}.{isAuto ? ' Next version filled in for you.' : ''}</>
    : isAuto ? 'First version filled in for you.' : 'A permanent label, e.g. v1.';

  async function run(event: React.FormEvent) {
    event.preventDefault();
    if (duplicate) { setError(versionError); return; }
    setBusy(true); setError('');
    try {
      const value = await submit<{job_id: string}>('/imports', {manifest_id: manifest.manifest_id, document_id: document, version, config_generation: generation, acknowledged_warning_ids: ack});
      onSubmitted(value.job_id, {document_id: document, version}); setAllow(false);
    } catch (cause) { setError(describeError(cause)); } finally { setBusy(false); }
  }
  const unacknowledged = manifest.warnings.some(warning => !ack.includes(warning.id));
  return <form className="stack doc-import-form" onSubmit={run}>
    <p className="field-hint">Importing extracts facts with your language model and creates a ready version. It does not become current until you activate it.</p>
    <div className="row doc-import-keys">
      <SuggestInput label="Document ID" listLabel="Existing documents" value={document} onValueChange={setDocument}
        suggestions={documentSuggestions} match="none" note={id && found?.q !== id ? 'Searching…' : undefined}
        hint={documentHint} required spellCheck={false}/>
      <SuggestInput label="Version" listLabel="Suggested version" value={version} onValueChange={setVersion}
        suggestions={versionSuggestions} match="none" validity={versionError} hint={versionHint}
        className="doc-version-input" required spellCheck={false}/>
    </div>
    {manifest.warnings.length > 0 && <fieldset className="stack doc-acks"><legend>Acknowledge preview warnings</legend>
      {manifest.warnings.map(warning => <label key={warning.id}><input type="checkbox" checked={ack.includes(warning.id)}
        onChange={event => setAck(event.target.checked ? [...ack, warning.id] : ack.filter(id => id !== warning.id))}/>
        {`Acknowledge ${warning.page_number ? `page ${warning.page_number}: ` : ''}${warning.message}`}</label>)}
    </fieldset>}
    <label className="doc-cost"><input type="checkbox" checked={allow} onChange={event => setAllow(event.target.checked)}/>Allow extraction requests (may incur cost)</label>
    <div className="cluster">
      <button className="primary" disabled={busy || !allow || unacknowledged} type="submit">Import document</button>
      {busy && <span className="muted">Submitting…</span>}
    </div>
    {error && <p role="alert">{error}</p>}
  </form>;
}
