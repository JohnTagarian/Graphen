import {act, fireEvent, render, screen, within} from '@testing-library/react';
import {useState} from 'react';
import {beforeEach, expect, it, vi} from 'vitest';
import {api} from '../../api';
import {EvidencePanel} from './EvidencePanel';
import {chunkA, makeRun, source} from './test-fixtures';
import type {EvidenceTab, Run} from './types';

vi.mock('../../api', async importOriginal => ({...await importOriginal<typeof import('../../api')>(), api: {request: vi.fn()}}));
beforeEach(() => { vi.mocked(api.request).mockReset(); });

function Harness({run, tab: initial = 'chunks'}: {run?: Run; tab?: EvidenceTab}) {
  const [tab, setTab] = useState<EvidenceTab>(initial);
  const [selected, setSelected] = useState(run?.result.chunks[0]?.chunk_id ?? '');
  const [reveal, setReveal] = useState(0);
  return <EvidencePanel run={run} tab={tab} onTab={setTab} selected={selected} reveal={reveal}
    onSelect={(id, show) => { setSelected(id); if (show) { setTab('chunks'); setReveal(value => value + 1); } }}/>;
}

it('shows an empty state before any run is open', () => {
  render(<Harness/>);
  expect(screen.getByRole('heading', {name: 'No evidence yet'})).toBeInTheDocument();
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
});

it('lists ranked chunks with score and source, and expands the selected one with Inspect links', () => {
  render(<Harness run={makeRun('run-1', 'Q')}/>);
  const first = screen.getByRole('button', {name: 'Chunk 1'});
  expect(first).toHaveAttribute('aria-expanded', 'true');
  expect(first).toHaveTextContent('pump · v1');
  expect(first).toHaveTextContent('score 0.831');
  expect(screen.getByText(chunkA.text, {exact: true})).toBeInTheDocument();
  expect(screen.getByText('Pump P7', {selector: '.tag', exact: false})).toBeInTheDocument();
  expect(screen.getByRole('link', {name: 'Inspect pump · v1 · input 0'})).toHaveAttribute('href', '#Inspector?document_id=pump&version=v1&index=0');
  fireEvent.click(screen.getByRole('button', {name: 'Chunk 2'}));
  expect(screen.getByRole('button', {name: 'Chunk 1'})).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('button', {name: 'Chunk 2'})).toHaveTextContent('score 0.0042');
  expect(screen.getAllByRole('link', {name: /^Inspect manual · v3/})).toHaveLength(2);
});

it('renders extracted facts as a de-duplicated table, not JSON, and links each fact to its chunk', () => {
  render(<Harness run={makeRun('run-1', 'Q')} tab="facts"/>);
  const table = screen.getByRole('table');
  expect(within(table).getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['Subject', 'Relation', 'Object']);
  expect(within(table).getAllByText('USES_MATERIAL')).toHaveLength(1);
  expect(within(table).getByText('REQUIRES_SERVICE_EVERY')).toBeInTheDocument();
  expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Pump P7EquipmentUSES_MATERIALStainless steelMaterial');
  expect(within(table).getByText('Pump P7 uses stainless steel housings.')).toBeInTheDocument();
  expect(table.textContent).not.toMatch(/[{}"]/);
  expect(screen.getByRole('tab', {name: /^Facts/})).toHaveTextContent('2');
  fireEvent.click(within(table).getByRole('button', {name: 'Open chunk 2'}));
  expect(screen.getByRole('tab', {name: /^Chunks/})).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('button', {name: 'Chunk 2'})).toHaveAttribute('aria-expanded', 'true');
});

it('lists the distinct document versions behind the result', () => {
  render(<Harness run={makeRun('run-1', 'Q')} tab="sources"/>);
  const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toHaveTextContent('pump');
  expect(rows[0]).toHaveTextContent('v1 · pump-v1.pdf');
  expect(within(rows[1]).getByRole('link', {name: 'Inspect manual · v3'})).toHaveAttribute('href', '#Inspector?document_id=manual&version=v3&index=4');
});

it('verifies an occurrence against its original file and page', async () => {
  vi.mocked(api.request).mockResolvedValue({text: chunkA.text, source: chunkA.sources[0], upload_id: 'upload-1', page_number: 1, source_start: 0, source_end: 38});
  render(<Harness run={makeRun('run-1', 'Q')}/>);
  fireEvent.click(screen.getByRole('button', {name: 'pump · v1 · input 0'}));
  expect(await screen.findByRole('heading', {name: 'Verified source'})).toBeInTheDocument();
  expect(api.request).toHaveBeenCalledWith('/queries/run-1/source?chunk_id=chunk-a&occurrence_id=pump-v1-0');
  expect(screen.getByText(/pump-v1.pdf · Page 1 · offsets \[0, 38\)/)).toBeInTheDocument();
  expect(screen.getByRole('link', {name: 'Download original'})).toHaveAttribute('href', '/api/v1/uploads/upload-1/original');
});

it('ignores a source response after selecting a different chunk', async () => {
  let finish: (value: unknown) => void = () => undefined;
  vi.mocked(api.request).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const shared = source('doc', 'v1', 0);
  const run = makeRun('run-race', 'Q', {output: 'chunks', chunks: [{chunk_id: 'a', text: 'First chunk', rank: 1, sources: [shared]}, {chunk_id: 'b', text: 'Second chunk', rank: 2, sources: []}]});
  render(<Harness run={run}/>);
  fireEvent.click(screen.getByRole('button', {name: 'doc · v1 · input 0'}));
  fireEvent.click(screen.getByRole('button', {name: 'Chunk 2'}));
  await act(async () => { finish({text: 'First chunk', source: shared, upload_id: 'u1', page_number: 9, source_start: 0, source_end: 11}); });
  expect(screen.queryByRole('heading', {name: 'Verified source'})).not.toBeInTheDocument();
  expect(screen.getByText('Second chunk', {exact: true})).toBeInTheDocument();
});
