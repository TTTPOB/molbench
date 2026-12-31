import { businessError, failureContext } from '@molbench/protocol/errors';
import { CoordinateError, validateLocation, validateSpan, validateBoundary } from '@molbench/protocol/coordinates';
import { MOLECULE_ANNOTATION_COLLECTIONS, type Annotation, type BindingEvidence, type Molecule, type PrimerBinding, type TemplateBasis } from '@molbench/protocol/schema';
import { annotationList } from './sequenceDataAnnotations.ts';

const oldAnnotationFields = ['start', 'end', 'locations', 'segments', 'strand', 'forward', 'aminoAcids', 'translationType'];
const structuralContext = { length: Number.MAX_SAFE_INTEGER, circular: false };

export type IdentifiedAnnotation = Annotation & { id: NonNullable<Annotation['id']> };
export type IdentifiedMolecule = {
  [Key in keyof Molecule]: Key extends typeof MOLECULE_ANNOTATION_COLLECTIONS[number]
    ? IdentifiedAnnotation[] | Record<string, IdentifiedAnnotation> | Extract<Molecule[Key], undefined> : Molecule[Key]
} & { sequence: string };

const geometryField = (value: unknown, key: string): unknown => value == null ? undefined : Reflect.get(Object(value), key);

/** Canonical annotations retain the ordered read path, including origin anchors. */
export function validateAnnotationGeometry(annotation: unknown, context: unknown) {
  try {
    if (!annotation || oldAnnotationFields.some(key => Object.hasOwn(Object(annotation), key))) throw new CoordinateError('COORDINATE_INVALID_LOCATION', { path: '', unexpectedKeys: oldAnnotationFields.filter(key => Object.hasOwn(Object(annotation), key)) });
    failureContext('location', { annotationId: geometryField(annotation, 'id') }, () => validateLocation(geometryField(annotation, 'location'), context));
  } catch (error) {
    if (!(error instanceof CoordinateError)) throw error;
    throw businessError('INVALID_ANNOTATION_GEOMETRY', { name: String(geometryField(annotation, 'name') ?? geometryField(annotation, 'id') ?? '?'), length: context && typeof context === 'object' && 'length' in context && typeof context.length === 'number' ? context.length : undefined }, error.details);
  }
  const oligoFeatures = geometryField(annotation, 'oligoFeatures');
  if (oligoFeatures !== undefined) {
    const bases = geometryField(annotation, 'bases') ?? geometryField(annotation, 'sequence');
    for (const feature of annotationList(oligoFeatures)) {
      validateAnnotationGeometry(feature, { length: geometryField(bases, 'length'), circular: false });
    }
  }
}

export function validateSequenceAnnotationGeometry(data: Molecule | null | undefined, primerBindings: readonly PrimerBinding[], options?: { templateVersion?: TemplateBasis['templateVersion'] }): asserts data is IdentifiedMolecule;
export function validateSequenceAnnotationGeometry(data: unknown, primerBindings: unknown, options?: { templateVersion?: unknown }): void;
export function validateSequenceAnnotationGeometry(data: unknown, primerBindings: unknown, { templateVersion }: { templateVersion?: unknown } = {}) {
  const sequence = geometryField(data, 'sequence');
  if (!data || typeof sequence !== 'string') throw businessError('INVALID_PROJECT');
  const context = { length: sequence.length, circular: geometryField(data, 'circular') === true };
  for (const collection of MOLECULE_ANNOTATION_COLLECTIONS) {
    for (const [index, annotation] of annotationList(geometryField(data, collection)).entries()) {
      const values = geometryField(data, collection);
      const key = Array.isArray(values) ? '[' + index + ']' : '.' + Object.keys(Object(values))[index];
      failureContext(collection + key, { sequenceId: geometryField(data, 'id'), annotationId: geometryField(annotation, 'id') }, () => validateAnnotationGeometry(annotation, context));
      const id = geometryField(annotation, 'id');
      if (!(typeof id === 'string' && id.length > 0 || typeof id === 'number' && Number.isFinite(id))) throw businessError('INVALID_PROJECT');
      const bindingSearch = geometryField(annotation, 'bindingSearch');
      if (bindingSearch) validateBindingSearchGeometry(bindingSearch, context, templateVersion);
    }
  }
  if (!Array.isArray(primerBindings)) throw new TypeError('primerBindings is not iterable');
  const bindings: unknown[] = primerBindings;
  for (const binding of bindings) validateAnnotationGeometry(binding, context);
}

type RecordedAlgorithm = NonNullable<BindingEvidence['algorithm']> & {
  [Key in 'name' | 'version' | 'implementation' | 'minimum_3prime_match' | 'allow_isolated_mismatch' | 'min_tm']-?: NonNullable<NonNullable<BindingEvidence['algorithm']>[Key]>;
} & { minimum_5prime_match: number | null };
export type ValidatedBindingSearch = BindingEvidence & { algorithm: RecordedAlgorithm };
function recordedAlgorithm(search: unknown) {
  const algorithm = geometryField(search, 'algorithm'), implementation = geometryField(algorithm, 'implementation');
  const minimum5 = geometryField(algorithm, 'minimum_5prime_match'), limitations = geometryField(algorithm, 'limitations');
  return !!algorithm && typeof geometryField(algorithm, 'name') === 'string' && typeof geometryField(algorithm, 'version') === 'string'
    && !!implementation && typeof geometryField(implementation, 'package') === 'string' && typeof geometryField(implementation, 'version') === 'string'
    && typeof geometryField(algorithm, 'minimum_3prime_match') === 'number' && typeof geometryField(algorithm, 'allow_isolated_mismatch') === 'boolean'
    && (minimum5 === null || typeof minimum5 === 'number') && typeof geometryField(algorithm, 'min_tm') === 'number'
    && Array.isArray(limitations) && limitations.every(value => typeof value === 'string');
}

export function validateBindingSearchGeometry(search: BindingEvidence, context?: unknown, templateVersion?: TemplateBasis['templateVersion']): ValidatedBindingSearch;
export function validateBindingSearchGeometry(search: unknown, context?: unknown, templateVersion?: unknown): void;
export function validateBindingSearchGeometry(search: unknown, context: unknown = structuralContext, templateVersion?: unknown) {
  if (!recordedAlgorithm(search)) throw businessError('INVALID_PRIMER_BINDINGS');
  // Retained evidence keeps its original axis after a template edit. Drafts
  // compare template versions; committed molecules use the persisted stale flag.
  const sameVersion = templateVersion === undefined || geometryField(geometryField(search, 'templateBasis'), 'templateVersion') === templateVersion;
  const evidenceContext = sameVersion && geometryField(search, 'stale') !== true ? context : structuralContext;
  const candidates = geometryField(search, 'candidates') || [];
  if (!Array.isArray(candidates)) throw new TypeError('search.candidates is not iterable');
  const values: unknown[] = candidates;
  for (const candidate of values) {
    const strand = geometryField(candidate, 'strand');
    if (Object.hasOwn(Object(candidate), 'template_ranges') || Object.hasOwn(Object(candidate), 'primer_range') || !(strand === 1 || strand === -1)) throw businessError('INVALID_PRIMER_BINDINGS');
    const discovery = geometryField(candidate, 'discovery');
    if (discovery && ['template_ranges', 'primer_range'].some(key => Object.hasOwn(Object(discovery), key))) throw businessError('INVALID_PRIMER_BINDINGS');
    validateLocation(geometryField(candidate, 'templateLocation'), evidenceContext);
    const primerSpan = geometryField(candidate, 'primerSpan'), discoverySpan = geometryField(discovery, 'primerSpan');
    let primerLength: number | undefined;
    if (primerSpan != null || discoverySpan != null) {
      const primer = geometryField(search, 'primer');
      if (typeof primer !== 'string') throw businessError('INVALID_PRIMER_BINDINGS');
      primerLength = primer.length;
    }
    if (primerSpan != null) validateSpan(primerSpan, { length: primerLength, circular: false });
    if (discovery) validateLocation(geometryField(discovery, 'templateLocation'), evidenceContext);
    if (discoverySpan != null) validateSpan(discoverySpan, { length: primerLength, circular: false });
  }
  return search;
}

/** Event geometry describes the pre-edit molecule; opaque event metadata is untouched. */
export function validateEditGeometry(event: unknown, context?: unknown) {
  if (['range', 'position', 'afterBase', 'start', 'end', 'segments', 'features'].some(key => Object.hasOwn(Object(event), key))) throw businessError('INVALID_EDIT');
  const fields = ['span', 'boundary', 'location'].filter(key => geometryField(event, key) !== undefined);
  if (fields.length > 1) throw businessError('INVALID_EDIT');
  // Ordered event groups retain each step's own geometry context when replayed.
  const children = geometryField(event, 'events') || [];
  if (!Array.isArray(children)) throw new TypeError('event.events is not iterable');
  const events: unknown[] = children;
  for (const child of events) {
    if (geometryField(child, 'events') !== undefined) throw businessError('INVALID_EDIT');
    validateEditGeometry(child);
  }
  if (geometryField(event, 'kind') === 'annotations') for (const collection of [geometryField(event, 'add'), geometryField(event, 'update')]) {
    if (Array.isArray(collection)) for (const annotation of collection) validateAnnotationGeometry(annotation, context ?? structuralContext);
  }
  if (!context || !fields.length) return;
  const key = fields[0];
  if (key === 'span') validateSpan(geometryField(event, key), context);
  else if (key === 'boundary') validateBoundary(geometryField(event, key), context);
  else validateLocation(geometryField(event, key), context);
}
