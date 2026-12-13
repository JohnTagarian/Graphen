/* Documents feature: shared types, request helpers and the snapshot catalogue used for blast-radius previews.
   Contracts: docs/architecture/graphen-studio/sprint-04/design.md (D2, Contracts). */
import {useEffect, useState} from 'react';
import {api} from '../../api';

export type Manifest = {name?: string, size?: number, manifest_id: string, upload_id: string, parser_version: string, chunker_version: string, chunk_count: number, warnings: {id: string, code: string, page_number?: number, message: string}[], config: {chunk_size: number, overlap: number}};
export type Chunk = {input_index: number, text: string, page_number: number | null, source_start: number, source_end: number};
export type Preview = {manifest_id: string, upload_id: string, name: string, size: number, chunk_count: number, created_at: string};
export type DocumentSummary = {document_id: string, current_version: string | null, title?: string | null, description?: string | null, tags?: string[] | null, version_count?: number | null, updated_at?: string | null};
export type VersionRecord = {document_id: string, version: string, status: string, manifest_id?: string, source?: Record<string, unknown>, outcomes?: unknown[], created_at?: string | null};
export type Snapshot = {snapshot_id: string, versions: Record<string, string>, label?: string | null, created_at?: string | null, observed_at?: string | null};
export type JobRef = {job_id: string};
/** Saved by a completed `delete` job; read from GET /jobs/{id}/result. */
export type DeletionReceipt = {document_id: string, versions: string[], document_deleted: boolean, removed_snapshot_ids: string[], removed_chunks: number, removed_assertions: number, removed_entities: number};

export const displayTitle = (document: Pick<DocumentSummary, 'document_id' | 'title'>) => document.title?.trim() || document.document_id;
export const plural = (count: number, one: string, many = one + 's') => `${count.toLocaleString('en')} ${count === 1 ? one : many}`;

/** Next free version label, following the scheme the document already uses: the numeric suffix of the most used
    prefix is incremented and keeps its zero padding (v2 → v3, v9 → v10, 001 → 002, 2026-10 → 2026-11).
    No versions → "v1"; labels without a numeric suffix → the next free "vN". Never returns an existing label. */
export function suggestNextVersion(versions: string[]): string {
  const taken = new Set(versions);
  if (!versions.length) return 'v1';
  const groups = new Map<string, {count: number, max: number, width: number}>();
  for (const version of versions) {
    const match = /^(.*?)(\d+)$/.exec(version);
    if (!match) continue;
    const [, prefix, digits] = match;
    const group = groups.get(prefix) ?? {count: 0, max: -1, width: 1};
    group.count += 1;
    if (Number(digits) > group.max) { group.max = Number(digits); group.width = digits.length; }
    groups.set(prefix, group);
  }
  let best: [string, {count: number, max: number, width: number}] | undefined;
  for (const entry of groups) if (!best || entry[1].count > best[1].count || (entry[1].count === best[1].count && entry[1].max > best[1].max)) best = entry;
  if (best) {
    const [prefix, group] = best;
    for (let n = group.max + 1; ; n++) {
      const candidate = prefix + String(n).padStart(group.width, '0');
      if (!taken.has(candidate)) return candidate;
    }
  }
  for (let n = versions.length + 1; ; n++) if (!taken.has('v' + n)) return 'v' + n;
}

export const errorCode = (error: unknown) => (error && typeof error === 'object' && 'code' in error ? String((error as {code: unknown}).code) : '');

const SNAPSHOT_PAGE = 100, SNAPSHOT_PAGES = 10;
/** Every saved snapshot (up to 1,000) so delete confirmations can name the snapshots they remove. */
export function useSnapshots(revision: number, enabled: boolean) {
  const [state, setState] = useState<{items: Snapshot[], loading: boolean, error: string, truncated: boolean}>({items: [], loading: enabled, error: '', truncated: false});
  useEffect(() => {
    if (!enabled) { setState({items: [], loading: false, error: '', truncated: false}); return; }
    let active = true;
    setState(previous => ({...previous, loading: true, error: ''}));
    (async () => {
      const items: Snapshot[] = [];
      for (let page = 0; page < SNAPSHOT_PAGES; page++) {
        const value = await api.request<{items?: Snapshot[]}>(`/snapshots?limit=${SNAPSHOT_PAGE}&offset=${page * SNAPSHOT_PAGE}`);
        const batch = Array.isArray(value?.items) ? value.items : [];
        items.push(...batch);
        if (batch.length < SNAPSHOT_PAGE) return {items, truncated: false};
      }
      return {items, truncated: true};
    })().then(value => { if (active) setState({...value, loading: false, error: ''}); })
      .catch(error => { if (active) setState({items: [], loading: false, error: error instanceof Error ? error.message : String(error), truncated: false}); });
    return () => { active = false; };
  }, [revision, enabled]);
  return state;
}

export const snapshotName = (snapshot: Snapshot) => snapshot.label?.trim() || snapshot.snapshot_id.slice(0, 12) + '…';
export const snapshotCreated = (snapshot: Snapshot) => snapshot.created_at ?? snapshot.observed_at ?? null;

/** A write the Documents page submitted; its job is shown in the operations strip until dismissed. */
export type Operation = {
  jobId: string, label: string, document_id: string, version?: string | null, manifest_id?: string,
  kind: 'import' | 'activate' | 'deactivate' | 'delete-version' | 'delete-document' | 'metadata' | 'snapshot',
};
export type Track = (operation: Operation) => void;
export type SnapshotState = ReturnType<typeof useSnapshots>;

export function receiptSummary(receipt: DeletionReceipt): string {
  const versions = Array.isArray(receipt.versions) ? receipt.versions : [];
  return `Removed ${versions.length ? versions.join(', ') : 'no versions'}${receipt.document_deleted ? ' and the document' : ''}: `
    + [plural(receipt.removed_snapshot_ids?.length ?? 0, 'snapshot'), plural(receipt.removed_chunks ?? 0, 'chunk'), plural(receipt.removed_assertions ?? 0, 'fact'), plural(receipt.removed_entities ?? 0, 'entity', 'entities')].join(', ') + '.';
}

/** YYYY-MM-DD of a timestamp (default: now) in the viewer's time zone. Slicing an ISO string would give the UTC date,
    which is the previous day for most of the morning east of UTC. */
export function localDay(value?: string | null): string {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return (value ?? '').slice(0, 10);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
