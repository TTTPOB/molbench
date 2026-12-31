

import { businessError } from '@molbench/protocol/errors';
import { createTimeline } from './document/timeline.ts';
import { serializeProjectArchive, PROJECT_ARCHIVE_MIME, PROJECT_ARCHIVE_EXTENSION, MOLECULE_ARCHIVE_EXTENSION } from './document/projectArchive.ts';
import { pendingIds, resolveTarget, upstreamIds } from './document/projectTarget.ts';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import type { Command } from '@molbench/protocol';
import type { createCollabController } from './document/controller.ts';
import type { ValidatedProject } from './document/projectModel.ts';
import { projectForNewDocument } from './document/projectConstruction.ts';

type ReplayExportOptions = {
  candidateId?: Command['candidateId'];
  baseState?: Command['baseState'];
  kind?: Command['kind'];
  sequenceId?: Command['sequenceId'];
  name?: Command['name'];
};

// A variant is a new ordinary file whose baseline is the complete replay result.
// Never truncate, commit, navigate or mark-saved on the live controller.
export async function replayNativeFile(controller: ReturnType<typeof createCollabController>, { candidateId, baseState, kind = 'project', sequenceId, name }: ReplayExportOptions) {
  const state = controller.getState();
  if (state.draft) throw businessError('REPLAY_EXPORT_DRAFT_ACTIVE');
  if (state.preview?.method !== 'replay_project') throw businessError('REPLAY_EXPORT_CANDIDATE_REQUIRED');
  if (!baseState) throw businessError('REPLAY_EXPORT_BASE_REQUIRED');
  const candidate = controller.getCandidate({ candidateId, baseState });
  if (candidate.kind !== 'project' || candidate.replay?.status !== 'ready') throw businessError('REPLAY_EXPORT_FAILED');
  if (kind !== 'project' && kind !== 'molecule') throw businessError('REPLAY_EXPORT_KIND');
  const original = controller.exportProject();
  const project = kind === 'project' ? projectForNewDocument(candidate.project) : candidate.project;
  // Default product identity comes from the new single-product target, never from
  // the current selection or an arbitrary replayed id. A caller may name an
  // explicit product, but it must still be a current valid result.
  const target = resolveTarget(candidate.project);
  const rootMoleculeId = sequenceId ?? target.sequenceId;
  const molecule = kind === 'molecule';
  // A molecule output names one valid current product. A project file is the
  // complete scheme and may still be unfinished, so only an explicitly named
  // molecule root must be current there.
  let sequence = null, staleProduct = false;
  if (rootMoleculeId != null) {
    const found = candidate.project.strategy.sequences.find((item: ValidatedProject['strategy']['sequences'][number]) => item.id === rootMoleculeId);
    if (found && found.type !== 'TemplateSequence') {
      sequence = found;
      const stale = new Set(pendingIds(candidate.project));
      staleProduct = [...upstreamIds(candidate.project, [rootMoleculeId])].some(id => stale.has(id));
    } else if (molecule || sequenceId != null) {
      throw businessError('REPLAY_EXPORT_MOLECULE');
    }
  }
  if (molecule) {
    if (rootMoleculeId == null) throw businessError('REPLAY_EXPORT_TARGET_REQUIRED');
    if (staleProduct) throw businessError('REPLAY_EXPORT_PENDING_PRODUCT');
  }
  const envelope = { ...original, document: { ...original.document, kind, ...(molecule ? { rootMoleculeId } : {}) }, project,
    history: createTimeline(project, { limit: original.history.limit }) };
  const stem = name || (sequence ? recordMolecule(sequence).name : candidate.project.name) || 'replayed';
  if (/[\\/]/.test(stem)) throw businessError('REPLAY_EXPORT_FILE_NAME');
  const extension = kind === 'project' ? PROJECT_ARCHIVE_EXTENSION : MOLECULE_ARCHIVE_EXTENSION;
  return { name: stem.replace(/\.(mbproj|mbmol)$/i, '') + extension, type: PROJECT_ARCHIVE_MIME,
    bytes: await serializeProjectArchive(envelope, { kind, ...(kind === 'molecule' && rootMoleculeId != null ? { rootMoleculeId } : {}) }) };
}
