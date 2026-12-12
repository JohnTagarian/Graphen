import {act, render, screen} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {App, type Status} from './App';
import {api} from './api';

const offlineWorkspace: Status = {
  workspace_id: 'workspace',
  name: 'Test workspace',
  setup_state: 'ready',
  active_generation: 'generation',
  embedding_pinned: true,
  worker_alive: false,
  checks: [],
};

beforeEach(() => {
  vi.restoreAllMocks();
  history.replaceState(null, '', '/#Overview');
});

it('only reports an offline worker after the status request succeeds', async () => {
  let reportStatus!: (status: Status) => void;
  vi.spyOn(api, 'request').mockReturnValue(new Promise<Status>(resolve => {
    reportStatus = resolve;
  }));

  render(<App/>);
  expect(screen.getByText('Setup connecting')).toBeVisible();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();

  act(() => reportStatus(offlineWorkspace));
  expect(await screen.findByText('Worker offline.')).toBeVisible();
  expect(screen.getByText('Setup ready')).toBeVisible();
});

it('retains the worker notice and focuses the new heading after navigation', async () => {
  vi.spyOn(api, 'request').mockImplementation(async path => (
    path === '/status' ? offlineWorkspace : {items: []}
  ));
  render(<App/>);
  await screen.findByText('Worker offline.');

  act(() => {
    history.replaceState(null, '', '/#Activity');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });

  expect(screen.getByRole('link', {name: 'Activity'})).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('heading', {name: 'Activity'})).toHaveFocus();
  expect(screen.getByText('Worker offline.')).toBeVisible();
  expect(document.title).toBe('Activity | Graphen Studio');
});

it('keeps a source deep link while setup is pending', async () => {
  history.replaceState(null, '', '/#Inspector?document_id=pump&version=v1&index=12');
  vi.spyOn(api, 'request').mockResolvedValue({...offlineWorkspace, setup_state:'new'});
  render(<App/>);
  expect(await screen.findByRole('heading', {name:'Document Inspector'})).toBeVisible();
  expect(screen.getByRole('link', {name:'Graph Explorer'})).toHaveAttribute('href','#Explorer');
  expect(screen.getByRole('link', {name:'Open setup'})).toBeVisible();
});
