import type { Draft } from '@molbench/protocol/schema';
import { readCanonicalDto } from '@molbench/protocol/messageCodec';
import { field, objectRecord, requireCore, type Refine } from './shared.ts';
import type { ValidatedProject } from './projectModel.ts';
import { validateSequenceAnnotationGeometry, validateAnnotationGeometry, validateBindingSearchGeometry, validateEditGeometry, type IdentifiedMolecule } from './annotationGeometry.ts';
import { annotationList } from './sequenceDataAnnotations.ts';
import { readPrimerChangeShape, type PrimerChangeShape } from './primerEdits.ts';

export type ValidatedDraft = Refine<Draft, {
  targetId: number; originEntryId: string;
  baseSequenceData: IdentifiedMolecule; sequenceData: IdentifiedMolecule;
  historyBaseSequenceData?: IdentifiedMolecule;
  primerChanges: PrimerChangeShape[];
}>;

export function validateDraftShape(draft: unknown, project: ValidatedProject, path: string) {
  const targetId = field(draft, 'targetId');
  requireCore(objectRecord(draft) && project.strategy.sequences.some(sequence => sequence.id === targetId),
    'DANGLING_DRAFT_TARGET', `${path} draft target ${targetId} is missing`);
  requireCore(objectRecord(draft.baseSequenceData) && typeof draft.baseSequenceData.sequence === 'string',
    'INVALID_DRAFT_SNAPSHOT', `${path} needs its base OVE data`);
  requireCore(objectRecord(draft.sequenceData) && typeof draft.sequenceData.sequence === 'string',
    'INVALID_DRAFT_SNAPSHOT', `${path} needs complete edited OVE data`);
  validateSequenceAnnotationGeometry(draft.baseSequenceData, []);
  validateSequenceAnnotationGeometry(draft.sequenceData, [], { templateVersion: draft.templateVersion ?? 0 });
  if (draft.historyBaseSequenceData) validateSequenceAnnotationGeometry(draft.historyBaseSequenceData, []);
  requireCore(Array.isArray(draft.events) && Array.isArray(draft.primerChanges), 'INVALID_DRAFT_SNAPSHOT', `${path} needs event and primer-change lists`);
  requireCore(typeof draft.originEntryId === 'string', 'DANGLING_DRAFT_BASELINE', `${path} references a missing pre-edit history baseline`, { path, originEntryId: draft.originEntryId });
  const primerChangeLists: unknown[][] = [draft.primerChanges];
  const events: unknown[] = draft.events;
  for (const [eventIndex, event] of events.entries()) {
    requireCore(objectRecord(event) && !Array.isArray(event), 'INVALID_DRAFT_EVENT',
      `${path}.events[${eventIndex}] must be an event summary`);
    const primitives = event.events, beforeChanges = event.beforePrimerChanges, afterChanges = event.afterPrimerChanges;
    const sequenceStep = event.kind === 'sequence' && Array.isArray(primitives) && primitives.length > 0
      && beforeChanges === undefined && afterChanges === undefined;
    const primerStep = event.kind === 'primer' && primitives === undefined
      && Array.isArray(beforeChanges) && Array.isArray(afterChanges);
    requireCore(sequenceStep || primerStep, 'INVALID_DRAFT_EVENT', 'A fine step must contain exactly one sequence or primer transaction');
    if (sequenceStep) {
      const primitiveValues: unknown[] = primitives;
      for (const primitive of primitiveValues) {
        requireCore(objectRecord(primitive) && ['splice', 'extract', 'reverseComplement', 'rotate', 'topology', 'annotations', 'ends', 'properties'].some(kind => kind === primitive.kind)
          && primitive.events === undefined, 'INVALID_DRAFT_EVENT', 'A sequence step needs flat primitive events');
        validateEditGeometry(primitive);
        if (typeof primitive.insert === 'object') validateSequenceAnnotationGeometry(primitive.insert, []);
      }
    }
    if (primerStep) primerChangeLists.push(beforeChanges, afterChanges);
    if (event.before) validateSequenceAnnotationGeometry(event.before, []);
    if (event.after) validateSequenceAnnotationGeometry(event.after, []);
  }
  for (const changes of primerChangeLists) for (const input of changes) {
    const change = readPrimerChangeShape(input);
    const features = annotationList(change.oligoFeatures || []);
    if (features.length) {
      requireCore(typeof change.sequence === 'string', 'INVALID_DRAFT_SNAPSHOT', `${path} primer annotations need their oligo sequence`);
      for (const feature of features) validateAnnotationGeometry(feature, { length: change.sequence.length, circular: false });
    }
    if (change.bindingSearch) validateBindingSearchGeometry(change.bindingSearch,
      { length: draft.sequenceData.sequence.length, circular: draft.sequenceData.circular === true }, draft.templateVersion ?? 0);
  }
  requireCore(draft.baseProject === undefined, 'INVALID_DRAFT_SNAPSHOT',
    `${path} must not duplicate the base project; it is derived from the origin entry`);
  return readCanonicalDto('Draft', draft) as ValidatedDraft;
}

export function validateDraftSteps(events: number, index: number, originIndex: number, path?: string) {
  const steps = index - originIndex;
  requireCore(events === steps, 'INVALID_DRAFT_HISTORY',
    path === undefined ? 'Draft fine steps do not match the retained change log' : `${path} fine-step events do not match the retained change log`,
    path === undefined ? { events, steps } : { path, events, steps });
}
