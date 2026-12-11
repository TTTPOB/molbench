import type { Annotation, BindingEvidence, Molecule } from '@molbench/protocol/schema';
import type { ValidatedProject } from './projectEnvelope.ts';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { readDto } from '@molbench/protocol/messageCodec';
import { CoordinateError, validateLocation, validateSpan, splitSpan, rangeLength } from '@molbench/protocol/coordinates';
import { copy, equal, requireCore } from './shared.ts';
import { validateAnnotationGeometry } from './annotationGeometry.ts';
import { annotationList, normalizeNotes } from './sequenceDataAnnotations.ts';
import { referencedPrimer } from '@molbench/utils/manualPrimer';
import { normalizeEndChemistry } from '../endState.ts';

type PrimerData = Pick<Molecule, 'primers' | 'circular'> & { sequence: string };
type PrimerDraft = Pick<import('./projectEnvelope.ts').ValidatedDraft, 'targetId' | 'templateVersion' | 'primerChanges'> & { sequenceData: PrimerData; baseSequenceData: PrimerData };
const primerObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Allocate names only for machine-generated models, never for user-entered names. */
export function uniquePrimerName(name: string, primers: readonly Pick<ValidatedProject['strategy']['primers'][number], 'name'>[]) {
  const base = name.trim(), used = new Set(primers.map(primer => primer.name.trim()));
  let candidate = base, suffix = 2;
  while (used.has(candidate)) candidate = base + '_' + suffix++;
  return candidate;
}

type PrimerText = { [Key in 'editKey' | 'name' | 'sequence']-?: NonNullable<import('@molbench/protocol/schema').PrimerChange[Key]> };
const attachmentModes = ['all-hits', 'oligo-only'] as const;
const integer = (value: unknown): value is number => Number.isInteger(value);
type AttachedSearch = BindingEvidence & { primer: string; coordinate_convention: '0-based-half-open'; templateBasis: NonNullable<BindingEvidence['templateBasis']> & { sequenceId: number; templateVersion: number }; algorithm: NonNullable<BindingEvidence['algorithm']> & { name: string } };
export type PrimerChangeShape = import('@molbench/protocol/schema').PrimerChange & PrimerText & (
  { attachmentMode: 'oligo-only' } | { attachmentMode: 'all-hits'; bindingSearch: AttachedSearch }
);

function requirePrimerText(change: unknown): asserts change is Record<string, unknown> & PrimerText {
  requireCore(primerObject(change), 'INVALID_REQUEST', 'Primer change must be an object', { field: 'primerChange' });
  for (const field of ['editKey', 'name', 'sequence']) requireCore(change[field] === undefined || typeof change[field] === 'string', 'INVALID_REQUEST', 'Primer edit fields must be text', { field: 'primerChange.' + field });
  requireCore(typeof change.editKey === 'string' && change.editKey.length > 0, 'INVALID_PRIMER_EDIT', 'A primer edit needs a stable editKey');
  requireCore(typeof change.name === 'string' && change.name.trim() && typeof change.sequence === 'string' && dnaNonEmpty.test(change.sequence),
    'INVALID_PRIMER_EDIT', 'A primer edit needs a label and complete uncleaned IUPAC oligo');
}
function readAttachmentMode(value: unknown) {
  const mode = attachmentModes.find(mode => mode === value);
  requireCore(mode, 'INVALID_PRIMER_EDIT', 'Explicitly attach all renderable hits or save only the oligo');
  return mode;
}
function requirePrimerChangeShape(change: unknown): asserts change is PrimerChangeShape {
  requirePrimerText(change);
  const mode = readAttachmentMode(change.attachmentMode);
  for (const feature of annotationList(change.oligoFeatures)) validateAnnotationGeometry(feature, { length: change.sequence.length, circular: false });
  const checked = readDto('PrimerChange', change, 'primerChange');
  const search = checked.bindingSearch;
  if (search || mode === 'all-hits') requireCore(search && ['hits', 'nohit', 'unsupported'].some(status => status === search.status) && Array.isArray(search.candidates),
    'INVALID_PRIMER_EDIT', 'Keep the original search status and candidate response; do not invent a nohit');
  if (mode === 'all-hits') {
    requireCore(search && integer(search.templateBasis?.sequenceId) && integer(search.templateBasis?.templateVersion) && search.templateBasis.templateVersion >= 0,
      'INVALID_PRIMER_EDIT', 'Binding search needs its template sequenceId and templateVersion');
    requireCore(typeof search.primer === 'string' && search.status === 'hits' && search.coordinate_convention === '0-based-half-open' && search.algorithm?.name,
      'INVALID_PRIMER_BINDINGS', 'Attached candidates need their original algorithm response');
  }
}
/** Read stored shape without rewriting freshness or historical evidence. */
export function readPrimerChangeShape(change: unknown) {
  requirePrimerChangeShape(change);
  return change;
}

export function normalizePrimerChange(change: unknown, draft: PrimerDraft, project: ValidatedProject) {
  requirePrimerText(change);
  if (change.primerId !== undefined) requireCore(project.strategy.primers.some(p => p.id === change.primerId),
    'INVALID_PRIMER_EDIT', `Original primer ${change.primerId} is missing`);
  if (change.originalLocalAnnotationId !== undefined) {
    const original = [...annotationList(draft.sequenceData.primers), ...annotationList(draft.baseSequenceData.primers)]
      .find(annotation => annotation.id === change.originalLocalAnnotationId);
    requireCore(original && (change.primerId === undefined || original.primerId === undefined || original.primerId === change.primerId),
      'INVALID_PRIMER_EDIT', 'The original local annotation must belong to this physical primer');
  }
  requireCore(!(draft.primerChanges || []).some(item => item.editKey !== change.editKey
    && change.primerId !== undefined && item.primerId === change.primerId),
  'INVALID_PRIMER_EDIT', 'Reuse the pending editKey when editing the same physical primer again');
  readAttachmentMode(change.attachmentMode);
  const prepared = { ...copy(change), sequence: change.sequence.toUpperCase(),
    ...(change.notes !== undefined ? { notes: normalizeNotes(change.notes) } : {}),
    ...(change.endChemistry ? { endChemistry: normalizeEndChemistry(change.endChemistry) } : {}) };
  const normalized = readPrimerChangeShape(prepared);
  const search = normalized.bindingSearch;
  if (!search && normalized.attachmentMode === 'oligo-only') return normalized;
  requireCore(search,
    'INVALID_PRIMER_EDIT', 'Keep the original search status and candidate response; do not invent a nohit');
  const currentSearch = !search.stale && search.primer?.toUpperCase() === normalized.sequence
    && search.templateBasis?.sequenceId === draft.targetId && search.templateBasis?.templateVersion === (draft.templateVersion || 0);
  search.stale = !currentSearch;
  if (normalized.attachmentMode === 'all-hits') {
    const attachedSearch = normalized.bindingSearch;
    requireCore(attachedSearch.templateBasis.sequenceId === draft.targetId,
    'INVALID_PRIMER_EDIT', 'Binding search needs its template sequenceId and templateVersion');
    requireCore(currentSearch, 'STALE_PRIMER_BINDINGS', 'DNA changed; recalculate binding or explicitly save only the oligo');
    requireCore(attachedSearch.template_sequence_id === draft.targetId,
    'INVALID_PRIMER_BINDINGS', 'Attached candidates need their original algorithm response');
    requireCore(attachedCandidateIndexes(normalized).length > 0,
      'INVALID_PRIMER_BINDINGS', 'No renderable binding; explicitly save only the oligo');
    for (const index of attachedCandidateIndexes(normalized)) bindingAnnotation(attachedSearch, index, draft.sequenceData);
  }
  return normalized;
}

const attachedCandidateIndexes = (change: PrimerChangeShape) => change.attachmentMode === 'oligo-only' ? []
  : change.bindingSearch.candidates.flatMap((candidate, index) => candidate.renderable === true ? [index] : []);

// Passive coordinate projection of supplied algorithm evidence; never a binding search.
export function bindingAnnotation(search: BindingEvidence & Pick<AttachedSearch, 'primer'>, index: number, data: PrimerData) {
  const candidate = Number.isInteger(index) ? search.candidates[index] : null;
  const context = { length: data.sequence.length, circular: data.circular === true };
  let location: ReturnType<typeof validateLocation>;
  requireCore(candidate?.renderable === true && [1, -1].some(strand => strand === candidate.strand),
    'INVALID_PRIMER_BINDINGS', 'Only real renderable algorithm candidates can become annotations');
  try {
    location = validateLocation(candidate.templateLocation, context);
    validateSpan(candidate.primerSpan, { length: search.primer.length, circular: false });
  } catch (error) {
    if (!(error instanceof CoordinateError)) throw error;
    requireCore(false, 'INVALID_PRIMER_BINDINGS', 'Binding evidence needs valid template and primer coordinates');
  }
  requireCore(location.parts.length > 0 && location.parts.every((part): part is Extract<typeof part, { span: import('@molbench/protocol/schema').Span }> => !!part.span && part.strand === candidate.strand)
    && rangeLength(location, context) > 0 && candidate.template_ranges === undefined && candidate.primer_range === undefined,
  'INVALID_PRIMER_BINDINGS', 'Attached geometry must preserve the ordered template read path');
  const ranges = location.parts.flatMap(part => splitSpan(part.span, context));
  const columns = candidate.duplex?.columns;
  const primer = search.primer.toUpperCase();
  const complements: Readonly<Record<string, string | undefined>> = { A: 'T', C: 'G', G: 'C', T: 'A' };
  const complement = (base: string) => complements[base];
  const oligoColumns = columns?.filter(column => column.primer_index !== null);
  requireCore(Array.isArray(columns) && oligoColumns?.length === primer.length
    && oligoColumns.every((column, i) => column.primer_index === i && column.primer_base?.toUpperCase() === primer[i])
    && columns.every(column => column.template_position === null || (integer(column.template_position)
      && column.template_position >= 0 && column.template_position < data.sequence.length
      && column.template_base?.toUpperCase() === (candidate.strand === 1
        ? complement(data.sequence[column.template_position].toUpperCase()) : data.sequence[column.template_position].toUpperCase()))),
  'INVALID_PRIMER_BINDINGS', 'Duplex columns must describe the complete oligo and this template');
  const paired = columns.filter(column => column.paired);
  requireCore(paired.length > 0 && paired.every((column): column is typeof column & { primer_index: number; template_position: number } => {
    const position = column.template_position;
    return integer(column.primer_index) && integer(position) && ranges.some(range => position >= range.start && position < range.end)
      && complement(primer[column.primer_index]) === column.template_base?.toUpperCase();
  })
    && candidate.primerSpan?.start === paired[0].primer_index
    && candidate.primerSpan?.end === paired[paired.length - 1].primer_index + 1
    && candidate.thermodynamics?.status === 'calculated' && Number.isFinite(candidate.thermodynamics.tm_c),
  'INVALID_PRIMER_BINDINGS', 'Attached geometry and Tm must belong to the same calculated duplex');
  return { location: copy(location) };
}

export function applyPrimerChange<Data extends PrimerData>(data: Data, change: ReturnType<typeof normalizePrimerChange>, project: ValidatedProject, baseline?: Pick<Molecule, 'primers'>) {
  const existing = annotationList(data.primers);
  const belongs = (annotation: Annotation) => annotation.primerEditKey === change.editKey
    || (change.primerId !== undefined && referencedPrimer(annotation, project.strategy.primers)?.id === change.primerId)
    || (change.originalLocalAnnotationId !== undefined && annotation.id === change.originalLocalAnnotationId);
  const removed = [...existing.filter(belongs), ...annotationList(baseline?.primers).filter(belongs)];
  const retained = existing.filter(annotation => !belongs(annotation));
  const used = new Set(retained.map(annotation => annotation.id));
  const indexes = attachedCandidateIndexes(change);
  const preferred = removed.find(annotation => annotation.id === change.originalLocalAnnotationId);
  const sameGeometry = (annotation: Annotation, geometry: ReturnType<typeof bindingAnnotation>) => equal(annotation.location, geometry.location);
  const attachedSearch = change.attachmentMode === 'all-hits' ? change.bindingSearch : undefined;
  const preferredStillBinds = preferred && !!attachedSearch && indexes.some(index => sameGeometry(preferred, bindingAnnotation(attachedSearch, index, data)));
  const attached = attachedSearch ? indexes.map((index, order) => {
    const geometry = bindingAnnotation(attachedSearch, index, data);
    const previous = order === 0 && preferred && !preferredStillBinds ? preferred
      : removed.find(annotation => !used.has(annotation.id) && sameGeometry(annotation, geometry));
    const id = previous?.id ?? `${change.editKey}:binding:${index}`;
    requireCore(!used.has(id), 'INVALID_PRIMER_BINDINGS', `Binding annotation ${id} collides with another annotation`);
    used.add(id);
    const preserved = copy(previous || {});
    delete preserved.primerBindsOn;
    return { ...preserved, id, name: change.name, bases: change.sequence, ...geometry,
      type: 'primer_bind', useLinkedOligo: true,
      ...(change.primerId !== undefined ? { primerId: change.primerId } : {}),
      ...(change.notes !== undefined ? { notes: copy(change.notes) } : {}),
      ...(change.oligoFeatures !== undefined ? { oligoFeatures: copy(change.oligoFeatures) } : {}),
      primerEditKey: change.editKey, bindingCandidateIndex: index,
      bindingSearch: copy(attachedSearch), provenance: attachedSearch.algorithm.name };
  }) : [];
  return { ...copy(data), ...(Object.hasOwn(data, 'primers') || retained.length || attached.length
    ? { primers: [...retained, ...attached] } : {}) };
}

export function hasSequenceEdit(draft: Pick<PrimerDraft, 'baseSequenceData' | 'sequenceData'>) {
  return !equal(draft.baseSequenceData, draft.sequenceData);
}

export function materializePrimerChanges(next: ValidatedProject, draft: PrimerDraft, derived: Pick<ReturnType<typeof import('../primerProposals.ts').buildPrimerProposals>, 'newPrimers'> | null | undefined, usedIds: Set<number>) {
  const models = new Map<Annotation, { model: ValidatedProject['strategy']['primers'][number]; change: Extract<PrimerChangeShape, { attachmentMode: 'all-hits' }>; candidateIndex: number }>();
  for (const change of draft.primerChanges || []) {
    if (change.attachmentMode !== 'oligo-only') requireCore(!change.bindingSearch.stale
      && change.bindingSearch.templateBasis.templateVersion === (draft.templateVersion || 0),
    'STALE_PRIMER_BINDINGS', 'DNA changed; recalculate binding or explicitly save only the oligo');
    const attached = annotationList(draft.sequenceData.primers).filter(annotation => annotation.primerEditKey === change.editKey);
    const expected = attachedCandidateIndexes(change);
    requireCore(attached.length === expected.length
      && expected.every(index => attached.filter(annotation => annotation.bindingCandidateIndex === index).length === 1),
    'INVALID_PRIMER_BINDINGS', 'The draft must attach every renderable candidate exactly once, or explicitly save only the oligo');
    const reference = change.primerId === undefined ? null : next.strategy.primers.find(primer => primer.id === change.primerId);
    const sameSequence = reference && reference.sequence.toUpperCase() === change.sequence;
    const notes = change.notes !== undefined ? change.notes : reference?.notes;
    const oligoFeatures = change.oligoFeatures !== undefined ? change.oligoFeatures : sameSequence ? reference.oligoFeatures : undefined;
    const endChemistry = change.endChemistry ? normalizeEndChemistry(change.endChemistry) : sameSequence ? reference?.endChemistry : undefined;
    const originalAnnotation = annotationList(draft.baseSequenceData.primers).find(primer => primer.id === change.originalLocalAnnotationId);
    const inheritedName = reference && (change.name === reference.name || change.name === originalAnnotation?.name);
    const sameContent = sameSequence && inheritedName
      && equal(reference.endChemistry ?? {}, endChemistry ?? {})
      && equal(reference.notes ?? {}, notes ?? {}) && equal(reference.oligoFeatures ?? [], oligoFeatures ?? []);
    let model = sameContent ? reference : null;
    if (!model) {
      const proposals = (derived?.newPrimers || []).filter(primer => primer.editKey === change.editKey);
      requireCore(proposals.length === 1 && proposals[0].name === change.name && proposals[0].sequence === change.sequence,
        'INVALID_PRIMER_EDIT', 'Each physical primer edit needs one matching model proposal');
      const id = proposals[0].id;
      requireCore(Number.isInteger(id) && id > 0 && !usedIds.has(id), 'DERIVED_ID_CONFLICT', `Primer id ${id} is already in use`);
      const name = inheritedName ? uniquePrimerName(change.name, next.strategy.primers) : change.name;
      model = { id, name, sequence: change.sequence, bindings: [],
        ...(endChemistry ? { endChemistry } : {}),
        ...(notes !== undefined ? { notes: copy(notes) } : {}),
        ...(oligoFeatures !== undefined ? { oligoFeatures: copy(oligoFeatures) } : {}) };
      next.strategy.primers = [...next.strategy.primers, model]; usedIds.add(id);
    }
    if (change.attachmentMode === 'all-hits') {
      for (const candidateIndex of expected) {
        for (const annotation of attached.filter(annotation => annotation.bindingCandidateIndex === candidateIndex)) {
          models.set(annotation, { model, change, candidateIndex });
        }
      }
    }
  }
  return models;
}
