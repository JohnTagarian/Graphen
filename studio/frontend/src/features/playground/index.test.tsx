import {fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {api, submit} from '../../api';
import {Playground} from './index';
import {EXAMPLES} from './Thread';
import {makeRun} from './test-fixtures';
import type {Run, Snapshot} from './types';

vi.mock('../../api', async importOriginal => ({...await importOriginal<typeof import('../../api')>(), api: {request: vi.fn()}, submit: vi.fn()}));

type Handler = (path: string, options?: RequestInit) => unknown;
/** Route GET /queries pages, /queries/{id}, /snapshots and /jobs/{id}; `extra` handles anything else first. */
function serve({runs = [], snapshots = [], extra}: {runs?: Run[] | (() => Run[]); snapshots?: Snapshot[]; extra?: Handler} = {}) {
  vi.mocked(api.request).mockImplementation(async (path: string, options?: RequestInit) => {
    const handled = extra?.(path, options);
    if (handled !== undefined) return handled;
    const items = typeof runs === 'function' ? runs() : runs;
    const url = new URL(path, 'http://test');
    const offset = Number(url.searchParams.get('offset') ?? 0), limit = Number(url.searchParams.get('limit') ?? 50);
    if (url.pathname === '/queries') return {items: items.slice(offset, offset + limit)};
    if (url.pathname.startsWith('/queries/')) {
      const run = items.find(item => '/queries/' + item.id === url.pathname);
      if (run) return run;
    }
    if (url.pathname === '/snapshots') return {items: snapshots.slice(offset, offset + limit)};
    throw new Error('Unexpected request ' + path);
  });
}
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-run-id]')];

beforeEach(() => {
  vi.mocked(api.request).mockReset();
  vi.mocked(submit).mockReset();
  history.replaceState(null, '', '/');
  sessionStorage.clear();
});

it('opens a saved run from history; changing the composer never reruns or rewrites it', async () => {
  const run = makeRun('saved-run', 'Old question', {answer: 'Saved answer'}, {snapshot_id: 'historical-snapshot'});
  serve({runs: [run], snapshots: [{snapshot_id: 'new-snapshot', versions: {doc: 'v2'}}]});
  render(<Playground ready/>);
  expect(screen.getByRole('heading', {name: 'Ask a question about your documents'})).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', {name: /^Old question/}));
  expect(screen.getByRole('button', {name: /^Old question/})).toHaveAttribute('aria-current', 'true');
  expect(screen.getByRole('heading', {name: 'Saved execution'})).toBeInTheDocument();
  expect(screen.getByText('Saved answer', {exact: true})).toBeInTheDocument();
  expect(location.search).toBe('?run=saved-run');
  await screen.findByRole('option', {name: /new-snapshot/});
  fireEvent.change(screen.getByLabelText('Query snapshot'), {target: {value: 'new-snapshot'}});
  fireEvent.click(screen.getByRole('radio', {name: 'Vector'}));
  expect(screen.getByText('historical-snapshot', {exact: true})).toBeInTheDocument();
  expect(screen.getByText('Saved answer', {exact: true})).toBeInTheDocument();
  expect(submit).not.toHaveBeenCalled();
});

it('restores the run named in the URL and shows its metadata', async () => {
  const run = makeRun('deep-link', 'Deep question');
  serve({extra: path => path === '/queries/deep-link' ? run : path.startsWith('/queries?') ? {items: []} : undefined});
  history.replaceState(null, '', '/?run=deep-link');
  render(<Playground ready/>);
  const turn = (await screen.findByRole('heading', {name: 'Saved execution'})).closest('section')!;
  expect(turn.querySelector('code')).toHaveTextContent('snapshot-deep-link');
  expect(within(turn).getByText('1,234 ms')).toBeInTheDocument();
  expect(within(turn).getByRole('link', {name: 'job-deep…'})).toHaveAttribute('href', '?job=job-deep-link#Activity');
  expect(within(turn).getByRole('button', {name: 'Add this question to an Impact draft'})).toBeInTheDocument();
});

it('pages, filters and highlights the history rail', async () => {
  const runs = Array.from({length: 51}, (_, index) => makeRun('run-' + index, index === 50 ? 'Annual leave policy' : `Pump question ${index}`));
  serve({runs});
  render(<Playground ready/>);
  await waitFor(() => expect(rows()).toHaveLength(50));
  fireEvent.click(screen.getByRole('button', {name: 'Load more'}));
  await waitFor(() => expect(api.request).toHaveBeenCalledWith('/queries?limit=50&offset=50'));
  await waitFor(() => expect(rows()).toHaveLength(51));
  expect(screen.queryByRole('button', {name: 'Load more'})).not.toBeInTheDocument();
  rows()[0].focus();
  fireEvent.keyDown(rows()[0], {key: 'ArrowDown'});
  expect(rows()[1]).toHaveFocus();
  fireEvent.keyDown(rows()[1], {key: 'ArrowUp'});
  expect(rows()[0]).toHaveFocus();
  fireEvent.change(screen.getByRole('searchbox', {name: 'Filter history'}), {target: {value: 'LEAVE'}});
  expect(rows().map(row => row.dataset.runId)).toEqual(['run-50']);
  fireEvent.change(screen.getByRole('searchbox', {name: 'Filter history'}), {target: {value: 'nothing matches'}});
  expect(screen.getByText(/No loaded query matches/)).toBeInTheDocument();
});

it('deletes a query from history only after confirmation, then refreshes and selects the next run', async () => {
  let items = [makeRun('run-a', 'First question'), makeRun('run-b', 'Second question'), makeRun('run-c', 'Third question')];
  serve({runs: () => items, extra: (path, options) => {
    if (options?.method !== 'DELETE') return undefined;
    items = items.filter(run => '/queries/' + run.id !== path);
    // 204 No Content: api.request fails to parse the empty body after a successful response.
    throw new SyntaxError('Unexpected end of JSON input');
  }});
  history.replaceState(null, '', '/?run=run-a');
  render(<Playground ready/>);
  expect(await screen.findByText('First question', {selector: '.pg-question'})).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'Actions for “First question”'}));
  fireEvent.click(screen.getByRole('menuitem', {name: 'Delete from history'}));
  const dialog = screen.getByRole('dialog', {name: 'Delete query from history?'});
  expect(dialog).toHaveTextContent('The job record stays in Activity');
  fireEvent.click(within(dialog).getByRole('button', {name: 'Cancel'}));
  expect(api.request).not.toHaveBeenCalledWith('/queries/run-a', {method: 'DELETE'});
  expect(rows()).toHaveLength(3);

  fireEvent.click(screen.getByRole('button', {name: 'Actions for “First question”'}));
  fireEvent.click(screen.getByRole('menuitem', {name: 'Delete from history'}));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {name: 'Delete'}));
  await waitFor(() => expect(api.request).toHaveBeenCalledWith('/queries/run-a', {method: 'DELETE'}));
  await waitFor(() => expect(rows().map(row => row.dataset.runId)).toEqual(['run-b', 'run-c']));
  expect(vi.mocked(api.request).mock.calls.filter(([path]) => path === '/queries?limit=50&offset=0')).toHaveLength(2);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(rows()[0]).toHaveAttribute('aria-current', 'true');
  expect(rows()[0]).toHaveFocus();
  expect(screen.getByText('Second question', {selector: '.pg-question'})).toBeInTheDocument();
  expect(location.search).toBe('?run=run-b');
  expect(screen.getByText('Deleted “First question” from history.')).toBeInTheDocument();
});

it('keeps the confirmation open with the error when deletion fails', async () => {
  const {ApiError} = await vi.importActual<typeof import('../../api')>('../../api');
  serve({runs: [makeRun('run-a', 'First question')], extra: (_path, options) => {
    if (options?.method === 'DELETE') throw new ApiError('WORKSPACE_BUSY', 'Workspace is busy', 409);
    return undefined;
  }});
  render(<Playground ready/>);
  fireEvent.click(await screen.findByRole('button', {name: 'Actions for “First question”'}));
  fireEvent.click(screen.getByRole('menuitem', {name: 'Delete from history'}));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {name: 'Delete'}));
  expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('Workspace is busy');
  expect(rows()).toHaveLength(1);
});

it('gates submission on the cost acknowledgement and sends the composer body', async () => {
  serve({snapshots: [{snapshot_id: 'snap-1', versions: {doc: 'v1'}}], extra: path => path === '/jobs/job-new' ? {id: 'job-new', kind: 'query', state: 'running', stage: 'querying'} : undefined});
  vi.mocked(submit).mockResolvedValue({job_id: 'job-new'});
  render(<Playground ready/>);
  const question = screen.getByLabelText('Question');
  const run = screen.getByRole('button', {name: 'Run query'});
  fireEvent.change(question, {target: {value: '  How long is annual leave?  '}});
  await screen.findByRole('option', {name: /snap-1/});
  fireEvent.change(screen.getByLabelText('Query snapshot'), {target: {value: 'snap-1'}});
  fireEvent.click(screen.getByRole('radio', {name: 'Vector'}));
  fireEvent.change(screen.getByLabelText('Top k'), {target: {value: '8'}});
  expect(run).toBeDisabled();
  fireEvent.keyDown(question, {key: 'Enter', ctrlKey: true});
  expect(submit).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Allow answer generation (may incur cost)')).toHaveFocus();

  fireEvent.click(screen.getByLabelText('Allow answer generation (may incur cost)'));
  expect(run).toBeEnabled();
  fireEvent.keyDown(question, {key: 'Enter'});
  expect(submit).not.toHaveBeenCalled();
  fireEvent.keyDown(question, {key: 'Enter', metaKey: true});
  await waitFor(() => expect(submit).toHaveBeenCalledWith('/queries', {question: 'How long is annual leave?', tool: 'vector', output: 'answer', top_k: 8, snapshot_id: 'snap-1'}));
  expect(submit).toHaveBeenCalledTimes(1);
  expect(await screen.findByRole('heading', {name: 'New execution'})).toBeInTheDocument();
  expect(screen.getByLabelText('Allow answer generation (may incur cost)')).not.toBeChecked();
  expect(screen.getByLabelText('Question')).toHaveValue('  How long is annual leave?  ');
  expect(await screen.findByText('running', {selector: '.job strong'})).toBeInTheDocument();
  expect(within(screen.getByRole('list', {name: 'Saved queries'})).getByRole('button', {name: /^How long is annual leave\?/})).toHaveAttribute('aria-current', 'true');
});

it('runs chunks-only retrieval without the cost acknowledgement and stays disabled until ready', async () => {
  serve({extra: path => path.startsWith('/jobs/') ? {id: 'job-c', kind: 'query', state: 'queued', stage: 'queued'} : undefined});
  vi.mocked(submit).mockResolvedValue({job_id: 'job-c'});
  const {rerender} = render(<Playground ready={false}/>);
  fireEvent.change(screen.getByLabelText('Question'), {target: {value: 'Which pumps?'}});
  fireEvent.change(screen.getByLabelText('Output'), {target: {value: 'chunks'}});
  expect(screen.queryByLabelText('Allow answer generation (may incur cost)')).not.toBeInTheDocument();
  expect(screen.getByRole('button', {name: 'Run query'})).toBeDisabled();
  expect(screen.getByRole('link', {name: 'Open setup'})).toHaveAttribute('href', '#Setup');
  rerender(<Playground ready/>);
  fireEvent.click(screen.getByRole('button', {name: 'Run query'}));
  await waitFor(() => expect(submit).toHaveBeenCalledWith('/queries', {question: 'Which pumps?', tool: 'graph', output: 'chunks', top_k: 5, snapshot_id: null}));
});

it('shows submission errors as alerts', async () => {
  serve();
  vi.mocked(submit).mockRejectedValue(new Error('Resolve the previous unconfirmed request before submitting changed input.'));
  render(<Playground ready/>);
  fireEvent.change(screen.getByLabelText('Question'), {target: {value: 'Q'}});
  fireEvent.change(screen.getByLabelText('Output'), {target: {value: 'chunks'}});
  fireEvent.click(screen.getByRole('button', {name: 'Run query'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('Resolve the previous');
});

it('opens the saved execution when the submitted job completes and refreshes history', async () => {
  const saved = makeRun('run-new', 'What material does P7 use?');
  let items: Run[] = [];
  serve({runs: () => items, extra: path => {
    if (path !== '/jobs/job-1') return undefined;
    items = [saved];
    return {id: 'job-1', kind: 'query', state: 'completed', stage: 'completed', result_ref: {kind: 'query', id: 'run-new'}};
  }});
  vi.mocked(submit).mockResolvedValue({job_id: 'job-1'});
  render(<Playground ready/>);
  fireEvent.change(screen.getByLabelText('Question'), {target: {value: 'What material does P7 use?'}});
  fireEvent.click(screen.getByLabelText('Allow answer generation (may incur cost)'));
  fireEvent.click(screen.getByRole('button', {name: 'Run query'}));
  expect(await screen.findByRole('heading', {name: 'Saved execution'})).toBeInTheDocument();
  expect(screen.getByText('completed', {selector: '.job strong'})).toBeInTheDocument();
  expect(location.search).toBe('?run=run-new');
  await waitFor(() => expect(rows().map(row => row.dataset.runId)).toEqual(['run-new']));
  expect(rows()[0]).toHaveAttribute('aria-current', 'true');
  expect(screen.getByRole('button', {name: 'Chunk 1'})).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('Query completed. Saved execution opened.')).toBeInTheDocument();
});

it('renders the answer as paragraphs whose citation chips select evidence; unknown citations and HTML stay text', async () => {
  const run = makeRun('run-cite', 'Q', {answer: 'Steel housings [chunk-a] <script>window.bad=true</script>.\n\nService every 90 days [chunk-b] [unknown-id].\n\n- first point\n- second point'});
  serve({runs: [run]});
  history.replaceState(null, '', '/?run=run-cite');
  const {container} = render(<Playground ready/>);
  await screen.findByRole('heading', {name: 'Saved execution'});
  const answer = container.querySelector('.pg-answer')!;
  expect(answer.querySelectorAll('p')).toHaveLength(2);
  expect(answer.querySelectorAll('li')).toHaveLength(2);
  expect(answer.textContent).toContain('[unknown-id]');
  expect(container.querySelector('script')).toBeNull();
  expect(screen.queryByRole('button', {name: 'Citation 3'})).not.toBeInTheDocument();
  expect(screen.getByRole('button', {name: 'Chunk 1'})).toHaveAttribute('aria-expanded', 'true');

  fireEvent.click(screen.getByRole('tab', {name: /^Facts/}));
  fireEvent.click(screen.getByRole('button', {name: 'Citation 2'}));
  expect(screen.getByRole('tab', {name: /^Chunks/})).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('button', {name: 'Chunk 2'})).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('button', {name: 'Chunk 1'})).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByText('Maintenance happens every 90 days.', {exact: true})).toBeInTheDocument();
  expect(screen.getByRole('button', {name: 'Citation 2'})).toHaveAttribute('data-active');
});

it('shows a no-evidence result with its heading', async () => {
  serve({runs: [makeRun('run-empty', 'Nothing', {status: 'no_evidence', output: 'chunks', answer: null, chunks: []})]});
  history.replaceState(null, '', '/?run=run-empty');
  render(<Playground ready/>);
  expect(await screen.findByRole('heading', {name: 'No evidence found'})).toBeInTheDocument();
  expect(screen.getByRole('heading', {name: 'No chunks retrieved'})).toBeInTheDocument();
  expect(screen.getByText('No evidence', {selector: '.badge'})).toBeInTheDocument();
});

it('fills the composer from an example question and starts a new query from history', async () => {
  serve({runs: [makeRun('run-a', 'First question')]});
  history.replaceState(null, '', '/?run=run-a');
  render(<Playground ready/>);
  await screen.findByRole('heading', {name: 'Saved execution'});
  fireEvent.click(screen.getByRole('button', {name: 'New query'}));
  expect(location.search).toBe('');
  expect(screen.getByLabelText('Question')).toHaveFocus();
  fireEvent.click(screen.getByRole('button', {name: EXAMPLES[1]}));
  expect(screen.getByLabelText('Question')).toHaveValue(EXAMPLES[1]);
  expect(screen.getByLabelText('Question')).toHaveFocus();
});

it('loads more snapshots for the composer', async () => {
  serve({snapshots: Array.from({length: 60}, (_, index) => ({snapshot_id: 'snapshot-' + String(index).padStart(2, '0'), versions: {}}))});
  render(<Playground ready/>);
  await screen.findByRole('option', {name: /snapshot-00/});
  expect(screen.queryByRole('option', {name: /snapshot-55/})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'More snapshots'}));
  await waitFor(() => expect(api.request).toHaveBeenCalledWith('/snapshots?limit=50&offset=50'));
  expect(await screen.findByRole('option', {name: /snapshot-55/})).toBeInTheDocument();
  expect(screen.queryByRole('button', {name: 'More snapshots'})).not.toBeInTheDocument();
});

it('offers earlier questions while typing in the composer', async () => {
  serve({runs: [makeRun('run-a', 'Which vendors handle cold storage?'), makeRun('run-b', 'Who owns SOP-5?')]});
  render(<Playground ready/>);
  await screen.findByText('Who owns SOP-5?');
  const question = screen.getByRole('combobox', {name: 'Question'});
  fireEvent.change(question, {target: {value: 'cold'}});
  const list = await screen.findByRole('listbox', {name: 'Earlier questions'});
  expect(within(list).getAllByRole('option').map(option => option.textContent)).toEqual(['Which vendors handle cold storage?']);
  fireEvent.keyDown(question, {key: 'ArrowDown'});
  fireEvent.keyDown(question, {key: 'Enter'});
  expect(question).toHaveValue('Which vendors handle cold storage?');
  expect(screen.queryByRole('listbox', {name: 'Earlier questions'})).toBeNull();
});
