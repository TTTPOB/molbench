import ELK from 'elkjs/lib/elk-api.js';
import type { ElkNode, ElkExtendedEdge } from 'elkjs/lib/elk-api.js';
import workerUrl from 'elkjs/lib/elk-worker.min.js?url';

type ElkEngine = InstanceType<typeof ELK>;
type LayoutGraph = ElkNode & { children: ElkNode[]; edges: ElkExtendedEdge[] };

function nativeLayout(elk: ElkEngine, graph: LayoutGraph) { return elk.layout(graph); }

interface GraphEngine {
  ready: Promise<ElkNode>;
  layout: (graph: LayoutGraph) => ReturnType<typeof nativeLayout>;
  rejectFailure: (reason?: unknown) => void;
  dispose: () => void;
}
let engine: GraphEngine | null = null;
let platformFactory = browserEngine;

function browserEngine(rejectFailure: GraphEngine['rejectFailure']) {
  const worker = new Worker(workerUrl);
  const fail = (event: ErrorEvent | MessageEvent) => {
    event.preventDefault();
    const error: unknown = 'error' in event ? event.error : undefined;
    const message = 'message' in event ? event.message : undefined;
    rejectFailure(error || new Error(message || 'GRAPH_LAYOUT_WORKER_FAILED'));
  };
  worker.addEventListener('error', fail);
  worker.addEventListener('messageerror', fail);
  const elk = new ELK({ workerFactory: () => worker });
  return { elk, dispose: () => elk.terminateWorker() };
}

// Hosts without Web Workers can supply ELK's native platform implementation.
export function setCloningGraphPlatformFactory(factory: typeof browserEngine = browserEngine) {
  disposeCloningGraphEngine();
  platformFactory = factory;
}

function currentEngine() {
  if (engine) return engine;
  const { promise: failure, reject: rejectFailure } = Promise.withResolvers<never>();
  const { elk, dispose } = platformFactory(rejectFailure);
  // ELK owns request ids and response routing. Only transport failures need
  // a separate rejection: elk-api does not reject pending work on Worker.error.
  const layout = (graph: LayoutGraph) => Promise.race([nativeLayout(elk, graph), failure]);
  const ready = layout({ id: 'molbench-graph-warmup', children: [], edges: [] });
  engine = { ready, layout, rejectFailure, dispose };
  return engine;
}

export function warmCloningGraphEngine() { return currentEngine().ready; }

export async function layoutCloningGraph(graph: LayoutGraph) {
  const current = currentEngine();
  await current.ready;
  const result = await current.layout(graph);
  const { children, edges } = result;
  if (!Array.isArray(children) || !Array.isArray(edges)) throw new Error('GRAPH_LAYOUT_INVALID_RESULT');
  const positioned = children.map(child => {
    const { x, y } = child;
    if (typeof x !== 'number' || typeof y !== 'number') throw new Error('GRAPH_LAYOUT_INVALID_POSITION');
    return { ...child, x, y };
  });
  return { ...result, children: positioned, edges };
}

export function disposeCloningGraphEngine() {
  if (!engine) return;
  engine.rejectFailure(new Error('GRAPH_LAYOUT_WORKER_DISPOSED'));
  engine.dispose();
  engine = null;
}
