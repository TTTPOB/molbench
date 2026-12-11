import { analyzeEditBiology } from '@molbench/core/biologicalChecks';
import { analysisInputKey } from '@molbench/utils/annotatedSequence';

const pending: { status: 'pending'; checks: null } = { status: 'pending', checks: null };
type BiologyState = ReturnType<ReturnType<typeof import('@molbench/core/document/controller').createCollabController>['getState']>;
type BiologyInput = Pick<BiologyState, 'draft' | 'project'>;
type BiologyResult = typeof pending | { status: 'ready'; checks: ReturnType<typeof analyzeEditBiology> } | { status: 'error'; checks: null; error: string };
const dependencies = ({ draft, project }: BiologyInput): readonly unknown[] | null | undefined => draft && [draft.baseSequenceData, draft.sequenceData, draft.targetId,
  project.strategy.primers, project.strategy.sources, project.strategy.sequences, project.primerDesigns];
const keys = new WeakMap<object, ReturnType<typeof analysisInputKey>>();
const keyOf = (value: unknown) => {
  if (!value || typeof value !== 'object') return value;
  if (!keys.has(value)) keys.set(value, analysisInputKey(value));
  return keys.get(value);
};
// Selection-only updates keep the identity fast path and never serialize analysis inputs.
const same = (left: ReturnType<typeof dependencies> | undefined, right: ReturnType<typeof dependencies> | undefined) => left === right || !!left && !!right && left.every((value, index) =>
  value === right[index] || keyOf(value) === keyOf(right[index]));

/** Current-version display facts only; confirmation still computes its authoritative project in core. */
export function createDraftBiology(runtime: { disposed?: boolean; snapshot: BiologyInput; error: (cause: unknown) => unknown; dirty?: boolean; publish?: () => unknown }) {
  let entry: { dependencies: ReturnType<typeof dependencies>; result: BiologyResult } | null = null;
  let frame: number | null = null, idle: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();
  const cancel = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    if (idle !== null) cancelIdleCallback(idle);
    if (timer !== null) clearTimeout(timer);
    frame = idle = timer = null;
  };
  const read = (state: BiologyInput) => same(entry?.dependencies, dependencies(state)) ? entry?.result ?? null : pending;
  const update = (state: BiologyInput) => {
    const next = dependencies(state);
    if (same(entry?.dependencies ?? null, next ?? null)) {
      if (entry) entry.dependencies = next;
      return;
    }
    cancel();
    entry = next ? { dependencies: next, result: pending } : null;
    if (!entry) return;
    const job = entry;
    const run = () => {
      const { draft, project } = runtime.snapshot;
      if (runtime.disposed || entry !== job || !draft || !same(job.dependencies, dependencies(runtime.snapshot))) return;
      idle = timer = null;
      try {
        job.result = { status: 'ready', checks: analyzeEditBiology(draft.baseSequenceData, draft.sequenceData, { project, targetId: draft.targetId }) };
      } catch (error) {
        // A deferred failure must be visible, not leave the warning area pending forever.
        const message = error !== null && typeof error === 'object' && 'message' in error && typeof error.message === 'string' && error.message;
        job.result = { status: 'error', checks: null, error: message || String(error) };
        runtime.error(error);
      }
      listeners.forEach(listener => listener());
      runtime.dirty = true;
      runtime.publish?.();
    };
    const afterPaint = () => {
      if (runtime.disposed || entry !== job) return;
      frame = timer = null;
      if (typeof globalThis.requestIdleCallback === 'function') idle = requestIdleCallback(run, { timeout: 250 });
      else timer = setTimeout(run, 0);
    };
    // An idle callback scheduled from rAF runs after this frame's rendering work.
    if (typeof globalThis.requestAnimationFrame === 'function') frame = requestAnimationFrame(afterPaint);
    else timer = setTimeout(afterPaint, 0);
  };
  return {
    read, update,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    dispose: () => { cancel(); entry = null; listeners.clear(); },
  };
}
