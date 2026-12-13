import {useId, useRef, useState} from 'react';
import {api, submit} from '../../api';
import {describeError} from '../../JobView';
import {Dialog, SuggestInput, type Suggestion} from '../../ui';
import {plural, type DocumentSummary, type JobRef, type Track, type VersionRecord} from './shared';

const MAX_TAGS = 20, MAX_TAG = 40;
const normalize = (value: string) => value.trim().normalize('NFC');
const TAG_PAGES = 5, TAG_PAGE = 100;

/** Title candidates from the opening lines of a document: headings, not "Key: value" metadata or numbered sections.
    Mixed-case headings come first; an ALL-CAPS line is also offered in title case. */
export function titleCandidates(text: string): string[] {
  const headings: string[] = [], letterheads: string[] = [];
  for (const raw of text.split(/\r?\n/).slice(0, 12)) {
    const line = raw.trim().replace(/\s+/g, ' ');
    if (line.length < 3 || line.length > 120) continue;
    if (/^[\p{L}\p{N} ./()-]{1,32}:\s/u.test(line)) continue;      // Owner: …, Document ID: …
    if (/^\d+[.)]\s/.test(line) || !/\p{L}{2}/u.test(line)) continue; // 1. Scope, dates, numbers
    // An ALL-CAPS opening line is usually a letterhead (organization name): offer it after the real headings.
    if (line === line.toUpperCase() && /\p{Lu}/u.test(line)) letterheads.push(line, line.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, gap, letter) => gap + letter.toUpperCase()));
    else headings.push(line);
  }
  return [...new Set([...headings, ...letterheads])].slice(0, 6);
}

/** Edit the display title, description and tags. The document ID and versions are immutable keys (design D2). */
export function EditDetailsDialog({document, open, onClose, track}: {document: DocumentSummary, open: boolean, onClose: () => void, track: Track}) {
  const titleId = useId();
  return <Dialog open={open} onClose={onClose} labelledBy={titleId} className="doc-edit-dialog">
    <EditForm key={document.document_id} document={document} titleId={titleId} onClose={onClose} track={track}/>
  </Dialog>;
}

function EditForm({document, titleId, onClose, track}: {document: DocumentSummary, titleId: string, onClose: () => void, track: Track}) {
  const hintId = useId();
  const original = {title: document.title ?? '', description: document.description ?? '', tags: document.tags ?? []};
  const [title, setTitle] = useState(original.title), [description, setDescription] = useState(original.description);
  const [tags, setTags] = useState<string[]>(original.tags), [tagInput, setTagInput] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [tagError, setTagError] = useState('');
  const [titleIdeas, setTitleIdeas] = useState<Suggestion[]>([]), [tagIdeas, setTagIdeas] = useState<Suggestion[]>([]);
  const loading = useRef({title: false, tags: false});

  /** On first focus: the opening lines of the current (or newest) version, which usually hold the real title. */
  async function loadTitleIdeas() {
    if (loading.current.title) return;
    loading.current.title = true;
    try {
      let version = document.current_version;
      if (!version) {
        const listed = await api.request<{items?: VersionRecord[]}>('/document-versions?' + new URLSearchParams({document_id: document.document_id, limit: '100', offset: '0'}));
        const items = Array.isArray(listed?.items) ? listed.items : [];
        version = [...items].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? '')).at(-1)?.version ?? null;
      }
      if (!version) return;
      const page = await api.request<{items?: {text?: string}[]}>('/documents/inspect?' + new URLSearchParams({document_id: document.document_id, version, limit: '1', offset: '0'}));
      const text = page?.items?.[0]?.text ?? '';
      setTitleIdeas(titleCandidates(text).map(value => ({value, detail: `from ${version}`})));
    } catch { /* suggestions are optional */ }
  }
  /** On first focus: tags already used by other documents, most used first. */
  async function loadTagIdeas() {
    if (loading.current.tags) return;
    loading.current.tags = true;
    const counts = new Map<string, number>();
    try {
      for (let page = 0; page < TAG_PAGES; page++) {
        const value = await api.request<{items?: DocumentSummary[]}>(`/documents?limit=${TAG_PAGE}&offset=${page * TAG_PAGE}`);
        const items = Array.isArray(value?.items) ? value.items : [];
        for (const item of items) for (const tag of item.tags ?? []) if (item.document_id !== document.document_id) counts.set(tag, (counts.get(tag) ?? 0) + 1);
        if (items.length < TAG_PAGE) break;
      }
    } catch { /* suggestions are optional */ }
    setTagIdeas([...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, count]) => ({value, detail: 'used by ' + plural(count, 'document')})));
  }

  /** Add comma-separated tags; returns the resulting list so submit can include a tag that is still being typed. */
  function addTags(raw: string, current = tags): string[] {
    const next = [...current];
    for (const piece of raw.split(',').map(normalize).filter(Boolean)) {
      if (piece.length > MAX_TAG) { setTagError(`Tags can be at most ${MAX_TAG} characters: “${piece.slice(0, 20)}…”.`); continue; }
      if (next.includes(piece)) continue;
      if (next.length >= MAX_TAGS) { setTagError(`Up to ${MAX_TAGS} tags.`); break; }
      next.push(piece);
    }
    setTags(next);
    return next;
  }
  function tagKey(event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      if (tagInput.trim()) { setTagError(''); addTags(tagInput); setTagInput(''); }
    } else if (event.key === 'Backspace' && !tagInput && tags.length) {
      setTags(tags.slice(0, -1));
    }
  }
  function tagChange(value: string) {
    if (value.includes(',')) {
      const pieces = value.split(',');
      setTagError(''); addTags(pieces.slice(0, -1).join(',')); setTagInput(pieces[pieces.length - 1]);
    } else setTagInput(value);
  }

  const pendingTags = tagInput.trim() ? [...tags, normalize(tagInput)] : tags;
  const changes = (nextTags: string[]) => {
    const body: {title?: string, description?: string, tags?: string[]} = {};
    if (normalize(title) !== normalize(original.title)) body.title = normalize(title);
    if (description.trim() !== original.description.trim()) body.description = description.trim();
    if (JSON.stringify(nextTags) !== JSON.stringify(original.tags)) body.tags = nextTags;
    return body;
  };
  const changed = Object.keys(changes(pendingTags)).length > 0;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const nextTags = tagInput.trim() ? addTags(tagInput) : tags;
    setTagInput('');
    const body = changes(nextTags);
    if (!Object.keys(body).length) { onClose(); return; }
    setBusy(true); setError('');
    const path = '/documents/' + encodeURIComponent(document.document_id) + '/metadata';
    try {
      const ref = await submit<JobRef>(path, body, path, 'PUT');
      track({jobId: ref.job_id, kind: 'metadata', document_id: document.document_id, label: `Update details of ${document.document_id}`});
      onClose();
    } catch (cause) { setError(describeError(cause)); } finally { setBusy(false); }
  }

  return <form onSubmit={save}>
    <div className="dialog-body">
      <h2 id={titleId}>Edit details</h2>
      <p className="muted">Document ID <code>{document.document_id}</code> and its versions never change. The title is how Studio shows the document; leave it empty to show the ID.</p>
      <SuggestInput label="Title" listLabel="Titles found in the document" value={title} onValueChange={setTitle} onFocus={() => void loadTitleIdeas()}
        suggestions={titleIdeas} maxLength={200} placeholder={document.document_id} data-autofocus=""/>
      <label>Description<textarea value={description} maxLength={2000} rows={4} onChange={event => setDescription(event.target.value)}/></label>
      <div className="doc-tags-field">
        <label htmlFor={hintId + '-input'}>Tags</label>
        {tags.length > 0 && <ul className="doc-chips" aria-label="Current tags">{tags.map(tag => <li key={tag} className="tag">
          <span>{tag}</span>
          <button type="button" className="doc-chip-remove" aria-label={`Remove tag ${tag}`} onClick={() => setTags(tags.filter(value => value !== tag))}>
            <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
          </button>
        </li>)}</ul>}
        <SuggestInput id={hintId + '-input'} value={tagInput} aria-describedby={hintId} disabled={tags.length >= MAX_TAGS} placeholder={tags.length >= MAX_TAGS ? 'Tag limit reached' : 'Add a tag'}
          onValueChange={tagChange} onKeyDown={tagKey} onFocus={() => void loadTagIdeas()} listLabel="Tags used on other documents"
          suggestions={tagIdeas.filter(item => !tags.includes(item.value))}
          onPick={item => { setTagError(''); addTags(item.value); setTagInput(''); }}/>
        <span id={hintId} className="field-hint">Press Enter or type a comma to add. Up to {MAX_TAGS} tags, {MAX_TAG} characters each. Backspace removes the last tag.</span>
        {tagError && <p role="alert" className="small" style={{margin: 0}}>{tagError}</p>}
      </div>
      {error && <p role="alert" style={{margin: 0}}>{error}</p>}
    </div>
    <div className="dialog-actions">
      <button type="button" onClick={onClose} disabled={busy}>Cancel</button>
      <button type="submit" className="primary" disabled={busy || !changed}>{busy ? 'Saving…' : 'Save details'}</button>
    </div>
  </form>;
}
