import { isDeepStrictEqual } from 'node:util';
import type { ReferenceBlock, ReferenceInspection } from '@molbench/core/execution/commands';
import type { ReferenceObservation } from '@molbench/core/document/index';
import type { Command, LibraryRoot } from '@molbench/protocol';
import { businessError } from '@molbench/protocol/errors';
import type { SessionRuntime } from './load-runtime.ts';
import type { SessionRecord } from './session-state.ts';

type ReferenceRecord = Readonly<Pick<SessionRecord, 'key' | 'binding'> & { c: Pick<SessionRecord['c'], 'getContentVersion' | 'getState'> }>;

export function referenceCapability(runtime: SessionRuntime, binding: SessionRecord['binding'], command: Command, roots: LibraryRoot[]) {
  const pack = command.referenceReadPackage;
  if (!binding) return { unavailable: 'holder-unsaved' };
  if (!pack) return { unavailable: 'viewport-unavailable' };
  if (pack.bindingId !== binding.bindingId || (binding.owner === 'browser') !== (command.viewport === 'browser')) {
    throw businessError('REFERENCE_BINDING_MISMATCH');
  }
  const attached = (rootId: string) => roots.some(root => root.rootId === rootId);
  if (command.target) {
    const root = roots.find(root => root.rootId === command.target?.rootId);
    if (!root) throw businessError('REFERENCE_FILE_INACCESSIBLE', { reason: 'root-not-attached' });
    if (root.ephemeral) throw businessError('REFERENCE_EPHEMERAL_ROOT');
  }
  const durable = (rootId: string) => roots.some(root => root.rootId === rootId && !root.ephemeral);
  return { reader: runtime.referencePackageReader({ ...pack, holder: pack.holder && durable(pack.holder.rootId) ? pack.holder : undefined }, attached, durable) };
}

type LocatedBlock = ReferenceBlock & { locator: ReferenceObservation['locator'] };
type ObservationState = { bindingId?: string; contentVersion: number; check: ReferenceInspection | null; blocks: LocatedBlock[]; stalePreviewId?: string };

/** Session-owned sidecar, never captured with document recovery or the journal. */
export class ProjectReferenceObservations {
  private readonly values = new Map<string, ObservationState>();

  current(record: ReferenceRecord) {
    const value = this.values.get(record.key);
    return value && value.bindingId === record.binding?.bindingId && value.contentVersion === record.c.getContentVersion() ? value.check : null;
  }

  blocks(record: ReferenceRecord, runtime: SessionRuntime): LocatedBlock[] {
    const value = this.values.get(record.key);
    if (!value?.blocks.length || value.bindingId !== record.binding?.bindingId) return [];
    const edges = runtime.projectReferenceEdges(record.c.getState().project);
    return value.blocks.filter(block => edges.some(({ sourceId, reference }) => sourceId === block.sourceId && sameLocator(reference, block.locator)));
  }

  prune(records: ReadonlyMap<unknown, ReferenceRecord>, runtime: SessionRuntime) {
    for (const [key, value] of this.values) {
      const record = records.get(key);
      if (!record || record.binding?.bindingId !== value.bindingId) this.values.delete(key);
      else this.values.set(key, { ...value, blocks: this.blocks(record, runtime) });
    }
  }

  checkCandidate(record: ReferenceRecord) {
    const stale = this.values.get(record.key)?.stalePreviewId;
    if (stale && record.c.getState().preview?.previewId === stale) throw businessError('STALE_PREVIEW');
  }

  rememberStructure(record: ReferenceRecord, error: unknown, runtime: SessionRuntime) {
    const discovered = runtime.referenceStructureFailure(error);
    if (!discovered) return false;
    const prior = this.blocks(record, runtime);
    const next = this.mergeBlocks(prior, discovered, runtime, false);
    if (isDeepStrictEqual(prior, next)) return false;
    this.values.set(record.key, { bindingId: record.binding?.bindingId, contentVersion: record.c.getContentVersion(),
      check: null, blocks: next, stalePreviewId: this.values.get(record.key)?.stalePreviewId });
    return true;
  }

  private mergeBlocks(previous: LocatedBlock[], { references, holder }: { references: readonly ReferenceObservation[]; holder?: ReferenceInspection['holder'] },
    runtime: SessionRuntime, clearVerified: boolean) {
    const blocks = new Map(previous.map(block => [block.sourceId, block]));
    for (const { chain, issue, chainIssue, sourceId, locator } of references) {
      const structural = [issue, chainIssue].find(problem => problem && runtime.isStructuralReferenceError(problem.code));
      if (structural) blocks.set(sourceId, { sourceId, locator, issue: { ...structural, pathChain: holder ? [holder, ...structural.pathChain] : structural.pathChain } });
      else if (clearVerified && (chain === 'verified' || chain === 'changed') && issue?.status !== 'missing' && issue?.status !== 'inaccessible') blocks.delete(sourceId);
    }
    return [...blocks.values()];
  }

  publish(record: ReferenceRecord, check: ReferenceInspection, runtime: SessionRuntime) {
    const blocks = this.mergeBlocks(this.blocks(record, runtime), check, runtime, true);
    const priorStale = this.values.get(record.key)?.stalePreviewId;
    const preview = record.c.getState().preview;
    const observed = [...check.references, ...check.files.flatMap(file => file.references)];
    const changed = preview?.candidates.some(({ referenceObservation, referenceDependencies }) =>
      (referenceObservation && observed.some(observation => observation.kind === referenceObservation.kind
        && samePosition(observation.location, referenceObservation.location) && updatedDependency(referenceObservation, observation)))
      || referenceDependencies?.some(file => {
        const current = check.files.find(observation => samePosition(file.location, observation.location));
        return current && (file.references.length !== current.references.length || file.references.some(before => {
          const after = current.references.find(reference => reference.sourceId === before.sourceId);
          return !after || !sameLocator(before.locator, after.locator) || before.kind !== after.kind || updatedDependency(before, after);
        }));
      }));
    this.values.set(record.key, { contentVersion: record.c.getContentVersion(), bindingId: record.binding?.bindingId,
      check, blocks, stalePreviewId: changed ? preview?.previewId : priorStale });
  }
}

function sameLocator(a: ReferenceObservation['locator'], b: ReferenceObservation['locator']) {
  return a.relative_path === b.relative_path && a.rooted?.root_id === b.rooted?.root_id && a.rooted?.rel_path === b.rooted?.rel_path;
}

function samePosition(a: ReferenceObservation['location'], b: ReferenceObservation['location']) {
  return a && b && a.rootId === b.rootId && a.path === b.path;
}

function updatedDependency(candidate: ReferenceObservation, current: ReferenceObservation) {
  // Ignore display labels; renaming an attached root is not a different file or observation.
  const issue = (value: ReferenceObservation['issue']) => value && [value.code, value.params, value.pathChain.map(({ rootId, path }) => [rootId, path])];
  return !isDeepStrictEqual(candidate.observed, current.observed) || candidate.chain !== current.chain
    || !isDeepStrictEqual(issue(candidate.issue), issue(current.issue)) || !isDeepStrictEqual(issue(candidate.chainIssue), issue(current.chainIssue));
}
