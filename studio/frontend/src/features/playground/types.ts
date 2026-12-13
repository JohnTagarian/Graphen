/* Saved query shapes as served by GET /queries and GET /queries/{id} (QueryExecution wrapping the SDK RetrievalResult). */
export type Source = {occurrence_id: string; document_id: string; version: string; input_index: number; source: Record<string, unknown>};
export type Match = {query?: string; tool?: string; rank?: number; score: number; score_kind?: string};
/** Entity mention hydrated by the SDK (graphen_sdk/retrieval/documents.py). Every field may be null in older saved results. */
export type Entity = {name?: string | null; type?: string | null; evidence_quote?: string | null};
/** Extracted assertion (fact) hydrated by the SDK for a retrieved chunk. */
export type Assertion = {
  assertion_id?: string | null; head?: string | null; head_type?: string | null; relation?: string | null;
  relation_description?: string | null; tail?: string | null; tail_type?: string | null; evidence_quote?: string | null; triple_text?: string | null;
};
export type Chunk = {chunk_id: string; text: string; rank: number; sources: Source[]; matches?: Match[]; entities?: Entity[]; assertions?: Assertion[]};
export type RunResult = {question: string; status: string; tool: string; output: string; answer?: string | null; chunks: Chunk[]; agent?: string; trace?: Record<string, unknown>};
export type Run = {id: string; job_id: string; config_generation: string; snapshot_id: string; elapsed_ms: number; created_at?: string; result: RunResult};
export type EvidenceView = {text: string; source: Source; upload_id: string | null; page_number: number | null; source_start: number | null; source_end: number | null};
export type Snapshot = {snapshot_id: string; versions: Record<string, string>; label?: string | null};

export type Tool = 'graph' | 'vector';
export type Output = 'answer' | 'chunks';
/** Body of POST /queries (unchanged since Sprint 2). */
export type QueryRequest = {question: string; tool: Tool; output: Output; top_k: number; snapshot_id: string | null};
/** The execution submitted from this page; `runId` is set once the job saved its result. */
export type Submitted = QueryRequest & {jobId: string; state?: string; runId?: string};
export type EvidenceTab = 'chunks' | 'facts' | 'sources';
