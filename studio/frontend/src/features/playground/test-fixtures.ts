/* Test data shaped like GET /queries/{id} (QueryExecution + SDK RetrievalResult). Used only by *.test.tsx. */
import type {Chunk, Run, RunResult, Source} from './types';

export const source = (document_id: string, version: string, input_index: number, extra: Record<string, unknown> = {}): Source =>
  ({occurrence_id: `${document_id}-${version}-${input_index}`, document_id, version, input_index, source: extra});

export const chunkA: Chunk = {
  chunk_id: 'chunk-a', rank: 1, text: 'Pump P7 uses stainless steel housings.',
  sources: [source('pump', 'v1', 0, {original_name: 'pump-v1.pdf'})],
  matches: [{query: 'Q', tool: 'graph', rank: 1, score: 0.8312, score_kind: 'cosine'}],
  entities: [{name: 'Pump P7', type: 'Equipment', evidence_quote: 'Pump P7'}, {name: 'Stainless steel', type: 'Material', evidence_quote: 'stainless steel'}],
  assertions: [{assertion_id: 'fact-1', head: 'Pump P7', head_type: 'Equipment', relation: 'USES_MATERIAL', tail: 'Stainless steel', tail_type: 'Material', evidence_quote: 'Pump P7 uses stainless steel housings.'}],
};
export const chunkB: Chunk = {
  chunk_id: 'chunk-b', rank: 2, text: 'Maintenance happens every 90 days.',
  sources: [source('manual', 'v3', 4), source('manual', 'v3', 9)],
  matches: [{query: 'Q', tool: 'graph', rank: 2, score: 0.0042, score_kind: 'ppr'}],
  entities: [],
  assertions: [
    {assertion_id: 'fact-2', head: 'Pump P7', relation: 'REQUIRES_SERVICE_EVERY', tail: '90 days', evidence_quote: 'every 90 days'},
    {assertion_id: 'fact-1', head: 'Pump P7', relation: 'USES_MATERIAL', tail: 'Stainless steel', evidence_quote: 'duplicate of fact-1'},
  ],
};

export function makeRun(id: string, question: string, result: Partial<RunResult> = {}, extra: Partial<Run> = {}): Run {
  return {
    id, job_id: 'job-' + id, config_generation: 'generation-1', snapshot_id: 'snapshot-' + id, elapsed_ms: 1234,
    created_at: '2026-12-12T10:00:00Z', ...extra,
    result: {question, status: 'ok', tool: 'graph', output: 'answer', answer: 'Steel housings [chunk-a].', chunks: [chunkA, chunkB], ...result},
  };
}
