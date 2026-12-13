import {api} from '../../api';
import type {Assertion, Chunk, Match, Source} from './types';

export const PAGE = 50;
export const MAX_QUESTION = 20000;

export const toolLabel = (tool: string) => tool === 'vector' ? 'Vector' : tool === 'graph' ? 'Graph' : tool;
export const outputLabel = (output: string) => output === 'chunks' ? 'Chunks' : output === 'answer' ? 'Answer' : output;
export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
export const clip = (value: string, size: number) => {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > size ? text.slice(0, size - 1) + '…' : text;
};
export const occurrenceLabel = (source: Source) => `${source.document_id} · ${source.version} · input ${source.input_index}`;
/** Deep link into Document Inspector at the chunk's input index. */
export const inspectHref = (source: Pick<Source, 'document_id' | 'version' | 'input_index'>) =>
  '#Inspector?' + new URLSearchParams({document_id: source.document_id, version: source.version, index: String(source.input_index)});

export const formatScore = (match: Match) =>
  Math.abs(match.score) >= 0.01 || match.score === 0 ? match.score.toFixed(3) : match.score.toPrecision(2);
export const scoreTitle = (match: Match) =>
  match.score_kind === 'ppr' ? 'Personalized PageRank score' : match.score_kind === 'cosine' ? 'Cosine similarity' : 'Retrieval score';

/**
 * DELETE /queries/{run_id} answers 204 No Content. `api.request` always parses JSON, so an empty successful body
 * surfaces as a SyntaxError; HTTP failures surface as ApiError and network failures as TypeError (both rethrown).
 */
export async function deleteSavedRun(runId: string) {
  try {
    await api.request<unknown>('/queries/' + encodeURIComponent(runId), {method: 'DELETE'});
  } catch (error) {
    if (error instanceof SyntaxError) return;
    throw error;
  }
}

export type Fact = Assertion & {key: string; chunk: Chunk};
/** Distinct extracted facts across the ranked chunks; a fact keeps its best-ranked chunk. */
export function distinctFacts(chunks: Chunk[]): Fact[] {
  const seen = new Map<string, Fact>();
  for (const chunk of chunks) for (const assertion of chunk.assertions ?? []) {
    const key = assertion.assertion_id || assertion.triple_text || [assertion.head, assertion.relation, assertion.tail, assertion.evidence_quote].join('\u0000');
    if (!seen.has(key)) seen.set(key, {...assertion, key, chunk});
  }
  return [...seen.values()];
}

export type SourceVersion = {key: string; document_id: string; version: string; name?: string; chunks: Chunk[]; first: Source; occurrences: number};
/** Distinct document versions that supplied the ranked chunks, in rank order of first use. */
export function distinctSources(chunks: Chunk[]): SourceVersion[] {
  const seen = new Map<string, SourceVersion>();
  for (const chunk of chunks) for (const source of chunk.sources) {
    const key = source.document_id + '\u0000' + source.version;
    let entry = seen.get(key);
    if (!entry) {
      const name = typeof source.source.original_name === 'string' ? source.source.original_name : undefined;
      entry = {key, document_id: source.document_id, version: source.version, name, chunks: [], first: source, occurrences: 0};
      seen.set(key, entry);
    }
    entry.occurrences++;
    if (source.input_index < entry.first.input_index) entry.first = source;
    if (!entry.chunks.includes(chunk)) entry.chunks.push(chunk);
  }
  return [...seen.values()];
}
