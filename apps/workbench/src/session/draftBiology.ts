import { getLanguage } from '@molbench/i18n/runtime';
import { defineTask } from '@molbench/ui/background';
import { analysisInputKey } from '@molbench/utils/annotatedSequence';
import { createDraftCheckExecutor, type DraftCheckFacts } from './draftBiology/executor.ts';

const createClient = defineTask(
  () => new Worker(new URL('./draftBiology/draftChecks.worker.ts', import.meta.url), { type: 'module' }),
  createDraftCheckExecutor,
);
const pending: { status: 'pending'; checks: null } = { status: 'pending', checks: null };
type BiologyState = ReturnType<ReturnType<typeof import('@molbench/core/document/controller').createCollabController>['getState']>;
type BiologyInput = Pick<BiologyState, 'draft' | 'project'>;
type BiologyResult = typeof pending | { status: 'ready'; checks: Awaited<ReturnType<ReturnType<typeof createDraftCheckExecutor>>> } | { status: 'error'; checks: null; error: unknown; retry: () => void };
type Entry = { facts: DraftCheckFacts; result: BiologyResult };
type ProjectFacts = NonNullable<DraftCheckFacts[2]['project']>;
const projectCache = new WeakMap<BiologyInput['project'], ProjectFacts>();
const inputCache = new WeakMap<NonNullable<BiologyInput['draft']>, { project: BiologyInput['project']; facts: DraftCheckFacts }>();

function projectFacts(project: BiologyInput['project']): ProjectFacts {
  const cached = projectCache.get(project);
  if (cached) return cached;
  const { primers, sources, sequences } = project.strategy;
  const { primerDesigns, replayRecipes, pendingRecompute } = project;
  // Project only the check context, not document/history/file/attachment objects or unrelated molecule content.
  const facts: ProjectFacts = {
    primerDesigns: primerDesigns.map(({ id, bindings }) => ({ id, bindings })), pendingRecompute,
    replayRecipes: Object.fromEntries(Object.entries(replayRecipes ?? {}).map(([id, { inputIds, sequenceIds, basisSequenceIds, primers }]) =>
      [id, { inputIds, sequenceIds, basisSequenceIds, primers }])),
    strategy: {
      primers: primers.map(({ id, name, sequence }) => ({ id, name, sequence, bindings: [] })),
      sources: sources.map(({ id, type, input, forward_primer, reverse_primer, overlap_pcr }) => ({ id, type, input, forward_primer, reverse_primer, overlap_pcr })),
      sequences: sequences.map(({ id, type, primerBindings }) => ({ id, type, primerBindings })),
    },
  };
  projectCache.set(project, facts);
  return facts;
}

function checkFacts({ draft, project }: BiologyInput): DraftCheckFacts | null {
  if (!draft) return null;
  const cached = inputCache.get(draft);
  if (cached?.project === project) return cached.facts;
  const molecule = ({ sequence, circular, features }: DraftCheckFacts[0]) => ({ sequence, circular, features, extraLines: [] });
  const facts: DraftCheckFacts = [molecule(draft.baseSequenceData), molecule(draft.sequenceData), { targetId: draft.targetId, project: projectFacts(project) }];
  inputCache.set(draft, { project, facts });
  return facts;
}

const keys = new WeakMap<object, ReturnType<typeof analysisInputKey>>();
const keyOf = (value: unknown) => {
  if (!value || typeof value !== 'object') return value;
  if (!keys.has(value)) keys.set(value, analysisInputKey(value));
  return keys.get(value);
};
// Compare exactly what goes to the worker. Stable snapshots skip comparison entirely, and strings need no serialization.
const same = (left: DraftCheckFacts, right: DraftCheckFacts | null) => left === right || !!right && left.every((fields, index) =>
  Object.entries(fields).every(([key, value]) => {
    const other = Reflect.get(right[index], key);
    return value === other || keyOf(value) === keyOf(other);
  }));

/** Current-version display facts only; confirmation still computes its authoritative project in core. */
export function createDraftBiology(runtime: { disposed?: boolean; snapshot: BiologyInput; dirty?: boolean; publish?: () => unknown }) {
  let entry: Entry | null = null;
  let client: ReturnType<typeof createClient> | undefined;
  const listeners = new Set<() => void>();
  const read = (state: BiologyInput) => !state.draft ? null : entry && same(entry.facts, checkFacts(state)) ? entry.result : pending;
  const cancel = () => {
    entry = null;
    client?.dispose();
    client = undefined;
  };
  const update = (state: BiologyInput) => {
    const facts = checkFacts(state);
    if (!facts) { cancel(); return; }
    if (runtime.disposed) return;
    if (entry && same(entry.facts, facts)) { entry.facts = facts; return; }
    const job: Entry = entry = { facts, result: pending };
    const settle = (result: BiologyResult) => {
      if (runtime.disposed || entry !== job) return;
      job.result = result;
      if (!same(job.facts, checkFacts(runtime.snapshot))) return;
      listeners.forEach(listener => listener());
      runtime.dirty = true;
      runtime.publish?.();
    };
    const retry = () => {
      if (entry !== job || !same(job.facts, checkFacts(runtime.snapshot))) return;
      entry = null;
      update(runtime.snapshot);
      listeners.forEach(listener => listener());
    };
    client ??= createClient();
    void client.run({ facts, language: getLanguage() ?? 'en' }).then(
      checks => settle({ status: 'ready', checks }),
      (error: unknown) => settle({ status: 'error', checks: null, error, retry }),
    );
  };
  return {
    read, update,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    dispose: () => { cancel(); listeners.clear(); },
  };
}
