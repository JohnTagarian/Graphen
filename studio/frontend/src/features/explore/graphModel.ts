/* Pure graph logic for Graph Explorer: API data → Graphology graph, visual scales, client-side merge,
   Louvain communities and text summaries. No DOM and no WebGL, so everything here is unit-tested. */
import {MultiDirectedGraph, UndirectedGraph} from 'graphology';
import louvain from 'graphology-communities-louvain';
import type {ColorMode, Count, EntitySummary, Subgraph} from './types';

export type NodeAttrs = {
  x: number; y: number; size: number; color: string; label: string;
  name: string; entityType: string; degree: number; mentions: number; documents: number;
  community?: number;
  /** Pinned by the user (drag). ForceAtlas2 reads `fixed` and leaves the node in place. */
  fixed?: boolean;
};
export type EdgeAttrs = {relation: string; count: number; evidence: string[]; label: string; size: number; color: string};
export type ExplorerGraph = MultiDirectedGraph<NodeAttrs, EdgeAttrs>;

/* ---------- Visual scales ---------- */
/** Fixed categorical palette (Tableau 10 family): distinct hues, readable on white. Graph-only colours. */
export const PALETTE = ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#a0cbe8'] as const;
export const OTHER_COLOR = '#b4bcc8';
export const EDGE_COLOR = '#cbd3df';
export const MIN_NODE_SIZE = 4;
export const MAX_NODE_SIZE = 16;

/** Radius by degree on a square-root scale (area grows linearly with degree), clamped to [min, max]. */
export function sizeForDegree(degree: number, maxDegree: number, min = MIN_NODE_SIZE, max = MAX_NODE_SIZE): number {
  const top = Math.max(1, maxDegree);
  const ratio = Math.sqrt(Math.max(0, Math.min(degree, top)) / top);
  return min + (max - min) * ratio;
}

export function edgeSizeForCount(count: number): number {
  return 1 + Math.min(2.5, Math.log2(Math.max(1, count)));
}

/** Order types by corpus frequency (when known), then by frequency on the canvas, then by name. */
export function rankTypes(counts: Count[] | undefined, graph?: ExplorerGraph): string[] {
  const ranked = [...(counts ?? [])].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).map(count => count.name);
  if (graph) {
    const local = new Map<string, number>();
    graph.forEachNode((_, attrs) => local.set(attrs.entityType, (local.get(attrs.entityType) ?? 0) + 1));
    const known = new Set(ranked);
    ranked.push(...[...local].filter(([name]) => !known.has(name)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name));
  }
  return ranked;
}

/** The first PALETTE.length types get a hue; the rest share "other". Stable for a given ranking. */
export function typeColorMap(rankedTypes: string[]): Map<string, string> {
  const map = new Map<string, string>();
  rankedTypes.slice(0, PALETTE.length).forEach((type, index) => map.set(type, PALETTE[index]));
  return map;
}
export const colorForType = (map: Map<string, string>, type: string) => map.get(type) ?? OTHER_COLOR;

/* ---------- Data → graph ---------- */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function nodeAttrs(entity: EntitySummary, x: number, y: number): NodeAttrs {
  return {
    x, y, size: MIN_NODE_SIZE, color: OTHER_COLOR, label: entity.name,
    name: entity.name, entityType: entity.type, degree: entity.degree ?? 0, mentions: entity.mentions ?? 0, documents: entity.documents ?? 0,
  };
}
function edgeAttrs(edge: Subgraph['edges'][number]): EdgeAttrs {
  const count = Math.max(1, edge.count ?? 1);
  return {
    relation: edge.relation, count, evidence: edge.evidence ?? [],
    label: count > 1 ? `${edge.relation} ×${count}` : edge.relation,
    size: edgeSizeForCount(count), color: EDGE_COLOR,
  };
}

/** Seed positions on a sunflower spiral, most connected first, so ForceAtlas2 starts untangled and deterministic. */
export function seedSpiral(graph: ExplorerGraph, spacing = 10) {
  const order = graph.nodes().sort((a, b) => graph.getNodeAttribute(b, 'degree') - graph.getNodeAttribute(a, 'degree') || a.localeCompare(b));
  order.forEach((node, index) => {
    const radius = spacing * Math.sqrt(index + 0.5);
    graph.mergeNodeAttributes(node, {x: radius * Math.cos(index * GOLDEN_ANGLE), y: radius * Math.sin(index * GOLDEN_ANGLE)});
  });
}

/** Convert a subgraph response into a multigraph: one edge per (source, relation, target), parallel relations kept. */
export function buildGraph(subgraph: Subgraph): ExplorerGraph {
  const graph: ExplorerGraph = new MultiDirectedGraph<NodeAttrs, EdgeAttrs>();
  for (const node of subgraph.nodes) if (!graph.hasNode(node.id)) graph.addNode(node.id, nodeAttrs(node, 0, 0));
  for (const edge of subgraph.edges) {
    if (graph.hasEdge(edge.id) || !graph.hasNode(edge.source) || !graph.hasNode(edge.target)) continue;
    graph.addDirectedEdgeWithKey(edge.id, edge.source, edge.target, edgeAttrs(edge));
  }
  seedSpiral(graph);
  applySizes(graph);
  return graph;
}

// Bulk updates deliberately pass no `attributes` hint: with a hint, Sigma 4 repaints every node with
// skipIndexation, which throws ("node … can't be repaint") for nodes merged by expand but not yet indexed.
export function applySizes(graph: ExplorerGraph) {
  let max = 1;
  graph.forEachNode((_, attrs) => { max = Math.max(max, attrs.degree); });
  graph.updateEachNodeAttributes((_, attrs) => ({...attrs, size: sizeForDegree(attrs.degree, max)}));
}

function extent(graph: ExplorerGraph) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  graph.forEachNode((_, {x, y}) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); });
  if (!Number.isFinite(minX)) return {minX: 0, maxX: 0, minY: 0, maxY: 0, span: 10};
  return {minX, maxX, minY, maxY, span: Math.max(10, maxX - minX, maxY - minY)};
}

/**
 * Merge a subgraph (an expansion or a newly loaded entity) into the canvas graph without duplicates.
 * Existing nodes keep their position and pin; their metrics are refreshed. New nodes are seeded around
 * the anchor, else around an already placed neighbour, else beside the current drawing.
 */
export function mergeSubgraph(graph: ExplorerGraph, subgraph: Subgraph, anchor?: string): {nodes: string[]; edges: string[]} {
  const added = {nodes: [] as string[], edges: [] as string[]};
  const box = extent(graph);
  const fresh = subgraph.nodes.filter(node => !graph.hasNode(node.id));
  const freshIds = new Set(fresh.map(node => node.id));
  const ring = Math.max(6, box.span * 0.08) + Math.sqrt(fresh.length) * 2;
  const outside = {x: box.maxX + box.span * 0.25 + ring, y: (box.minY + box.maxY) / 2};
  const reference = (id: string) => {
    if (anchor && graph.hasNode(anchor)) return graph.getNodeAttributes(anchor);
    for (const edge of subgraph.edges) {
      const other = edge.source === id ? edge.target : edge.target === id ? edge.source : null;
      if (other && !freshIds.has(other) && graph.hasNode(other)) return graph.getNodeAttributes(other);
    }
    return outside;
  };
  for (const node of subgraph.nodes) {
    if (graph.hasNode(node.id)) {
      graph.mergeNodeAttributes(node.id, {degree: node.degree ?? 0, mentions: node.mentions ?? 0, documents: node.documents ?? 0});
      continue;
    }
    const index = added.nodes.length;
    const {x, y} = reference(node.id);
    const radius = ring * (0.6 + 0.4 * Math.sqrt((index + 1) / Math.max(1, fresh.length)));
    graph.addNode(node.id, nodeAttrs(node, x + radius * Math.cos(index * GOLDEN_ANGLE), y + radius * Math.sin(index * GOLDEN_ANGLE)));
    added.nodes.push(node.id);
  }
  for (const edge of subgraph.edges) {
    if (graph.hasEdge(edge.id) || !graph.hasNode(edge.source) || !graph.hasNode(edge.target)) continue;
    graph.addDirectedEdgeWithKey(edge.id, edge.source, edge.target, edgeAttrs(edge));
    added.edges.push(edge.id);
  }
  applySizes(graph);
  return added;
}

/* ---------- Communities ---------- */
/** Deterministic PRNG so Louvain (and therefore community colours) is stable between renders. */
function seeded(seed = 7) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Louvain on the undirected, weighted projection of the canvas (parallel relations summed, loops ignored).
 * Communities are renumbered by size (largest = 0), ties broken by their best-connected member.
 */
export function computeCommunities(graph: ExplorerGraph): Map<string, number> {
  const simple = new UndirectedGraph<Record<string, never>, {weight: number}>();
  graph.forEachNode(node => simple.addNode(node));
  graph.forEachEdge((_, attrs, source, target) => {
    if (source === target) return;
    simple.updateEdge(source, target, edge => ({weight: (edge.weight ?? 0) + attrs.count}));
  });
  const raw = louvain(simple, {getEdgeWeight: 'weight', rng: seeded()});
  const groups = new Map<number, string[]>();
  for (const [node, community] of Object.entries(raw)) groups.set(community, [...(groups.get(community) ?? []), node]);
  const best = (members: string[]) => Math.max(...members.map(node => graph.getNodeAttribute(node, 'degree')));
  const ordered = [...groups.values()].sort((a, b) => b.length - a.length || best(b) - best(a) || a[0].localeCompare(b[0]));
  const result = new Map<string, number>();
  ordered.forEach((members, index) => members.forEach(node => result.set(node, index)));
  return result;
}

/** A community gets a hue only when it has at least two members; singletons and overflow share "other". */
export function communityColor(index: number, size: number) {
  return size > 1 && index < PALETTE.length ? PALETTE[index] : OTHER_COLOR;
}

/** Paint every node for the chosen colour mode; stores the community index on the node for the legend and inspector. */
export function applyColors(graph: ExplorerGraph, mode: ColorMode, typeColors: Map<string, string>) {
  if (mode === 'community') {
    const communities = computeCommunities(graph);
    const sizes = new Map<number, number>();
    communities.forEach(index => sizes.set(index, (sizes.get(index) ?? 0) + 1));
    graph.updateEachNodeAttributes((node, attrs) => {
      const community = communities.get(node) ?? -1;
      return {...attrs, community, color: communityColor(community, sizes.get(community) ?? 0)};
    });
  } else {
    graph.updateEachNodeAttributes((_, attrs) => ({...attrs, color: colorForType(typeColors, attrs.entityType)}));
  }
}

export type LegendEntry = {key: string; label: string; color: string; count: number};
/** Text legend for the current colour mode: every colour is named, "other" groups the overflow. */
export function legendEntries(graph: ExplorerGraph, mode: ColorMode, typeColors: Map<string, string>): LegendEntry[] {
  const entries = new Map<string, LegendEntry>();
  let other = 0;
  if (mode === 'type') {
    graph.forEachNode((_, attrs) => {
      const color = typeColors.get(attrs.entityType);
      if (!color) { other++; return; }
      const entry = entries.get(attrs.entityType) ?? {key: attrs.entityType, label: attrs.entityType, color, count: 0};
      entry.count++;
      entries.set(attrs.entityType, entry);
    });
    const order = [...typeColors.keys()];
    const list = [...entries.values()].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    return other ? [...list, {key: '__other', label: 'Other types', color: OTHER_COLOR, count: other}] : list;
  }
  const members = new Map<number, string[]>();
  graph.forEachNode((node, attrs) => {
    if (attrs.community == null) return;
    members.set(attrs.community, [...(members.get(attrs.community) ?? []), node]);
  });
  const list: LegendEntry[] = [];
  for (const [index, nodes] of [...members].sort((a, b) => a[0] - b[0])) {
    const color = communityColor(index, nodes.length);
    if (color === OTHER_COLOR) { other += nodes.length; continue; }
    const hub = nodes.reduce((a, b) => graph.getNodeAttribute(b, 'degree') > graph.getNodeAttribute(a, 'degree') ? b : a);
    list.push({key: 'c' + index, label: `Community ${index + 1} · ${graph.getNodeAttribute(hub, 'name')}`, color, count: nodes.length});
  }
  return other ? [...list, {key: '__other', label: 'Small or unclustered', color: OTHER_COLOR, count: other}] : list;
}

/* ---------- Lookup and text ---------- */
export function findNodeByEntity(graph: ExplorerGraph, name: string, type: string): string | undefined {
  return graph.findNode((_, attrs) => attrs.name === name && attrs.entityType === type);
}

/** Canvas search: exact name first, then prefix, then substring; most connected first within each group. */
export function findNodes(graph: ExplorerGraph, query: string, limit = 8): string[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  const rank = (name: string) => name === needle ? 0 : name.startsWith(needle) ? 1 : 2;
  return graph.filterNodes((_, attrs) => attrs.name.toLocaleLowerCase().includes(needle))
    .sort((a, b) => {
      const A = graph.getNodeAttributes(a), B = graph.getNodeAttributes(b);
      return rank(A.name.toLocaleLowerCase()) - rank(B.name.toLocaleLowerCase()) || B.degree - A.degree || A.name.localeCompare(B.name);
    })
    .slice(0, limit);
}

const plural = (count: number, one: string, many: string) => `${count.toLocaleString('en')} ${count === 1 ? one : many}`;

/** The canvas summary for assistive technology, e.g. "Showing 80 entities and 143 relationships; 20 more not shown." */
export function summarize({entities, relationships, truncated, total}: {entities: number; relationships: number; truncated: boolean; total?: number | null}) {
  // Canvas edges group parallel facts of one relation type, so they are "links", not the corpus relationship count.
  const base = `Showing ${plural(entities, 'entity', 'entities')} and ${plural(relationships, 'link', 'links')}`;
  if (!truncated) return base + '.';
  const more = total != null ? total - entities : 0;
  return more > 0 ? `${base}; ${more.toLocaleString('en')} more not shown.` : `${base}; more are not shown.`;
}

/** Deep link to the exact chunk in Document Inspector (format shared with Documents and Playground). */
export function sourceHref(source: {document_id: string; version: string; input_index?: number | null}) {
  const params = new URLSearchParams({document_id: source.document_id, version: source.version});
  if (source.input_index != null) params.set('index', String(source.input_index));
  return '#Inspector?' + params;
}

/** Deep link that opens Graph Explorer focused on an entity. */
export function explorerHref(entity: {name: string; type: string}) {
  return '#Explorer?' + new URLSearchParams({name: entity.name, kind: entity.type});
}
