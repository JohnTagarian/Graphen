import {fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {api} from '../../api';
import {GraphExplorer} from './GraphExplorer';
import type {ExplorerGraph} from './graphModel';
import type {GraphOverview, Selection, Subgraph} from './types';

vi.mock('../../api', () => ({api: {request: vi.fn()}}));
// jsdom has no WebGL: the canvas is replaced by buttons that drive the same callbacks.
vi.mock('./GraphCanvas', () => ({
  GraphCanvas: ({graph, label, onSelect, onExpand}: {graph: ExplorerGraph; label: string; onSelect(selection: Selection | null): void; onExpand(id: string): void}) =>
    <div role="img" aria-label={label}>
      <ul aria-label="Canvas nodes">{graph.mapNodes((id, attrs) => <li key={id}>
        <button type="button" onClick={() => onSelect({kind: 'node', id})} onDoubleClick={() => onExpand(id)}>{attrs.label}</button></li>)}</ul>
      <ul aria-label="Canvas edges">{graph.mapEdges((id, attrs) => <li key={id}>
        <button type="button" onClick={() => onSelect({kind: 'edge', id})}>{attrs.relation} edge {id}</button></li>)}</ul>
    </div>,
}));

const node = (id: string, name: string, type: string, degree: number) => ({id, name, type, degree, mentions: degree * 2, documents: 1});
const overview: GraphOverview = {
  top_entities: [{...node('a', 'Alpha', 'Company', 12), documents: 2}, node('z', 'Zed', 'Person', 2)],
  bridges: [{id: 'a', name: 'Alpha', type: 'Company', documents: ['D&1', 'D2'], degree: 12}],
  documents: [
    {document_id: 'D&1', version: 'v+2', title: 'Annual report', chunks: 4, entities: 10, assertions: 12},
    {document_id: 'D2', version: 'v1', title: null, chunks: 2, entities: 3, assertions: 1},
  ],
  isolated_entities: 3,
  entity_types: [{name: 'Company', count: 60}, {name: 'Person', count: 40}],
  relations: [{name: 'OWNS', count: 90}, {name: 'EMPLOYS', count: 53}],
};
const base: Subgraph = {
  nodes: [node('a', 'Alpha', 'Company', 12), node('b', 'Beta', 'Company', 4), node('c', 'Carol', 'Person', 3)],
  edges: [
    {id: 'a-OWNS-b', source: 'a', target: 'b', relation: 'OWNS', count: 2, evidence: ['Alpha owns Beta']},
    {id: 'b-EMPLOYS-c', source: 'b', target: 'c', relation: 'EMPLOYS', count: 1, evidence: []},
  ],
  truncated: true,
};
const aroundBeta: Subgraph = {
  nodes: [node('b', 'Beta', 'Company', 4), node('d', 'Delta', 'Company', 1), node('a', 'Alpha', 'Company', 12)],
  edges: [
    {id: 'b-OWNS-d', source: 'b', target: 'd', relation: 'OWNS', count: 1, evidence: []},
    {id: 'a-OWNS-b', source: 'a', target: 'b', relation: 'OWNS', count: 2, evidence: ['Alpha owns Beta']},
  ],
  truncated: false,
};
const aroundZed: Subgraph = {
  nodes: [node('z', 'Zed', 'Person', 2), node('a', 'Alpha', 'Company', 12)],
  edges: [{id: 'z-ADVISES-a', source: 'z', target: 'a', relation: 'ADVISES', count: 1, evidence: []}],
  truncated: false,
};
const occurrence = {head: 'Alpha', head_type: 'Company', relation: 'OWNS', tail: 'Beta', tail_type: 'Company',
  evidence_quote: 'Alpha owns Beta', document_id: 'D&1', version: 'v+2', input_index: 3};
const advised = {head: 'Gamma', head_type: 'Person', relation: 'ADVISES', tail: 'Alpha', tail_type: 'Company',
  evidence_quote: 'Gamma advises Alpha', document_id: 'D2', version: 'v1', input_index: 0};

type Handler = (query: URLSearchParams) => unknown;
const defaults: Record<string, Handler> = {
  '/snapshots': () => ({items: [{snapshot_id: 'snap-1', versions: {'D&1': 'v+2', D2: 'v1'}, manifest_ids: {}, label: 'Before merger'}]}),
  '/graph/overview': () => overview,
  '/graph/subgraph': query => query.get('name') === 'Beta' ? aroundBeta : query.get('name') === 'Zed' ? aroundZed : base,
  '/graph/explore': query => query.get('q')
    ? {items: [{name: 'Zed', type: 'Person'}], total: 1, focus: null, edges: [], edge_total: 0}
    : {items: [], total: 0, focus: {name: query.get('name'), type: query.get('kind')},
      edges: query.get('name') === 'Alpha' ? [occurrence, advised] : [], edge_total: query.get('name') === 'Alpha' ? 2 : 0},
};

function serve(overrides: Record<string, Handler> = {}) {
  vi.mocked(api.request).mockReset().mockImplementation(async (path: string) => {
    const [route, search = ''] = path.split('?');
    const handler = overrides[route] ?? defaults[route];
    if (!handler) throw new Error('Unexpected request ' + path);
    return handler(new URLSearchParams(search));
  });
}
const requested = (path: string) => expect(vi.mocked(api.request).mock.calls.map(([called]) => called)).toContain(path);
const requestedPaths = () => vi.mocked(api.request).mock.calls.map(([path]) => path);
const section = (title: string) => screen.getByRole('heading', {name: title}).closest('section') as HTMLElement;
const canvasNodes = () => within(screen.getByRole('list', {name: 'Canvas nodes'})).getAllByRole('button').map(button => button.textContent);

beforeEach(() => {
  history.replaceState(null, '', '/#Explorer');
  serve();
});

it('opens on insight: totals, most connected, bridges, distributions and document contribution', async () => {
  render(<GraphExplorer/>);
  expect(await screen.findByText('Showing 3 entities and 2 links; 97 more not shown.')).toBeVisible();
  for (const [label, value] of [['Entities', '100'], ['Relationships', '143'], ['Documents', '2'], ['Isolated', '3']])
    expect(screen.getByText(label, {selector: 'dt'}).nextElementSibling).toHaveTextContent(value);
  expect(within(section('Most connected')).getByRole('button', {name: /Alpha.*12 relationships.*2 documents/})).toBeVisible();
  const bridge = within(section('Bridges')).getByRole('button', {name: /Alpha/});
  expect(bridge).toHaveTextContent('in 2 documents');
  expect(bridge).toHaveTextContent('Annual report');
  expect(within(section('Documents')).getByRole('link', {name: /Annual report/})).toHaveAttribute('href', '#Inspector?document_id=D%261&version=v%2B2');
  expect(canvasNodes()).toEqual(['Alpha', 'Beta', 'Carol']);
  requested('/graph/subgraph?limit=80');
  requested('/graph/overview?limit=10');
  expect(screen.getByRole('img', {name: /Showing 3 entities/})).toBeVisible();
  expect(within(screen.getByRole('list', {name: 'Legend'})).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Company2', 'Person1']);
});

it('filters the canvas from the distributions, changes the node limit and clears filters', async () => {
  render(<GraphExplorer/>);
  await screen.findByText(/Showing 3 entities/);
  const company = within(screen.getByRole('list', {name: 'Entity types'})).getByRole('button', {name: 'Company'});
  fireEvent.click(company);
  await waitFor(() => requested('/graph/subgraph?entity_type=Company&limit=80'));
  expect(company).toHaveAttribute('aria-pressed', 'true');
  expect(await screen.findByText('Showing 3 entities and 2 links; 57 more not shown.')).toBeVisible();
  fireEvent.click(within(screen.getByRole('list', {name: 'Relations'})).getByRole('button', {name: 'OWNS'}));
  await waitFor(() => requested('/graph/subgraph?entity_type=Company&relation=OWNS&limit=80'));
  expect(screen.getByRole('button', {name: /Relation: OWNS/})).toBeVisible();
  fireEvent.change(screen.getByLabelText('Entities'), {target: {value: '150'}});
  await waitFor(() => requested('/graph/subgraph?entity_type=Company&relation=OWNS&limit=150'));
  fireEvent.click(screen.getByRole('button', {name: 'Clear filters'}));
  await waitFor(() => expect(requestedPaths().at(-1)).toBe('/graph/subgraph?limit=150'));
  expect(company).toHaveAttribute('aria-pressed', 'false');
});

it('selects an entity from the rail and inspects its relations and located evidence', async () => {
  render(<GraphExplorer/>);
  await screen.findByText(/Showing 3 entities/);
  fireEvent.click(within(section('Most connected')).getByRole('button', {name: /Alpha/}));
  const inspector = await screen.findByRole('complementary', {name: 'Alpha'});
  expect(within(section('Most connected')).getByRole('button', {name: /Alpha/})).toHaveAttribute('aria-current', 'true');
  expect(within(inspector).getByText('Relationships', {selector: 'dt'}).nextElementSibling).toHaveTextContent('12');
  const link = await within(inspector).findByRole('link', {name: 'Open source · D&1 · v+2 · chunk 4'});
  expect(link).toHaveAttribute('href', '#Inspector?document_id=D%261&version=v%2B2&index=3');
  expect(within(inspector).getByText('Gamma advises Alpha')).toBeVisible();
  requested('/graph/explore?name=Alpha&kind=Company&limit=1&offset=0');
  // Relations are grouped by type and direction; canvas neighbours carry the aggregated assertion count.
  expect(within(inspector).getByRole('heading', {name: /OWNS.*\(outgoing\)/})).toBeVisible();
  expect(within(inspector).getByRole('heading', {name: /ADVISES.*\(incoming\)/})).toBeVisible();
  expect(within(inspector).getByRole('button', {name: /^Beta.*2 assertions$/})).toBeVisible();
  // A neighbour that is only in the corpus is loaded onto the canvas.
  fireEvent.click(within(inspector).getByRole('button', {name: /Gamma.*load onto the canvas/}));
  await waitFor(() => requested('/graph/subgraph?name=Gamma&kind=Person&limit=40'));
  fireEvent.keyDown(document.body, {key: 'Escape'});
  await waitFor(() => expect(screen.queryByRole('complementary', {name: 'Alpha'})).toBeNull());
});

it('loads an entity that is not on the canvas and merges its neighbourhood', async () => {
  render(<GraphExplorer/>);
  await screen.findByText(/Showing 3 entities/);
  fireEvent.click(within(section('Most connected')).getByRole('button', {name: /Zed/}));
  expect(await screen.findByRole('complementary', {name: 'Zed'})).toBeVisible();
  requested('/graph/subgraph?name=Zed&kind=Person&limit=40');
  expect(canvasNodes()).toEqual(['Alpha', 'Beta', 'Carol', 'Zed']);
  expect(screen.getByText('Loaded Zed onto the canvas.')).toBeVisible();
  expect(screen.getByText('Showing 4 entities and 3 links; 96 more not shown.')).toBeVisible();
});

it('expands a node on double-click without duplicating nodes or relationships', async () => {
  render(<GraphExplorer/>);
  await screen.findByText(/Showing 3 entities/);
  fireEvent.doubleClick(within(screen.getByRole('list', {name: 'Canvas nodes'})).getByRole('button', {name: 'Beta'}));
  expect(await screen.findByText('Added 1 entity and 1 relationship around Beta.')).toBeVisible();
  requested('/graph/subgraph?name=Beta&kind=Company&limit=40');
  expect(canvasNodes()).toEqual(['Alpha', 'Beta', 'Carol', 'Delta']);
  expect(within(screen.getByRole('list', {name: 'Canvas edges'})).getAllByRole('button')).toHaveLength(3);
  fireEvent.doubleClick(within(screen.getByRole('list', {name: 'Canvas nodes'})).getByRole('button', {name: 'Beta'}));
  expect(await screen.findByText('Every neighbor of Beta is already on the canvas.')).toBeVisible();
  expect(canvasNodes()).toHaveLength(4);
});

it('selects a relationship and shows source → relation → target with located evidence', async () => {
  render(<GraphExplorer/>);
  await screen.findByText(/Showing 3 entities/);
  fireEvent.click(screen.getByRole('button', {name: 'OWNS edge a-OWNS-b'}));
  const inspector = await screen.findByRole('complementary', {name: 'Alpha → OWNS → Beta'});
  expect(await within(inspector).findByRole('link', {name: 'Open source · D&1 · v+2 · chunk 4'})).toHaveAttribute('href', '#Inspector?document_id=D%261&version=v%2B2&index=3');
  requested('/graph/explore?name=Alpha&kind=Company&relation=OWNS&limit=1&offset=0');
  expect(within(inspector).getByText('Assertions', {selector: 'dt'}).nextElementSibling).toHaveTextContent('2');
  fireEvent.click(within(inspector).getByRole('button', {name: /Target:\s*Beta/}));
  expect(await screen.findByRole('complementary', {name: 'Beta'})).toBeVisible();
  fireEvent.click(screen.getByRole('button', {name: 'Close inspector'}));
  expect(screen.queryByRole('complementary', {name: 'Beta'})).toBeNull();
  expect(screen.getByRole('heading', {name: 'Graph canvas'})).toHaveFocus();
});

it('searches the canvas first and loads other entities from the corpus', async () => {
  render(<GraphExplorer/>);
  await screen.findByText(/Showing 3 entities/);
  const search = screen.getByRole('searchbox', {name: 'Find entity'});
  fireEvent.change(search, {target: {value: 'bet'}});
  expect(within(screen.getByRole('region', {name: 'On the canvas'})).getByRole('button', {name: /Beta/})).toBeVisible();
  fireEvent.submit(search);
  expect(await screen.findByRole('complementary', {name: 'Beta'})).toBeVisible();
  fireEvent.change(search, {target: {value: 'Zed'}});
  fireEvent.submit(search);
  expect(await screen.findByRole('complementary', {name: 'Zed'})).toBeVisible();
  requested('/graph/explore?q=Zed&limit=8&offset=0');
  requested('/graph/subgraph?name=Zed&kind=Person&limit=40');
});

it('pins from the inspector and releases every pin from the toolbar', async () => {
  render(<GraphExplorer/>);
  await screen.findByText(/Showing 3 entities/);
  expect(screen.getByRole('button', {name: 'Release pins'})).toBeDisabled();
  fireEvent.click(within(screen.getByRole('list', {name: 'Canvas nodes'})).getByRole('button', {name: 'Carol'}));
  fireEvent.click(await screen.findByRole('button', {name: 'Pin in place'}));
  expect(screen.getByRole('button', {name: 'Release pin'})).toBeVisible();
  fireEvent.click(screen.getByRole('button', {name: 'Release pins (1)'}));
  expect(screen.getByRole('button', {name: 'Release pins'})).toBeDisabled();
  expect(screen.getByRole('button', {name: 'Pin in place'})).toBeVisible();
});

it('switches snapshot and colour mode', async () => {
  render(<GraphExplorer/>);
  await screen.findByText(/Showing 3 entities/);
  fireEvent.click(screen.getByRole('radio', {name: 'Community'}));
  expect(screen.getByText('Color = community (Louvain)')).toBeVisible();
  expect(within(screen.getByRole('list', {name: 'Legend'})).getByText(/Community 1 · Alpha/)).toBeVisible();
  await screen.findByRole('option', {name: 'Before merger · snap-1 · 2 documents'});
  fireEvent.change(screen.getByLabelText('Corpus'), {target: {value: 'snap-1'}});
  await waitFor(() => requested('/graph/subgraph?snapshot_id=snap-1&limit=80'));
  requested('/graph/overview?snapshot_id=snap-1&limit=10');
  expect(await screen.findByRole('radio', {name: 'Type'})).toBeChecked();
});

it('opens the entity named in an #Explorer deep link', async () => {
  history.replaceState(null, '', '/#Explorer?name=Zed&kind=Person');
  render(<GraphExplorer/>);
  expect(await screen.findByRole('complementary', {name: 'Zed'})).toBeVisible();
});

it('shows the empty-corpus state with a way to add documents', async () => {
  serve({
    '/graph/overview': () => ({...overview, top_entities: [], bridges: [], documents: [], isolated_entities: 0, entity_types: [], relations: []}),
    '/graph/subgraph': () => ({nodes: [], edges: [], truncated: false}),
  });
  render(<GraphExplorer/>);
  expect(await screen.findByRole('heading', {name: 'No entities yet'})).toBeVisible();
  expect(screen.getByRole('link', {name: 'Add documents'})).toHaveAttribute('href', '#Documents');
  expect(screen.queryByRole('img')).toBeNull();
});

it('reports read failures and recovers on retry', async () => {
  let graphFailed = false, insightsFailed = false;
  serve({
    '/graph/subgraph': query => {
      if (!graphFailed) { graphFailed = true; throw new Error('Graph offline'); }
      return defaults['/graph/subgraph'](query);
    },
    '/graph/overview': query => {
      if (!insightsFailed) { insightsFailed = true; throw new Error('Catalog busy'); }
      return defaults['/graph/overview'](query);
    },
  });
  render(<GraphExplorer/>);
  expect(await screen.findByText('Graph offline')).toHaveAttribute('role', 'alert');
  expect(await screen.findByText(/Insights are unavailable. Catalog busy/)).toBeVisible();
  for (const retry of screen.getAllByRole('button', {name: 'Retry'})) fireEvent.click(retry);
  expect(await screen.findByText('Showing 3 entities and 2 links; 97 more not shown.')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});
