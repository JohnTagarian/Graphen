/* API shapes for Graph Explorer (Sprint 4 design D3, Contracts section). */

export type Count = {name: string; count: number};

/** An entity as returned by `GET /graph/overview` (top_entities) and `GET /graph/subgraph` (nodes).
 * `id` is the hex identity of (name, type); `mentions` counts distinct selected chunks; `documents` is a count. */
export type EntitySummary = {id: string; name: string; type: string; degree: number; mentions: number; documents: number};

/** Bridges list the document ids they appear in (overview `top_entities` give a count instead). */
export type Bridge = {id: string; name: string; type: string; documents: string[]; degree: number};

export type DocumentContribution = {
  document_id: string; version: string; title?: string | null;
  chunks: number; entities: number; assertions: number;
};

export type GraphOverview = {
  top_entities: EntitySummary[];
  bridges: Bridge[];
  documents: DocumentContribution[];
  isolated_entities: number;
  entity_types: Count[];
  relations: Count[];
};

/** One (source, relation, target) edge; `evidence` holds up to 3 deduplicated quotes without source locations. */
export type SubgraphEdge = {id: string; source: string; target: string; relation: string; count: number; evidence: string[]};

export type Subgraph = {nodes: EntitySummary[]; edges: SubgraphEdge[]; truncated: boolean};

/** `GET /snapshots` item: the corpus snapshot record plus its optional Studio label. */
export type Snapshot = {snapshot_id: string; label?: string | null; versions?: Record<string, string>};

/** One assertion occurrence from the existing `GET /graph/explore` endpoint (used for evidence with chunk locations). */
export type Occurrence = {
  head: string; head_type: string; relation: string; tail: string; tail_type: string;
  evidence_quote?: string | null; document_id: string; version: string; input_index: number;
};
export type ExploreResult = {
  items: {name: string; type: string}[];
  total: number;
  focus: {name: string; type: string} | null;
  edges: Occurrence[];
  edge_total: number;
};

export type Selection = {kind: 'node'; id: string} | {kind: 'edge'; id: string};
export type ColorMode = 'type' | 'community';
export type EntityRef = {name: string; type: string; id?: string};
