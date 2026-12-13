/* Documents workbench (Sprint 4, D1/D2): master list + document detail, import drawer, and full lifecycle.
   Every write is a Studio job tracked in the operations strip; reads refresh when a job finishes. */
import {useEffect, useRef, useState} from 'react';
import {api, type Job} from '../../api';
import {JobView, describeError} from '../../JobView';
import type {Status} from '../../App';
import {EmptyState, Menu, RelativeTime, StatusBadge, Tabs} from '../../ui';
import {EditDetailsDialog} from './EditDetails';
import {ImportDrawer, clearPreparationParam} from './ImportDrawer';
import type {ImportTarget} from './ImportForm';
import {DeactivateDialog, DeleteDocumentDialog} from './Lifecycle';
import {SnapshotsTab} from './Snapshots';
import {VERSION_PAGE, VersionsTab} from './Versions';
import {displayTitle, plural, receiptSummary, suggestNextVersion, useSnapshots, type DeletionReceipt, type DocumentSummary, type Operation, type VersionRecord} from './shared';
import './documents.css';

export type {Manifest, Chunk} from './shared';

const PAGE = 50;
const terminal = (state?: string) => state === 'completed' || state === 'failed' || state === 'interrupted';
const hashDocument = () => new URLSearchParams(location.hash.split('?')[1] ?? '').get('document') ?? '';

export function Documents({status}: {status?: Status}) {
  const ready = status?.setup_state === 'ready';
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(value => value + 1);

  // Master list
  const [search, setSearch] = useState(''), [q, setQ] = useState(''), [offset, setOffset] = useState(0);
  const [docs, setDocs] = useState<DocumentSummary[]>(), [listError, setListError] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(previous => {
      const next = search.trim();
      if (next !== previous) setOffset(0);
      return next;
    }), 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    const params = new URLSearchParams({limit: String(PAGE), offset: String(offset)});
    if (q) params.set('q', q);
    api.request<{items?: DocumentSummary[]}>('/documents?' + params)
      .then(value => { if (active) { setDocs(Array.isArray(value?.items) ? value.items : []); setListError(''); } })
      .catch(cause => { if (active) setListError(describeError(cause)); });
    return () => { active = false; };
  }, [ready, q, offset, revision]);

  // Selection (mirrored in the hash so Overview and the browser history can link to a document)
  const [selected, setSelected] = useState(hashDocument);
  const [tab, setTab] = useState<'versions' | 'snapshots'>('versions');
  const listRef = useRef<HTMLUListElement>(null);
  function select(id: string) {
    setSelected(id); setVersionOffset(0);
    const base = location.hash.split('?')[0] || '#Documents';
    history.replaceState(null, '', base + (id ? '?document=' + encodeURIComponent(id) : ''));
  }
  useEffect(() => {
    const change = () => { if (location.hash.startsWith('#Documents')) { const id = hashDocument(); if (id) setSelected(id); } };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  useEffect(() => { if (!selected && docs?.length) select(docs[0].document_id); }, [docs, selected]); // eslint-disable-line react-hooks/exhaustive-deps

  // Detail
  const [detail, setDetail] = useState<DocumentSummary | null>(), [detailError, setDetailError] = useState('');
  const [versions, setVersions] = useState<VersionRecord[]>(), [versionsError, setVersionsError] = useState(''), [versionOffset, setVersionOffset] = useState(0);
  useEffect(() => {
    setDetail(undefined); setVersions(undefined);
  }, [selected]);
  useEffect(() => {
    if (!ready || !selected) return;
    let active = true;
    setDetailError('');
    api.request<{items?: DocumentSummary[]}>('/documents?' + new URLSearchParams({limit: String(PAGE), offset: '0', q: selected}))
      .then(value => { if (active) setDetail((Array.isArray(value?.items) ? value.items : []).find(item => item.document_id === selected) ?? null); })
      .catch(cause => { if (active) setDetailError(describeError(cause)); });
    return () => { active = false; };
  }, [ready, selected, revision]);
  // Versions load once the catalogue confirms the document: a document whose import was just submitted is
  // selected before it exists, and asking for its versions then would only return 404.
  const known = detail?.document_id === selected;
  useEffect(() => {
    if (!ready || !selected || !known) return;
    let active = true;
    setVersionsError('');
    api.request<{items?: VersionRecord[]}>('/document-versions?' + new URLSearchParams({document_id: selected, limit: String(VERSION_PAGE), offset: String(versionOffset)}))
      .then(value => { if (active) setVersions(Array.isArray(value?.items) ? value.items : []); })
      .catch(cause => { if (active) { setVersions([]); setVersionsError(describeError(cause)); } });
    return () => { active = false; };
  }, [ready, selected, versionOffset, revision, known]);
  const snapshots = useSnapshots(revision, ready && !!selected);

  // Operations strip: every write is a job; finishing one refreshes the catalogue.
  const [ops, setOps] = useState<Operation[]>([]), [opStates, setOpStates] = useState<Record<string, string>>({});
  const [imported, setImported] = useState<string[]>([]), [receipts, setReceipts] = useState<Record<string, DeletionReceipt>>({});
  const handled = useRef(new Set<string>());
  function track(operation: Operation) { setOps(list => [operation, ...list.filter(item => item.jobId !== operation.jobId)].slice(0, 4)); }
  function jobUpdated(operation: Operation, job: Job) {
    setOpStates(states => states[job.id] === job.state ? states : {...states, [job.id]: job.state});
    if (!terminal(job.state) || handled.current.has(job.id)) return;
    handled.current.add(job.id);
    // Completed writes leave the strip after a short while (the record stays in Activity); failures and
    // finished imports (which offer "Versions for …") stay until dismissed.
    if (job.state === 'completed' && operation.kind !== 'import') setTimeout(() => setOps(list => list.filter(item => item.jobId !== job.id)), AUTO_DISMISS_MS);
    if (job.state === 'completed' && operation.kind === 'import' && operation.manifest_id) {
      if (new URLSearchParams(location.search).get('preparation') === operation.manifest_id) clearPreparationParam();
      setImported(list => [...list, operation.manifest_id!]);
    }
    // A deleted document leaves the cached list at once: otherwise auto-select could pick it again from the
    // stale (possibly search-filtered) list and request versions of a document that no longer exists.
    const forget = (documentId: string) => {
      setSelected(id => id === documentId ? '' : id);
      setDocs(list => list?.filter(item => item.document_id !== documentId));
    };
    if (job.state === 'completed' && operation.kind === 'delete-document') forget(operation.document_id);
    if (job.state === 'completed' && (operation.kind === 'delete-document' || operation.kind === 'delete-version')) {
      // Refresh after the receipt: deleting the last version also deletes the document.
      api.request<DeletionReceipt>('/jobs/' + encodeURIComponent(job.id) + '/result').then(receipt => {
        if (!receipt || !Array.isArray(receipt.versions)) return;
        setReceipts(list => ({...list, [job.id]: receipt}));
        if (receipt.document_deleted) forget(operation.document_id);
      }).catch(() => { /* the job status already reports completion */ }).finally(refresh);
      return;
    }
    refresh();
  }
  const waitingForImport = ops.some(op => op.kind === 'import' && op.document_id === selected && !terminal(opStates[op.jobId]));
  useEffect(() => { if (detail === null && !waitingForImport) select(''); }, [detail, waitingForImport]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drawer and dialogs
  const [importOpen, setImportOpen] = useState(false), [prefill, setPrefill] = useState<ImportTarget>();
  const [editing, setEditing] = useState(false), [deactivating, setDeactivating] = useState(false), [deleting, setDeleting] = useState(false);
  function openImport(target?: ImportTarget) { setPrefill(target); setImportOpen(true); }
  function showVersions(id: string) { setImportOpen(false); select(id); setTab('versions'); }
  function importSubmitted(jobId: string, target: ImportTarget, manifestId: string) {
    setImportOpen(false);
    track({jobId, kind: 'import', document_id: target.document_id, version: target.version, manifest_id: manifestId, label: `Import ${target.document_id} · ${target.version}`});
    select(target.document_id); setTab('versions'); refresh();
  }

  function listKey(event: React.KeyboardEvent<HTMLUListElement>) {
    if (!docs?.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = docs.findIndex(doc => doc.document_id === selected);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? docs.length - 1 :
      event.key === 'ArrowDown' ? Math.min(docs.length - 1, index + 1) : Math.max(0, index - 1);
    const id = docs[next].document_id;
    select(id);
    requestAnimationFrame(() => [...(listRef.current?.querySelectorAll<HTMLElement>('[data-document]') ?? [])].find(item => item.dataset.document === id)?.focus());
  }
  const focusable = docs?.some(doc => doc.document_id === selected) ? selected : docs?.[0]?.document_id;

  const master = <section className="pane doc-master" aria-labelledby="doc-master-title">
    <div className="pane-header">
      <h2 id="doc-master-title">All documents</h2>
      <span className="spacer"/>
      <button type="button" className="primary sm" onClick={() => openImport()}>Add document</button>
    </div>
    <div className="doc-search">
      <input type="search" aria-label="Search documents" placeholder="Search by title or ID" value={search} onChange={event => setSearch(event.target.value)} disabled={!ready}/>
    </div>
    {!status ? <p className="muted pane-body">Loading workspace…</p> :
      !ready ? <EmptyState title="Finish setup to manage documents" action={<a className="action" href="#Setup">Open setup</a>}>
        You can already upload a file and preview its chunks with Add document. Importing needs an initialized workspace.
      </EmptyState> :
      listError ? <p role="alert" className="pane-body">{listError}</p> :
      !docs ? <p className="muted pane-body">Loading documents…</p> :
      docs.length === 0 ? (q
        ? <EmptyState title="No matching documents">Nothing has “{q}” in its title or ID.</EmptyState>
        : <EmptyState title="No documents yet">Add a TXT, Markdown or text PDF file to start your corpus.</EmptyState>) :
      <ul className="doc-list" role="listbox" aria-label="Documents" ref={listRef} onKeyDown={listKey}>
        {docs.map(doc => {
          const isSelected = doc.document_id === selected;
          const titled = !!doc.title?.trim();
          return <li key={doc.document_id} role="option" aria-selected={isSelected} data-document={doc.document_id}
            tabIndex={doc.document_id === focusable ? 0 : -1} className="doc-option"
            onClick={() => select(doc.document_id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(doc.document_id); } }}>
            <span className="doc-option-top">
              <span className="doc-option-title">{displayTitle(doc)}</span>
              {doc.current_version
                ? <span className="badge mono" data-state="current" title={`Current version ${doc.current_version}`}><span className="doc-sr">Current version </span>{doc.current_version}</span>
                : <span className="badge">Inactive</span>}
            </span>
            {titled && <span className="doc-option-id">{doc.document_id}</span>}
            <span className="doc-option-meta">
              <span>{plural(doc.version_count ?? 0, 'version')}</span>
              {doc.updated_at && <span>Updated <RelativeTime value={doc.updated_at}/></span>}
            </span>
          </li>;
        })}
      </ul>}
    {ready && docs && (offset > 0 || docs.length >= PAGE) && <div className="doc-pager">
      <button type="button" className="sm" aria-label="Previous documents" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</button>
      <span className="muted small">{docs.length ? `${offset + 1}–${offset + docs.length}` : 'No results'}</span>
      <button type="button" className="sm" aria-label="Next documents" disabled={docs.length < PAGE} onClick={() => setOffset(offset + PAGE)}>Next</button>
    </div>}
  </section>;

  const id = detail?.document_id ?? '';
  const detailPane = <section className="pane doc-detail" aria-label="Document details">
    {!ready ? (status && <EmptyState title="Setup required">Uploading and previewing work now. The document catalogue and imports need an initialized workspace.</EmptyState>) :
      !selected ? (docs && docs.length === 0 && !q
        ? <EmptyState title="Your corpus is empty" action={<button type="button" className="primary" onClick={() => openImport()}>Import your first document</button>}>
            Upload a file, review its exact chunks, then import it as a version. Nothing is sent to a model until you import.
          </EmptyState>
        : <EmptyState title="Select a document">Choose a document to see its versions and snapshots.</EmptyState>) :
      detailError ? <p role="alert" className="pane-body">{detailError}</p> :
      detail === undefined ? <p className="muted pane-body">Loading document…</p> :
      detail === null ? <EmptyState title={`${selected} is not in the catalogue yet`}>It appears here as soon as its import starts.</EmptyState> :
      <>
        <header className="doc-head">
          <div className="doc-head-main">
            <div className="doc-head-title">
              <h2>{displayTitle(detail)}</h2>
              {detail.current_version
                ? <StatusBadge state="current">Current {detail.current_version}</StatusBadge>
                : <span className="badge">No current version</span>}
            </div>
            <p className="doc-head-meta">
              {detail.title?.trim() && <span>ID <code>{id}</code></span>}
              <span>{plural(Math.max(detail.version_count ?? 0, versions?.length ?? 0), 'version')}</span>
              {detail.updated_at && <span>Updated <RelativeTime value={detail.updated_at}/></span>}
            </p>
            {detail.description?.trim() && <p className="doc-description">{detail.description}</p>}
            {!!detail.tags?.length && <ul className="doc-tags" aria-label="Document tags">{detail.tags.map(tag => <li key={tag} className="tag">{tag}</li>)}</ul>}
          </div>
          <div className="doc-head-actions">
            <button type="button" className="sm" onClick={() => setEditing(true)}>Edit details</button>
            <button type="button" className="sm" onClick={() => openImport({document_id: id, version: suggestNextVersion((versions ?? []).map(version => version.version))})}>Import new version</button>
            <Menu label={`More actions for ${id}`} items={[
              {label: detail.current_version ? 'Deactivate' : 'Deactivate (nothing is current)', disabled: !detail.current_version, onSelect: () => setDeactivating(true)},
              {label: 'Delete document', danger: true, separatorBefore: true, onSelect: () => setDeleting(true)},
            ]}/>
          </div>
        </header>
        <Tabs label="Document sections" selected={tab} onSelect={value => setTab(value as 'versions' | 'snapshots')} tabs={[
          {id: 'versions', label: 'Versions', count: versions ? Math.max(detail.version_count ?? 0, versions.length) : undefined},
          {id: 'snapshots', label: 'Snapshots', count: snapshots.loading || snapshots.error ? undefined : snapshots.items.filter(snapshot => id in (snapshot.versions ?? {})).length},
        ]}>
          {tab === 'versions'
            ? <VersionsTab document={detail} versions={versions} error={versionsError} offset={versionOffset} onOffset={setVersionOffset} snapshots={snapshots} track={track}/>
            : <SnapshotsTab document={detail} snapshots={snapshots} onChanged={refresh} track={track}/>}
        </Tabs>
      </>}
  </section>;

const AUTO_DISMISS_MS = 10_000;

  return <div className="workbench doc-workbench">
    {ops.length > 0 && <section className="doc-ops" aria-label="Document operations">
      <ul>{ops.map(op => <li key={op.jobId} className="doc-op">
        <span className="doc-op-label">{op.label}</span>
        <JobView jobId={op.jobId} onUpdate={job => jobUpdated(op, job)}/>
        <span className="doc-op-actions">
          {op.kind === 'import' && terminal(opStates[op.jobId]) && <button type="button" className="sm" onClick={() => { showVersions(op.document_id); setOps(list => list.filter(item => item.jobId !== op.jobId)); }}>Versions for {op.document_id}</button>}
          <button type="button" className="icon-btn sm ghost" aria-label={`Dismiss ${op.label}`} onClick={() => setOps(list => list.filter(item => item.jobId !== op.jobId))}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
          </button>
        </span>
        {receipts[op.jobId] && <span className="doc-op-receipt">{receiptSummary(receipts[op.jobId])}</span>}
      </li>)}</ul>
    </section>}
    <div className="split doc-split">{master}{detailPane}</div>
    <ImportDrawer open={importOpen} onOpen={() => setImportOpen(true)} onClose={() => setImportOpen(false)} status={status} prefill={prefill}
      onImportSubmitted={importSubmitted} imported={imported}/>
    {detail && <>
      <EditDetailsDialog document={detail} open={editing} onClose={() => setEditing(false)} track={track}/>
      <DeactivateDialog document={detail} open={deactivating} onClose={() => setDeactivating(false)} track={track}/>
      <DeleteDocumentDialog document={detail} versions={versions ?? []} snapshots={snapshots} open={deleting} onClose={() => setDeleting(false)} track={track}
        onDeactivateInstead={() => { setDeleting(false); setDeactivating(true); }}/>
    </>}
  </div>;
}
