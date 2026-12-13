/* Bounded ForceAtlas2 runs. Prefers graphology's Web Worker supervisor; falls back to short synchronous
   batches on animation frames when a worker cannot start (no Worker support, or a Content-Security-Policy
   without `worker-src blob:` — the supervisor spawns its worker from a blob URL). Pinned nodes carry
   `fixed: true`, which ForceAtlas2 reads when a run starts, so they never move. */
import forceAtlas2 from 'graphology-layout-forceatlas2';
import FA2LayoutSupervisor from 'graphology-layout-forceatlas2/worker';
import type {ExplorerGraph} from './graphModel';

export type LayoutMode = 'worker' | 'main' | 'idle';
export type LayoutRun = {stop(): void; mode(): LayoutMode};
export type LayoutOptions = {
  /** Hard bound on the run (default 3 s). */
  durationMs?: number;
  /** Called once when the run ends on its own or through stop(). */
  onStop?: () => void;
  /** Set false to skip the worker (tests, or after a worker already failed). */
  useWorker?: boolean;
  /** How long to wait for the first worker iteration before falling back (default 700 ms). */
  workerTimeoutMs?: number;
};

const CHECK_INTERVAL = 250;
const STABLE_RATIO = 0.002;

/** Strong (linear) gravity keeps disconnected components and isolated entities near the main cluster,
 *  so "fit" frames the graph instead of a few far-flung outliers. */
export function layoutSettings(order: number) {
  return {...forceAtlas2.inferSettings(order), strongGravityMode: true, gravity: 0.4, barnesHutOptimize: order > 400};
}

const nextFrame = (callback: () => void) =>
  typeof requestAnimationFrame === 'function' ? {raf: requestAnimationFrame(callback)} : {timeout: setTimeout(callback, 16)};
type Frame = ReturnType<typeof nextFrame>;
function cancelFrame(frame: Frame | null) {
  if (!frame) return;
  if ('raf' in frame && frame.raf !== undefined) cancelAnimationFrame(frame.raf);
  if ('timeout' in frame) clearTimeout(frame.timeout);
}

function positions(graph: ExplorerGraph) {
  const map = new Map<string, [number, number]>();
  graph.forEachNode((node, {x, y}) => map.set(node, [x, y]));
  return map;
}

/** Mean node displacement since `previous`, relative to the drawing's span. */
export function movement(graph: ExplorerGraph, previous: Map<string, [number, number]>) {
  let total = 0, count = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  graph.forEachNode((node, {x, y}) => {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    const before = previous.get(node);
    if (!before) return;
    total += Math.hypot(x - before[0], y - before[1]);
    count++;
  });
  const span = Math.max(1e-6, maxX - minX, maxY - minY);
  return count ? total / count / span : 0;
}

let workerUnavailable = false;

export function runLayout(graph: ExplorerGraph, options: LayoutOptions = {}): LayoutRun {
  const duration = options.durationMs ?? 3000;
  const settings = layoutSettings(graph.order);
  const started = Date.now();
  let mode: LayoutMode = 'idle';
  let done = false;
  let supervisor: FA2LayoutSupervisor | null = null;
  let frame: Frame | null = null;
  let progressed = false;
  let previous = positions(graph);
  const onUpdate = () => { progressed = true; };

  const finish = () => {
    if (done) return;
    done = true;
    mode = 'idle';
    clearInterval(check);
    clearTimeout(watchdog);
    cancelFrame(frame);
    graph.off('eachNodeAttributesUpdated', onUpdate);
    supervisor?.kill();
    supervisor = null;
    options.onStop?.();
  };

  const mainThread = () => {
    supervisor?.kill();
    supervisor = null;
    if (done) return;
    mode = 'main';
    const step = () => {
      if (done) return;
      forceAtlas2.assign(graph, {iterations: 3, settings, getEdgeWeight: null});
      frame = nextFrame(step);
    };
    frame = nextFrame(step);
  };

  const check = setInterval(() => {
    const elapsed = Date.now() - started;
    const moved = movement(graph, previous);
    previous = positions(graph);
    if (elapsed >= duration || (elapsed >= 900 && moved < STABLE_RATIO)) finish();
  }, CHECK_INTERVAL);

  let watchdog: ReturnType<typeof setTimeout> | undefined;
  if (graph.order < 2) {
    setTimeout(finish, 0);
  } else if (options.useWorker === false || workerUnavailable || typeof Worker === 'undefined') {
    mainThread();
  } else {
    try {
      graph.on('eachNodeAttributesUpdated', onUpdate);
      supervisor = new FA2LayoutSupervisor(graph, {settings, getEdgeWeight: null});
      supervisor.start();
      mode = 'worker';
      // A CSP-blocked or crashed worker never posts back: switch to the main thread.
      watchdog = setTimeout(() => {
        if (progressed || done) return;
        workerUnavailable = true;
        mainThread();
      }, options.workerTimeoutMs ?? 700);
    } catch {
      workerUnavailable = true;
      mainThread();
    }
  }

  return {stop: finish, mode: () => mode};
}

/** Test hook: forget a previous worker failure. */
export function resetWorkerAvailability() { workerUnavailable = false; }
