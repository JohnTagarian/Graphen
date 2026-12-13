/* WebGL graph canvas (Sigma.js 4 + Graphology). Isolated so tests can replace it: jsdom has no WebGL.
   Owns the Sigma instance, hover/selection highlighting (Sigma item states + reducers), node drag-to-pin,
   double-click expansion and bounded ForceAtlas2 runs. Everything it shows is also reachable from the
   insight rail, search and inspector, which are keyboard-operable. */
import {useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref} from 'react';
import type SigmaRenderer from 'sigma';
import type {Attributes} from 'graphology-types';
import type {CameraState, EdgeDisplayData, NodeDisplayData} from 'sigma/types';
import type {EdgeAttrs, ExplorerGraph, NodeAttrs} from './graphModel';
import {runLayout, type LayoutRun} from './layout';
import type {Selection} from './types';

export type GraphCanvasHandle = {
  fit(): void;
  zoomIn(): void;
  zoomOut(): void;
  /** Centre the camera on a node (no animation under prefers-reduced-motion). */
  focusNode(id: string): void;
  /** Run ForceAtlas2 again for a bounded time; pinned nodes stay in place. */
  relayout(durationMs?: number): void;
};

export type GraphCanvasProps = {
  graph: ExplorerGraph;
  selection: Selection | null;
  /** Text alternative for the canvas (the same summary the page announces). */
  label: string;
  onSelect(selection: Selection | null): void;
  onExpand(node: string): void;
  onPinsChange(): void;
  onLayoutChange?(running: boolean): void;
  ref?: Ref<GraphCanvasHandle>;
};

type ItemState = {isSelected: boolean};
type Renderer = SigmaRenderer<NodeAttrs, EdgeAttrs, Attributes, ItemState, ItemState>;

/* Canvas colours mirror the style.css tokens (WebGL cannot read CSS variables). */
const TEXT = '#283447';
const ACCENT = '#4f46e5';
const EDGE_ACTIVE = '#5f6b7e';
const NODE_DIM = '#e3e7ee';
const EDGE_DIM = '#eceff5';
const FONT = '"IBM Plex Sans", system-ui, sans-serif';
const HOME: CameraState = {x: 0.5, y: 0.5, angle: 0, ratio: 1};

/** Sigma reads WebGL 2 globals while its module evaluates. Loading it lazily keeps it out of the main
    bundle and turns "no WebGL 2" into a readable message instead of a broken app. */
async function loadEngine() {
  const [core, rendering] = await Promise.all([import('sigma'), import('sigma/rendering')]);
  return {
    Sigma: core.default,
    primitives: {
      nodes: {label: {font: {family: FONT}}},
      edges: {paths: [rendering.pathLine(), rendering.pathCurved(), rendering.pathLoop()], extremities: [rendering.extremityArrow()]},
    },
    styles: {
      nodes: {...core.DEFAULT_STYLES.nodes, labelColor: TEXT, labelSize: 12},
      edges: {...core.DEFAULT_STYLES.edges, path: 'straight', parallelPath: 'curved', selfLoopPath: 'loop', head: 'arrow'},
    },
  };
}
type Engine = Awaited<ReturnType<typeof loadEngine>>;
let engine: Promise<Engine> | null = null;
const getEngine = () => engine ??= loadEngine().catch(error => { engine = null; throw error; });

function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function GraphCanvas({graph, selection, label, onSelect, onExpand, onPinsChange, onLayoutChange, ref}: GraphCanvasProps) {
  const container = useRef<HTMLDivElement>(null);
  const sigmaRef = useRef<Renderer | null>(null);
  const layout = useRef<LayoutRun | null>(null);
  const hovered = useRef<string | null>(null);
  const selected = useRef<Selection | null>(selection);
  const lit = useRef({nodes: new Set<string>(), edges: new Set<string>()});
  const marked = useRef<Selection | null>(null);
  const latest = useRef({onSelect, onExpand, onPinsChange, onLayoutChange});
  const [failure, setFailure] = useState('');
  useLayoutEffect(() => { latest.current = {onSelect, onExpand, onPinsChange, onLayoutChange}; });

  /** Focus = hovered node, else the selected node or edge: it and its neighbourhood stay bright, the rest dims. */
  function highlight() {
    const sigma = sigmaRef.current;
    if (!sigma) return;
    const nodes = new Set<string>(), edges = new Set<string>();
    const around = (node: string) => {
      nodes.add(node);
      graph.forEachEdge(node, (edge, _, source, target) => { edges.add(edge); nodes.add(source); nodes.add(target); });
    };
    const current = selected.current;
    if (hovered.current && graph.hasNode(hovered.current)) around(hovered.current);
    else if (current?.kind === 'node' && graph.hasNode(current.id)) around(current.id);
    else if (current?.kind === 'edge' && graph.hasEdge(current.id)) {
      edges.add(current.id);
      nodes.add(graph.source(current.id));
      nodes.add(graph.target(current.id));
    }
    const previous = lit.current;
    const off = (before: Set<string>, after: Set<string>, exists: (key: string) => boolean) => [...before].filter(key => !after.has(key) && exists(key));
    const on = (before: Set<string>, after: Set<string>) => [...after].filter(key => !before.has(key));
    const nodesOff = off(previous.nodes, nodes, key => graph.hasNode(key)), edgesOff = off(previous.edges, edges, key => graph.hasEdge(key));
    if (nodesOff.length) sigma.setNodesState(nodesOff, {isHighlighted: false});
    if (edgesOff.length) sigma.setEdgesState(edgesOff, {isHighlighted: false});
    const nodesOn = on(previous.nodes, nodes), edgesOn = on(previous.edges, edges);
    if (nodesOn.length) sigma.setNodesState(nodesOn, {isHighlighted: true});
    if (edgesOn.length) sigma.setEdgesState(edgesOn, {isHighlighted: true});
    lit.current = {nodes, edges};
  }

  function markSelection() {
    const sigma = sigmaRef.current;
    if (!sigma) return;
    const before = marked.current, after = selected.current;
    if (before?.kind === 'node' && graph.hasNode(before.id)) sigma.setNodeState(before.id, {isSelected: false});
    if (before?.kind === 'edge' && graph.hasEdge(before.id)) sigma.setEdgeState(before.id, {isSelected: false});
    if (after?.kind === 'node' && graph.hasNode(after.id)) sigma.setNodeState(after.id, {isSelected: true});
    if (after?.kind === 'edge' && graph.hasEdge(after.id)) sigma.setEdgeState(after.id, {isSelected: true});
    marked.current = after;
  }

  function relayout(durationMs = 2500) {
    const sigma = sigmaRef.current;
    if (!sigma) return;
    layout.current?.stop();
    sigma.setCustomBBox(null);
    latest.current.onLayoutChange?.(true);
    const run = runLayout(graph, {durationMs, onStop: () => {
      if (layout.current === run) layout.current = null;
      latest.current.onLayoutChange?.(false);
    }});
    layout.current = run;
  }

  /** Create the renderer for this graph; returns its teardown, or null when WebGL cannot start. */
  function mount({Sigma, primitives, styles}: Engine, element: HTMLDivElement): (() => void) | null {
    const reduced = prefersReducedMotion();
    let sigma: Renderer;
    try {
      sigma = new Sigma<NodeAttrs, EdgeAttrs, Attributes, ItemState, ItemState>(graph, element, {
        primitives,
        styles,
        customNodeState: {isSelected: false},
        customEdgeState: {isSelected: false},
        settings: {
          itemSizesReference: 'screen',
          enableNodeDrag: true,
          enableEdgeEvents: true,
          renderEdgeLabels: true,
          labelRenderedSizeThreshold: 9,
          labelDensity: 0.8,
          stagePadding: 40,
          minCameraRatio: 0.05,
          maxCameraRatio: 6,
          enableCameraRotation: false,
          enableCameraMouseRotation: false,
          allowInvalidContainer: true,
          ...(reduced ? {zoomDuration: 0, inertiaDuration: 0, doubleClickZoomingDuration: 0} : {}),
        },
        nodeReducer: (_key, data, _attrs, state, graphState): Partial<NodeDisplayData> => {
          if (state.isSelected) return {size: data.size + 3, labelVisibility: 'visible', depth: 'topNodes', zIndex: 2};
          if (graphState.hasHighlighted && !state.isHighlighted) return {color: NODE_DIM, labelVisibility: 'hidden', zIndex: 0};
          if (graphState.hasHighlighted) return {labelVisibility: 'visible', depth: 'topNodes', zIndex: 1};
          return {};
        },
        edgeReducer: (_key, data, _attrs, state, graphState): Partial<EdgeDisplayData> => {
          if (state.isSelected) return {color: ACCENT, size: data.size + 1.5, labelVisibility: 'visible', depth: 'topEdges', zIndex: 2};
          if (state.isHovered) return {color: EDGE_ACTIVE, labelVisibility: 'visible', depth: 'topEdges', zIndex: 1};
          // Neighbourhood edges stay bright but unlabelled so relation names don't collide with node labels;
          // hover or select an edge to read its relation.
          if (graphState.hasHighlighted && state.isHighlighted) return {color: EDGE_ACTIVE, label: null, depth: 'topEdges', zIndex: 1};
          if (graphState.hasHighlighted) return {color: EDGE_DIM, label: null};
          return {label: null};
        },
      });
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
      return null;
    }
    setFailure('');
    sigmaRef.current = sigma;
    lit.current = {nodes: new Set(), edges: new Set()};
    marked.current = null;

    sigma.on('clickNode', ({node}) => latest.current.onSelect({kind: 'node', id: node}));
    sigma.on('clickEdge', ({edge}) => latest.current.onSelect({kind: 'edge', id: edge}));
    sigma.on('clickStage', () => latest.current.onSelect(null));
    sigma.on('doubleClickNode', payload => {
      payload.preventSigmaDefault();
      latest.current.onExpand(payload.node);
    });
    sigma.on('doubleClickEdge', payload => payload.preventSigmaDefault());
    sigma.on('enterNode', ({node}) => { hovered.current = node; highlight(); });
    sigma.on('leaveNode', () => { hovered.current = null; highlight(); });
    sigma.on('nodeDragStart', () => {
      // A drag stops the layout and freezes the framing, so the drawing does not rescale under the pointer.
      layout.current?.stop();
      if (!sigma.getCustomBBox()) sigma.setCustomBBox(sigma.getBBox());
    });
    sigma.on('nodeDragEnd', ({node}) => {
      if (!graph.hasNode(node)) return;
      graph.setNodeAttribute(node, 'fixed', true);
      latest.current.onPinsChange();
    });

    // Merges add items without a highlight state: refresh it once per frame batch.
    let pending = 0;
    const changed = () => {
      if (pending) return;
      pending = requestAnimationFrame(() => { pending = 0; markSelection(); highlight(); });
    };
    graph.on('nodeAdded', changed);
    graph.on('edgeAdded', changed);

    // Sigma only listens to window resizes; panes open and close without one.
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => sigma.scheduleRender()) : null;
    observer?.observe(element);

    markSelection();
    highlight();
    relayout(3000);

    return () => {
      if (pending) cancelAnimationFrame(pending);
      graph.off('nodeAdded', changed);
      graph.off('edgeAdded', changed);
      observer?.disconnect();
      layout.current?.stop();
      layout.current = null;
      sigma.kill();
      sigmaRef.current = null;
    };
  }

  // One renderer per graph object: a new base graph (filters, limit, snapshot) builds a new instance.
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let disposed = false;
    let teardown: (() => void) | null = null;
    getEngine().then(
      loaded => { if (!disposed) teardown = mount(loaded, element); },
      error => { if (!disposed) setFailure(error instanceof Error ? error.message : String(error)); },
    );
    return () => {
      disposed = true;
      teardown?.();
    };
  }, [graph]);

  useEffect(() => {
    selected.current = selection;
    markSelection();
    highlight();
  }, [selection, graph]);

  function moveCamera(state: Partial<CameraState>) {
    const camera = sigmaRef.current?.getCamera();
    if (!camera) return;
    void camera.animate(state, {duration: prefersReducedMotion() ? 0 : 300});
  }

  useImperativeHandle(ref, () => ({
    fit() {
      sigmaRef.current?.setCustomBBox(null);
      moveCamera(HOME);
    },
    zoomIn() {
      const camera = sigmaRef.current?.getCamera();
      if (camera) moveCamera({ratio: camera.getBoundedRatio(camera.ratio / 1.5)});
    },
    zoomOut() {
      const camera = sigmaRef.current?.getCamera();
      if (camera) moveCamera({ratio: camera.getBoundedRatio(camera.ratio * 1.5)});
    },
    focusNode(id: string) {
      const sigma = sigmaRef.current;
      if (!sigma || !graph.hasNode(id)) return;
      const {x, y} = graph.getNodeAttributes(id);
      const target = sigma.graphToFramedGraph({x, y});
      moveCamera({x: target.x, y: target.y, ratio: Math.min(sigma.getCamera().ratio, 0.6)});
    },
    relayout,
  }));

  return <>
    <div ref={container} className="gx-canvas" role="img" aria-label={label}/>
    {failure && <div className="gx-canvas-failure" role="alert">
      <strong>The graph canvas could not start.</strong> Your browser may not support WebGL 2.
      The insight lists, search and inspector still work. <span className="muted">({failure})</span>
    </div>}
  </>;
}
