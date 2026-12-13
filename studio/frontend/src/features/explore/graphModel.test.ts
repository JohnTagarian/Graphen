import {describe, expect, it} from 'vitest';
import {
  MAX_NODE_SIZE, MIN_NODE_SIZE, OTHER_COLOR, PALETTE,
  applyColors, buildGraph, computeCommunities, explorerHref, findNodes, legendEntries, mergeSubgraph,
  rankTypes, sizeForDegree, sourceHref, summarize, typeColorMap,
} from './graphModel';
import type {EntitySummary, Subgraph} from './types';

const entity = (id: string, degree = 1, type = 'Company', name = id.toUpperCase()): EntitySummary =>
  ({id, name, type, degree, mentions: degree * 2, documents: 1});
const edge = (source: string, relation: string, target: string, count = 1) =>
  ({id: `${source}-${relation}-${target}`, source, target, relation, count, evidence: ['quote ' + relation]});

describe('data → graph', () => {
  it('keeps every node and relation, parallel relations as separate edges, and drops dangling edges', () => {
    const graph = buildGraph({
      nodes: [entity('a', 9, 'Company', 'Alpha'), entity('b', 4, 'Person', 'Beta')],
      edges: [edge('a', 'OWNS', 'b', 3), edge('a', 'EMPLOYS', 'b'), edge('a', 'OWNS', 'ghost')],
      truncated: true,
    });
    expect(graph.order).toBe(2);
    expect(graph.size).toBe(2);
    expect(graph.getNodeAttributes('a')).toMatchObject({label: 'Alpha', name: 'Alpha', entityType: 'Company', degree: 9, mentions: 18});
    expect(graph.getEdgeAttributes('a-OWNS-b')).toMatchObject({relation: 'OWNS', count: 3, label: 'OWNS ×3', evidence: ['quote OWNS']});
    expect(graph.getEdgeAttributes('a-EMPLOYS-b').label).toBe('EMPLOYS');
    expect(graph.source('a-OWNS-b')).toBe('a');
    // Seeded positions are distinct and finite, and the most connected node gets the largest radius.
    const [a, b] = [graph.getNodeAttributes('a'), graph.getNodeAttributes('b')];
    expect([a.x, a.y, b.x, b.y].every(Number.isFinite)).toBe(true);
    expect(a.x !== b.x || a.y !== b.y).toBe(true);
    expect(a.size).toBe(MAX_NODE_SIZE);
    expect(b.size).toBeLessThan(a.size);
  });

  it('ignores duplicate ids from the API', () => {
    const graph = buildGraph({nodes: [entity('a'), entity('a'), entity('b')], edges: [edge('a', 'R', 'b'), edge('a', 'R', 'b')], truncated: false});
    expect([graph.order, graph.size]).toEqual([2, 1]);
  });
});

describe('scales', () => {
  it('sizes nodes on a clamped square-root scale of degree', () => {
    expect(sizeForDegree(0, 100)).toBe(MIN_NODE_SIZE);
    expect(sizeForDegree(100, 100)).toBe(MAX_NODE_SIZE);
    expect(sizeForDegree(400, 100)).toBe(MAX_NODE_SIZE);
    expect(sizeForDegree(-3, 100)).toBe(MIN_NODE_SIZE);
    expect(sizeForDegree(25, 100)).toBeCloseTo(MIN_NODE_SIZE + (MAX_NODE_SIZE - MIN_NODE_SIZE) * 0.5);
    expect(sizeForDegree(5, 0)).toBe(MAX_NODE_SIZE);
  });

  it('gives the most frequent types distinct palette colours and the rest "other"', () => {
    const counts = Array.from({length: 12}, (_, index) => ({name: 'T' + index, count: 100 - index}));
    const colors = typeColorMap(rankTypes(counts));
    expect(colors.get('T0')).toBe(PALETTE[0]);
    expect(new Set([...colors.values()]).size).toBe(PALETTE.length);
    expect(colors.has('T10')).toBe(false);
    const graph = buildGraph({nodes: [entity('a', 1, 'T0'), entity('b', 1, 'T11')], edges: [], truncated: false});
    applyColors(graph, 'type', colors);
    expect(graph.getNodeAttribute('a', 'color')).toBe(PALETTE[0]);
    expect(graph.getNodeAttribute('b', 'color')).toBe(OTHER_COLOR);
    expect(legendEntries(graph, 'type', colors)).toEqual([
      {key: 'T0', label: 'T0', color: PALETTE[0], count: 1},
      {key: '__other', label: 'Other types', color: OTHER_COLOR, count: 1},
    ]);
  });

  it('ranks types known only from the canvas after corpus counts', () => {
    const graph = buildGraph({nodes: [entity('a', 1, 'Local'), entity('b', 1, 'Known')], edges: [], truncated: false});
    expect(rankTypes([{name: 'Known', count: 3}, {name: 'Big', count: 9}], graph)).toEqual(['Big', 'Known', 'Local']);
  });
});

describe('expand merge', () => {
  const base: Subgraph = {nodes: [entity('a', 5), entity('b', 2)], edges: [edge('a', 'OWNS', 'b')], truncated: true};
  const expansion: Subgraph = {
    nodes: [entity('b', 3), entity('c', 1), entity('d', 1)],
    edges: [edge('b', 'OWNS', 'c'), edge('b', 'SUPPLIES', 'd'), edge('a', 'OWNS', 'b')],
    truncated: false,
  };

  it('adds only new nodes and edges, keeps existing positions and pins, and refreshes metrics', () => {
    const graph = buildGraph(base);
    graph.mergeNodeAttributes('b', {x: 42, y: -7, fixed: true});
    const added = mergeSubgraph(graph, expansion, 'b');
    expect(added).toEqual({nodes: ['c', 'd'], edges: ['b-OWNS-c', 'b-SUPPLIES-d']});
    expect([graph.order, graph.size]).toEqual([4, 3]);
    expect(graph.getNodeAttributes('b')).toMatchObject({x: 42, y: -7, fixed: true, degree: 3});
    // New nodes are seeded around the expanded node, not at the origin.
    for (const id of ['c', 'd']) {
      const {x, y} = graph.getNodeAttributes(id);
      expect(Math.hypot(x - 42, y + 7)).toBeLessThan(Math.hypot(x, y));
    }
    expect(mergeSubgraph(graph, expansion, 'b')).toEqual({nodes: [], edges: []});
    expect([graph.order, graph.size]).toEqual([4, 3]);
  });

  it('places an unconnected entity beside the drawing', () => {
    const graph = buildGraph(base);
    const maxX = Math.max(...graph.mapNodes((_, attrs) => attrs.x));
    mergeSubgraph(graph, {nodes: [entity('z')], edges: [], truncated: false});
    expect(graph.getNodeAttribute('z', 'x')).toBeGreaterThan(maxX);
  });
});

describe('communities', () => {
  it('finds two triangles joined by one bridge and colours them distinctly', () => {
    const nodes = ['a', 'b', 'c', 'x', 'y', 'z'].map(id => entity(id, id === 'a' ? 9 : 2));
    const edges = [edge('a', 'R', 'b'), edge('b', 'R', 'c'), edge('c', 'R', 'a'), edge('x', 'R', 'y'), edge('y', 'R', 'z'), edge('z', 'R', 'x'), edge('c', 'R', 'x')];
    const graph = buildGraph({nodes, edges, truncated: false});
    const communities = computeCommunities(graph);
    expect(communities.get('a')).toBe(communities.get('b'));
    expect(communities.get('x')).toBe(communities.get('z'));
    expect(communities.get('a')).not.toBe(communities.get('x'));
    expect(computeCommunities(graph)).toEqual(communities);
    applyColors(graph, 'community', new Map());
    expect(graph.getNodeAttribute('a', 'color')).not.toBe(graph.getNodeAttribute('x', 'color'));
    const legend = legendEntries(graph, 'community', new Map());
    expect(legend).toHaveLength(2);
    expect(legend.map(entry => entry.label)).toContain('Community 1 · A');
  });
});

describe('text and links', () => {
  it('summarises the canvas for assistive technology', () => {
    expect(summarize({entities: 80, relationships: 143, truncated: true, total: 100})).toBe('Showing 80 entities and 143 links; 20 more not shown.');
    expect(summarize({entities: 1, relationships: 1, truncated: false, total: 1})).toBe('Showing 1 entity and 1 link.');
    expect(summarize({entities: 5, relationships: 0, truncated: true, total: null})).toBe('Showing 5 entities and 0 links; more are not shown.');
  });

  it('finds canvas entities: exact, then prefix, then substring', () => {
    const graph = buildGraph({nodes: [entity('1', 1, 'T', 'Northport Ferry'), entity('2', 9, 'T', 'Port'), entity('3', 5, 'T', 'Portside')], edges: [], truncated: false});
    expect(findNodes(graph, ' port ')).toEqual(['2', '3', '1']);
    expect(findNodes(graph, '')).toEqual([]);
  });

  it('builds encoded deep links', () => {
    expect(sourceHref({document_id: 'D&1', version: 'v+2', input_index: 0})).toBe('#Inspector?document_id=D%261&version=v%2B2&index=0');
    expect(sourceHref({document_id: 'D', version: 'v'})).toBe('#Inspector?document_id=D&version=v');
    expect(explorerHref({name: 'B & C', type: 'Company'})).toBe('#Explorer?name=B+%26+C&kind=Company');
  });
});
