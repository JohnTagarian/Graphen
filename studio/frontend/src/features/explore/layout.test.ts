import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {buildGraph} from './graphModel';
import {resetWorkerAvailability, runLayout} from './layout';
import type {Subgraph} from './types';

function sample() {
  const ids = Array.from({length: 12}, (_, index) => 'n' + index);
  const subgraph: Subgraph = {
    nodes: ids.map((id, index) => ({id, name: id, type: index % 2 ? 'A' : 'B', degree: 12 - index, mentions: 1, documents: 1})),
    edges: ids.slice(1).map((id, index) => ({id: 'e' + index, source: ids[index], target: id, relation: 'R', count: 1, evidence: []})),
    truncated: false,
  };
  const graph = buildGraph(subgraph);
  graph.mergeNodeAttributes('n3', {fixed: true});
  return graph;
}
const position = (graph: ReturnType<typeof sample>, node: string) => {
  const {x, y} = graph.getNodeAttributes(node);
  return [x, y];
};

beforeEach(() => {
  vi.useFakeTimers();
  resetWorkerAvailability();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('runs on the main thread without Worker support, leaves pinned nodes in place and stops within its bound', () => {
  vi.stubGlobal('Worker', undefined);
  const graph = sample();
  const pinned = position(graph, 'n3'), free = position(graph, 'n5');
  const onStop = vi.fn();
  const run = runLayout(graph, {durationMs: 1000, onStop});
  expect(run.mode()).toBe('main');
  vi.advanceTimersByTime(400);
  // ForceAtlas2 round-trips positions through Float32Array: a pinned node only gains float32 rounding.
  position(graph, 'n3').forEach((value, index) => expect(value).toBeCloseTo(pinned[index], 4));
  expect(position(graph, 'n5')).not.toEqual(free);
  vi.advanceTimersByTime(1000);
  expect(onStop).toHaveBeenCalledTimes(1);
  expect(run.mode()).toBe('idle');
  const settled = position(graph, 'n5');
  vi.advanceTimersByTime(1000);
  expect(position(graph, 'n5')).toEqual(settled);
});

it('stops on request and notifies once', () => {
  vi.stubGlobal('Worker', undefined);
  const graph = sample();
  const onStop = vi.fn();
  const run = runLayout(graph, {durationMs: 5000, onStop});
  vi.advanceTimersByTime(100);
  run.stop();
  run.stop();
  const stopped = position(graph, 'n5');
  vi.advanceTimersByTime(1000);
  expect(position(graph, 'n5')).toEqual(stopped);
  expect(onStop).toHaveBeenCalledTimes(1);
});

it('falls back to the main thread when the worker never answers (for example a CSP-blocked blob worker)', () => {
  const terminate = vi.fn();
  vi.stubGlobal('Worker', class { addEventListener() {} postMessage() {} terminate = terminate; });
  vi.stubGlobal('URL', Object.assign(URL, {createObjectURL: () => 'blob:test', revokeObjectURL: () => {}}));
  const graph = sample();
  const free = position(graph, 'n5');
  const run = runLayout(graph, {durationMs: 3000, workerTimeoutMs: 500});
  expect(run.mode()).toBe('worker');
  vi.advanceTimersByTime(450);
  expect(position(graph, 'n5')).toEqual(free);
  vi.advanceTimersByTime(300);
  expect(run.mode()).toBe('main');
  expect(terminate).toHaveBeenCalled();
  vi.advanceTimersByTime(200);
  expect(position(graph, 'n5')).not.toEqual(free);
  run.stop();
});
