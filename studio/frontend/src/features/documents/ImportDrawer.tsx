import {useEffect, useId, useRef, useState} from 'react';
import {api, submit, type Job} from '../../api';
import {JobView, describeError} from '../../JobView';
import type {Status} from '../../App';
import {ConfirmDialog, Dialog, EmptyState, RelativeTime, Tabs} from '../../ui';
import {ImportForm, type ImportTarget} from './ImportForm';
import {errorCode, type Chunk, type Manifest, type Preview} from './shared';

const PAGE = 50;
type Upload = {upload_id: string, name: string, size: number};

/** Remove the reopened-preview marker so the next visit starts a fresh import. */
export function clearPreparationParam() {
  const url = new URL(location.href);
  if (!url.searchParams.has('preparation')) return;
  url.searchParams.delete('preparation');
  history.replaceState(null, '', url);
}
const formatBytes = (size: number) => size < 1024 ? `${size.toLocaleString('en')} bytes` : size < 1048576 ? `${(size / 1024).toFixed(1)} KiB` : `${(size / 1048576).toFixed(1)} MiB`;

/** Import drawer: upload → prepare preview → review chunks → import, plus the saved preview catalogue.
 *  State lives here (always mounted) so closing the drawer keeps the work; the parent remounts it after a successful import. */
export function ImportDrawer({open, onOpen, onClose, status, prefill, onImportSubmitted, imported}: {
  open: boolean, onOpen: () => void, onClose: () => void, status?: Status, prefill?: ImportTarget,
  onImportSubmitted: (jobId: string, target: ImportTarget, manifestId: string) => void,
  /** Preview IDs whose import completed: if one is loaded, the wizard starts over. */
  imported?: string[],
}) {
  const titleId = useId();
  const [tab, setTab] = useState<'new' | 'saved'>('new');
  const [previews, setPreviews] = useState<Preview[]>(), [previewOffset, setPreviewOffset] = useState(0), [previewRefresh, setPreviewRefresh] = useState(0), [previewError, setPreviewError] = useState('');
  const [file, setFile] = useState<File>(), [upload, setUpload] = useState<Upload>(), [size, setSize] = useState(1200), [overlap, setOverlap] = useState(150);
  const [prepareJob, setPrepareJob] = useState(''), [manifest, setManifest] = useState<Manifest>(), [chunks, setChunks] = useState<Chunk[]>([]), [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [removing, setRemoving] = useState<Preview>(), [removeBusy, setRemoveBusy] = useState(false), [removeError, setRemoveError] = useState('');
  const loadToken = useRef(0);
  const handled = useRef(new Set<string>());

  useEffect(() => {
    if (!open) return;
    let active = true;
    setPreviewError('');
    api.request<{items?: Preview[]}>(`/preparations?limit=${PAGE}&offset=${previewOffset}`)
      .then(value => { if (active) setPreviews(Array.isArray(value?.items) ? value.items : []); })
      .catch(cause => { if (active) setPreviewError(describeError(cause)); });
    return () => { active = false; };
  }, [open, previewOffset, previewRefresh]);

  useEffect(() => {
    const id = new URLSearchParams(location.search).get('preparation');
    if (id) { onOpen(); void reopen(id).catch(cause => setError(describeError(cause))); }
    return () => { loadToken.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function reset() { setUpload(undefined); setManifest(undefined); setChunks([]); setPrepareJob(''); setOffset(0); }
  function clearLocation() { loadToken.current++; clearPreparationParam(); }
  useEffect(() => {
    const id = manifest?.manifest_id ?? new URLSearchParams(location.search).get('preparation');
    if (id && imported?.includes(id)) { clearLocation(); reset(); setFile(undefined); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imported]);

  async function reopen(id: string) {
    const token = ++loadToken.current;
    setError(''); setManifest(undefined); setChunks([]); setPrepareJob(''); setTab('new');
    const [value, page] = await Promise.all([api.request<Manifest>('/preparations/' + encodeURIComponent(id)), api.request<{items: Chunk[]}>('/preparations/' + encodeURIComponent(id) + `/chunks?limit=${PAGE}&offset=0`)]);
    if (token !== loadToken.current) return;
    setUpload(previous => ({upload_id: value.upload_id, name: value.name ?? previous?.name ?? 'Saved original', size: value.size ?? previous?.size ?? 0}));
    setSize(value.config.chunk_size); setOverlap(value.config.overlap); setManifest(value); setChunks(page.items ?? []); setOffset(0);
    const url = new URL(location.href); url.searchParams.set('preparation', id); history.replaceState(null, '', url);
  }
  async function uploadFile() {
    if (!file) return;
    setBusy(true); setError('');
    try {
      const form = new FormData(); form.append('file', file);
      setUpload(await api.request<Upload>('/uploads', {method: 'POST', body: form}));
      setManifest(undefined); setChunks([]); setPrepareJob('');
    } catch (cause) { setError(describeError(cause)); } finally { setBusy(false); }
  }
  async function prepare() {
    if (!upload) return;
    setBusy(true); setError('');
    try {
      const ref = await submit<{job_id: string}>('/uploads/' + upload.upload_id + '/prepare', {chunk_size: size, overlap});
      setPrepareJob(ref.job_id); setManifest(undefined); setChunks([]);
    } catch (cause) { setError(describeError(cause)); } finally { setBusy(false); }
  }
  async function page(id: string, next: number) {
    const token = loadToken.current;
    const value = await api.request<{items: Chunk[]}>('/preparations/' + encodeURIComponent(id) + `/chunks?limit=${PAGE}&offset=${next}`);
    if (token === loadToken.current) { setChunks(value.items ?? []); setOffset(next); }
  }
  function prepared(job: Job) {
    if (job.state !== 'completed' || job.result_ref?.kind !== 'preparation' || handled.current.has(job.id)) return;
    handled.current.add(job.id);
    void reopen(job.result_ref.id).then(() => setPreviewRefresh(value => value + 1)).catch(cause => setError(describeError(cause)));
  }
  async function removePreview() {
    if (!removing) return;
    setRemoveBusy(true); setRemoveError('');
    const removed = () => {
      if (manifest?.manifest_id === removing.manifest_id) { clearLocation(); reset(); }
      sessionStorage.removeItem('graphen:import-draft:' + removing.manifest_id);
      setRemoving(undefined); setPreviewRefresh(value => value + 1);
    };
    try {
      await api.request<void>('/preparations/' + encodeURIComponent(removing.manifest_id), {method: 'DELETE'});
      removed();
    } catch (cause) {
      const code = errorCode(cause);
      if (code === 'NOT_FOUND') removed(); // already gone: the list was stale
      else setRemoveError(code === 'PREPARATION_IN_USE'
        ? 'This preview is still in use: an imported document version was made from it, or a queued or running job needs it. Delete that version or wait for the job, then try again.'
        : describeError(cause));
    } finally { setRemoveBusy(false); }
  }

  const ready = status?.setup_state === 'ready' && !!status.active_generation;
  const steps = [
    {title: 'Upload original', reached: true, done: !!upload},
    {title: 'Prepare preview', reached: !!upload, done: !!manifest, hint: 'Upload a file first.'},
    {title: 'Saved chunk preview', reached: !!manifest, done: !!manifest, hint: 'Prepare a preview to see the exact chunks. Previews make no model requests.'},
    {title: 'Import', reached: !!manifest, done: false, hint: 'Review the chunks, then choose the document ID and version.'},
  ];
  const current = steps.findIndex(step => step.reached && !step.done);
  // A render helper, not a component: a component declared here would remount the form on every render.
  function step(index: number, children?: React.ReactNode) {
    const item = steps[index];
    return <li key={index} className="doc-step" data-state={!item.reached ? 'todo' : item.done && index !== current ? 'done' : 'current'} aria-current={index === current ? 'step' : undefined}>
      {item.reached ? <h3>{item.title}</h3> : <span className="doc-step-title">{item.title}</span>}
      {item.reached ? children : <p className="field-hint">{item.hint}</p>}
    </li>;
  }
  const previewCount = previews && previewOffset === 0 && previews.length < PAGE ? previews.length : undefined;

  return <>
    <Dialog open={open} onClose={onClose} labelledBy={titleId} className="drawer doc-drawer">
      <header className="drawer-header">
        <h2 id={titleId}>{prefill?.document_id ? <>Import new version of <code>{prefill.document_id}</code></> : 'Import document'}</h2>
        <span className="spacer"/>
        <button type="button" className="icon-btn ghost" aria-label="Close import" onClick={onClose}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </header>
      <div className="drawer-body doc-drawer-body">
        <Tabs label="Import" selected={tab} onSelect={value => setTab(value as 'new' | 'saved')}
          tabs={[{id: 'new', label: 'New import'}, {id: 'saved', label: 'Saved previews', count: previewCount}]}>
          {tab === 'new' ? <ol className="doc-steps">
            {step(0, <>
              <p className="field-hint">UTF-8 TXT or Markdown, or a text PDF. Up to 20 MiB; PDF up to 200 pages. Scanned or encrypted PDFs are unsupported.</p>
              <div className="doc-upload-row">
                <label>Document file<input type="file" accept=".txt,.md,.pdf" onChange={event => { clearLocation(); setFile(event.target.files?.[0]); reset(); }}/></label>
                <button type="button" className={upload ? undefined : 'primary'} disabled={busy || !file} onClick={() => void uploadFile()}>Upload file</button>
              </div>
              {upload && <p className="doc-upload-meta"><strong>{upload.name}</strong><span>{formatBytes(upload.size)}</span>
                <a href={'/api/v1/uploads/' + upload.upload_id + '/original'} download>Download original</a></p>}
            </>)}
            {step(1, <>
              <div className="row">
                <label>Chunk size (code points)<input type="number" min={200} max={4000} value={size} onChange={event => setSize(Number(event.target.value))}/></label>
                <label>Overlap (code points)<input type="number" min={0} max={Math.min(500, size - 1)} value={overlap} onChange={event => setOverlap(Number(event.target.value))}/></label>
                <button type="button" className={manifest ? undefined : 'primary'} disabled={busy} onClick={() => void prepare()}>Prepare preview</button>
              </div>
              {prepareJob && <JobView key={prepareJob} jobId={prepareJob} onUpdate={prepared}/>}
            </>)}
            {step(2, manifest && <>
              <p className="doc-preview-meta">{manifest.chunk_count.toLocaleString('en')} chunks · {manifest.parser_version} · {manifest.chunker_version} · <code title="Preview ID">{manifest.manifest_id}</code></p>
              {manifest.warnings.map(warning => <p key={warning.id} role="alert">{warning.page_number ? `Page ${warning.page_number}: ` : ''}{warning.message}</p>)}
              <ol className="doc-chunks" aria-label="Chunks">{chunks.map(chunk => <li key={chunk.input_index}>
                <span className="doc-chunk-meta">Chunk {chunk.input_index} · {chunk.page_number ? `Page ${chunk.page_number}` : 'Text'} · [{chunk.source_start}, {chunk.source_end})</span>
                <pre>{chunk.text}</pre>
              </li>)}</ol>
              {manifest.chunk_count > PAGE && <div className="cluster">
                <button type="button" className="sm" disabled={offset === 0} onClick={() => void page(manifest.manifest_id, Math.max(0, offset - PAGE)).catch(cause => setError(describeError(cause)))}>Previous chunks</button>
                <span className="muted small">{offset + 1}–{Math.min(offset + PAGE, manifest.chunk_count)} of {manifest.chunk_count.toLocaleString('en')}</span>
                <button type="button" className="sm" disabled={offset + PAGE >= manifest.chunk_count} onClick={() => void page(manifest.manifest_id, offset + PAGE).catch(cause => setError(describeError(cause)))}>Next chunks</button>
              </div>}
            </>)}
            {step(3, manifest && (ready
              ? <ImportForm key={manifest.manifest_id} manifest={manifest} generation={status!.active_generation!} prefill={prefill} onSubmitted={(jobId, target) => onImportSubmitted(jobId, target, manifest.manifest_id)}/>
              : <p className="notice"><span><strong>Setup required.</strong> Previews work without a model, but importing needs an initialized workspace.</span> <a href="#Setup">Open setup</a></p>))}
            {error && <li className="doc-step-error"><p role="alert">{error}</p></li>}
          </ol> : <div className="stack">
            <p className="muted">Reopen a prepared original to retry an import or import it as another version. Uploading the same file again creates a different original.</p>
            {previewError && <p role="alert">{previewError}</p>}
            {previews && previews.length === 0 && previewOffset === 0 ? <EmptyState title="No saved previews">Prepared previews appear here after step 2.</EmptyState> :
              <div className="table-scroll"><table aria-label="Saved previews">
                <thead><tr><th scope="col">File</th><th scope="col" className="num">Chunks</th><th scope="col">Prepared</th><th scope="col"><span className="doc-sr">Actions</span></th></tr></thead>
                <tbody>{(previews ?? []).map(preview => {
                  const short = preview.manifest_id.slice(0, 12);
                  return <tr key={preview.manifest_id} aria-selected={manifest?.manifest_id === preview.manifest_id || undefined}>
                    <th scope="row"><span className="doc-file-name">{preview.name}</span><span className="cell-sub">{short}</span></th>
                    <td className="num">{preview.chunk_count.toLocaleString('en')}</td>
                    <td><RelativeTime value={preview.created_at}/></td>
                    <td className="actions"><span className="cluster doc-row-actions">
                      <button type="button" className="sm" aria-label={`Reopen ${preview.name} · ${short}`} onClick={() => void reopen(preview.manifest_id).catch(cause => setError(describeError(cause)))}>Reopen</button>
                      <button type="button" className="sm danger-outline" aria-label={`Delete preview ${preview.name} · ${short}`} onClick={() => { setRemoveError(''); setRemoving(preview); }}>Delete</button>
                    </span></td>
                  </tr>;
                })}</tbody>
              </table></div>}
            <div className="cluster">
              <button type="button" className="sm" disabled={previewOffset === 0} onClick={() => setPreviewOffset(Math.max(0, previewOffset - PAGE))}>Previous previews</button>
              <button type="button" className="sm" disabled={(previews?.length ?? 0) < PAGE} onClick={() => setPreviewOffset(previewOffset + PAGE)}>Next previews</button>
            </div>
          </div>}
        </Tabs>
      </div>
    </Dialog>
    <ConfirmDialog open={!!removing} tone="danger" title="Delete saved preview?" confirmLabel="Delete preview" busy={removeBusy} error={removeError}
      onCancel={() => setRemoving(undefined)} onConfirm={() => void removePreview()}>
      {removing && <>
        <p>This removes the prepared chunks of <strong>{removing.name}</strong> ({removing.chunk_count.toLocaleString('en')} chunks) and, when nothing else uses it, the uploaded original.</p>
        <p className="muted">A preview that an imported version was made from, or that a queued job needs, cannot be deleted.</p>
      </>}
    </ConfirmDialog>
  </>;
}
