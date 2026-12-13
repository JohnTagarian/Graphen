import {render, screen} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {GraphCanvas} from './GraphCanvas';
import {buildGraph} from './graphModel';

it('explains the fallback instead of crashing when WebGL 2 is unavailable, and unmounts cleanly', async () => {
  const graph = buildGraph({nodes: [{id: 'a', name: 'Alpha', type: 'Company', degree: 1, mentions: 1, documents: 1}], edges: [], truncated: false});
  const {unmount} = render(<GraphCanvas graph={graph} selection={null} label="Showing 1 entity and 0 links."
    onSelect={vi.fn()} onExpand={vi.fn()} onPinsChange={vi.fn()}/>);
  expect(screen.getByRole('img', {name: 'Showing 1 entity and 0 links.'})).toBeInTheDocument();
  expect(await screen.findByRole('alert')).toHaveTextContent('The graph canvas could not start');
  unmount();
});
