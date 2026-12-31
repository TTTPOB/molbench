import type { Annotation, AnnotationCollection, Annotations, Location, LocationPart, Molecule, Span } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import cloneDeep from 'lodash-es/cloneDeep.js';
import { moleculeLength } from './sequenceContent.ts';
import { businessError } from '@molbench/protocol/errors';
import { MOLECULE_ANNOTATION_COLLECTIONS } from '@molbench/protocol/schema';
import { CoordinateError, fromOve, toOve, validateContext, validateLocation, normalizeLocation, splitSpan } from '@molbench/protocol/coordinates';

const HIDDEN = '_molbenchCoordinateAnnotations';
const OPERATOR = '_molbenchLocationOperator';
const STRAND = '_molbenchCoordinateStrand';
const SINGLE_PART = '_molbenchSinglePartMetadata';
const coordinateCollections: readonly AnnotationCollection[] = [...MOLECULE_ANNOTATION_COLLECTIONS, 'oligoFeatures'];
type CanonicalAnnotation = Annotation & { location: Location };
type HiddenEntry = { collection: AnnotationCollection; key: string; annotation: CanonicalAnnotation };
type OveAnnotation = Pick<Annotation, 'id' | 'name' | 'type' | 'bases' | 'notes' | 'primerId'> & Record<string, unknown> & Partial<ReturnType<typeof toOve>> & {
  strand?: number; forward?: boolean; locations?: OveAnnotation[]; segments?: OveAnnotation[];
  oligoFeatures?: OveAnnotation[] | Record<string, OveAnnotation> | null;
  [OPERATOR]?: Location['operator']; [STRAND]?: number;
  [HIDDEN]?: HiddenEntry[]; [SINGLE_PART]?: { metadata: Record<string, unknown>; color?: Annotation['color'] };
};
type Carrier<A> = Pick<Molecule, 'sequence' | 'circular' | 'proteinSequence' | 'extraLines'> & Record<string, unknown> & Partial<Record<AnnotationCollection, A[] | Record<string, A> | null>> & { [HIDDEN]?: HiddenEntry[] };
type CanonicalMolecule = Molecule & Partial<Record<AnnotationCollection, Annotations | null>> & { sequence: string };
type StrandIntent = Required<Pick<Annotation, 'id'>> & { collection: AnnotationCollection; strand: LocationPart['strand'] };
type SpanPart = LocationPart & { span: Span };
const hasSpan = (part: LocationPart): part is SpanPart => part.span !== undefined;
const has = (value: object, key: PropertyKey) => Object.hasOwn(value, key);
const fail: (code: CoordinateError['code']) => never = code => { throw new CoordinateError(code); };
const contextOf = (data: Pick<Molecule, 'sequence' | 'circular'> & { noSequence?: unknown; size?: unknown }) => {
  if (typeof data?.sequence !== 'string') fail('COORDINATE_INVALID_CONTEXT');
  return validateContext({ length: moleculeLength(data), circular: data.circular === true });
};
const direction = (value: OveAnnotation, fallback = 0) => value[STRAND] === 0 ? 0 : value.strand === 1 || value.strand === -1 || value.strand === 0 ? value.strand
  : typeof value.forward === 'boolean' ? (value.forward ? 1 : -1) : fallback;
const mapCollection = <A, B>(value: A[] | Record<string, A> | null | undefined, transform: (value: A) => B) => value == null ? value : Array.isArray(value)
  ? value.map(transform) : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, transform(item)]));
function withoutGeometry(value: Record<string, unknown>) {
  const result = { ...value };
  for (const key of ['start', 'end', 'strand', 'forward', 'locations', 'segments', 'location', 'overlapsSelf', 'aminoAcids', 'translationType', OPERATOR, STRAND, SINGLE_PART]) delete result[key];
  return result;
}
function localFeatures<T extends Record<string, unknown>>(result: T, annotation: Annotation | OveAnnotation, transform: typeof annotationFromOve | typeof annotationToOve): T {
  if (annotation.oligoFeatures != null && Object.keys(annotation.oligoFeatures).length) {
    if (typeof annotation.bases !== 'string') fail('COORDINATE_INVALID_CONTEXT');
    const local = { sequence: annotation.bases, circular: false, extraLines: [], oligoFeatures: annotation.oligoFeatures,
      ...(annotation[HIDDEN] ? { [HIDDEN]: annotation[HIDDEN] } : {}) };
    const converted = transform === annotationFromOve ? sequenceDataFromOve(local) : sequenceDataToOve(local);
    Object.assign(result, { oligoFeatures: converted.oligoFeatures });
    delete result[HIDDEN];
    if (converted[HIDDEN]) Object.assign(result, { [HIDDEN]: converted[HIDDEN] });
  }
  return result;
}
export function annotationFromOve(value: unknown, context: CoordinateContext): CanonicalAnnotation {
  // Only interop range and metadata fields are read; fromOve validates each geometry below.
  const annotation = value as OveAnnotation;
  // A canonical molecule is never silently accepted as an OVE DTO.
  if (has(annotation, 'location')) fail('COORDINATE_INVALID_OVE_RANGE');
  const strand = direction(annotation);
  const ranges = annotation.locations?.length ? annotation.locations : annotation.segments?.length ? annotation.segments : [annotation];
  // A compound segment may be partial; fromOve, not this projection, validates its bounds.
  const parts = ranges.map(range => ({
    ...(range === annotation ? {} : withoutGeometry(range)), span: fromOve(range as ReturnType<typeof toOve>, context), strand: direction(range, strand),
  }));
  const single = parts.length === 1 ? annotation[SINGLE_PART] : undefined;
  if (single) parts[0] = { ...cloneDeep(single.metadata), ...parts[0] };
  // OVE traverses compound ranges on the forward axis, then reverses the whole
  // chain for a negative annotation. Canonical parts already follow read order.
  if (parts.every(part => part.strand === -1)) parts.reverse();
  const location = { operator: annotation[OPERATOR] ?? 'join', parts };
  if (annotation.overlapsSelf) {
    if (!context.circular) fail('COORDINATE_INVALID_LOCATION');
    const first = location.parts[0];
    location.parts.unshift({ span: { start: first.span.start, end: first.span.start + context.length }, strand: first.strand });
  }
  const normalized = normalizeLocation(location, context);
  const result: CanonicalAnnotation = { ...withoutGeometry(annotation), location: normalized };
  if (single && has(single.metadata, 'color')) {
    if (has(single, 'color')) result.color = cloneDeep(single.color);
    else delete result.color;
  }
  return localFeatures(result, annotation, annotationFromOve);
}

// Compute only that envelope; never reorder or coalesce the actual biological parts.
/** Smallest forward-axis span envelope; boundaries and empty locations remain unrepresentable. */
export function locationEnvelope(location: Location, context: CoordinateContext): Span | null {
  const sourceParts = location.parts;
  if (!sourceParts.length || sourceParts.some(part => part.boundary !== undefined) || !sourceParts.every(hasSpan)) return null;
  const parts = sourceParts.every(part => part.strand === -1) ? sourceParts.slice().reverse() : sourceParts;
  if (parts.length === 1) return parts[0].span;
  const spans = parts.flatMap(part => splitSpan(part.span, context)).sort((a, b) => a.start - b.start);
  const merged: Span[] = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else merged.push({ ...span });
  }
  if (!context.circular) return { start: merged[0].start, end: merged[merged.length - 1].end };
  let gap = -1, start = merged[0].start, end = merged[0].end;
  for (let index = 0; index < merged.length; index++) {
    const current = merged[index], next = merged[(index + 1) % merged.length];
    const nextStart = next.start + (index === merged.length - 1 ? context.length : 0);
    if (nextStart - current.end > gap) {
      gap = nextStart - current.end; start = next.start;
      end = current.end + (current.end < start ? context.length : 0);
    }
  }
  return gap === 0 ? { start: parts[0].span.start, end: parts[0].span.start + context.length } : { start, end };
}
/** A leading unannotated turn at the same anchor extends the following path. */
export function annotationPath(originalLocation: Location, context: CoordinateContext) {
  const [first, next] = originalLocation.parts;
  const overlapsSelf = context.circular && next?.span && first.span && first.span.end - first.span.start === context.length
    && first.span.start === next.span.start && first.strand === next.strand && Object.keys(first).every(key => ['span', 'strand'].includes(key));
  const location = overlapsSelf ? { ...originalLocation, parts: originalLocation.parts.slice(1) } : originalLocation;
  return { location, overlapsSelf: !!overlapsSelf };
}
export function annotationToOve(annotation: Annotation, context: CoordinateContext): OveAnnotation & ReturnType<typeof toOve> & { locations?: ReturnType<typeof toOve>[] } {
  if (['start', 'end', 'locations', 'segments', 'strand', 'forward'].some(key => has(annotation, key))) fail('COORDINATE_INVALID_LOCATION');
  const originalLocation = validateLocation(annotation.location, context);
  const { location, overlapsSelf } = annotationPath(originalLocation, context);
  const enclosing = locationEnvelope(location, context);
  if (!enclosing) fail('COORDINATE_EMPTY_RANGE');
  const spanParts = location.parts;
  if (!spanParts.every(hasSpan)) fail('COORDINATE_EMPTY_RANGE');
  const nativeParts = spanParts.every(part => part.strand === -1) ? spanParts.slice().reverse() : spanParts;
  const locations: (OveAnnotation & ReturnType<typeof toOve>)[] = nativeParts.map(part => ({ ...withoutGeometry(part), ...toOve(part.span, context), strand: part.strand,
    ...(part.strand === 0 ? { [STRAND]: 0 } : { forward: part.strand === 1 }) }));
  for (const item of locations) { delete item.span; if (item.forward === undefined) delete item.forward; }
  const strand = location.parts.every(part => part.strand === location.parts[0].strand) ? location.parts[0].strand : 0;
  const result: ReturnType<typeof annotationToOve> = { ...withoutGeometry(annotation), ...toOve(enclosing, context), strand };
  if (strand !== 0) result.forward = strand === 1;
  else result[STRAND] = 0;
  if (location.operator !== 'join') result[OPERATOR] = location.operator;
  if (overlapsSelf) result.overlapsSelf = true;
  if (locations.length > 1) result.locations = locations;
  else {
    const metadata: Partial<LocationPart> = { ...location.parts[0] };
    delete metadata.span;
    delete metadata.strand;
    if (Object.keys(metadata).length) {
      // Detached OVE edit/export consumers have no canonical baseline to look up.
      result[SINGLE_PART] = { metadata, ...(has(annotation, 'color') ? { color: annotation.color } : {}) };
      if (has(metadata, 'color')) result.color = metadata.color;
    }
  }
  return localFeatures(result, annotation, annotationToOve);
}
function transformMolecule<A extends Record<string, unknown>, B extends Record<string, unknown>>(data: Carrier<A>, transform: (annotation: A, context: CoordinateContext) => B): Carrier<B> & { sequence: string } {
  const context = contextOf(data), cloned = cloneDeep(data), result: Record<string, unknown> = cloned;
  for (const type of coordinateCollections) if (result[type] != null) {
    result[type] = mapCollection(cloned[type], annotation => transform(annotation, context));
  }
  // contextOf checked sequence and every known collection was remapped A -> B above.
  return result as Carrier<B> & { sequence: string };
}

/** Convert an external OVE molecule once at its ingress, preserving all non-geometric data. */
export function sequenceDataFromOve(oveData: Carrier<OveAnnotation> & { features: OveAnnotation[] }, options?: { strandIntents?: unknown }): CanonicalMolecule & { features: CanonicalAnnotation[] };
export function sequenceDataFromOve(oveData: unknown, options?: { strandIntents?: unknown }): CanonicalMolecule;
export function sequenceDataFromOve(oveData: unknown, { strandIntents = [] }: { strandIntents?: unknown } = {}): CanonicalMolecule {
  // contextOf and annotationFromOve validate geometry; opaque carrier metadata is only copied.
  const result = transformMolecule(oveData as Carrier<OveAnnotation>, annotationFromOve), context = contextOf(result);
  if (!has(result, 'extraLines')) result.extraLines = [];
  for (const { collection, key, annotation } of result[HIDDEN] || []) {
    validateLocation(annotation.location, context);
    const target = result[collection];
    if (Array.isArray(target)) target.splice(Number(key), 0, annotation);
    else if (target) target[key] = annotation;
    else fail('COORDINATE_INVALID_OVE_RANGE');
  }
  delete result[HIDDEN];
  for (const key of ['size', 'topology', 'proteinSize']) delete result[key];
  if (!Array.isArray(strandIntents)) throw businessError('EDIT_ANNOTATION_ID_MISMATCH');
  // Each intent's strand, collection and identity are checked against converted annotations below.
  for (const intent of strandIntents as StrandIntent[]) {
    if (![1, -1].includes(intent?.strand)) throw businessError('INVALID_STRAND');
    const collection = intent.collection;
    const matches = coordinateCollections.includes(collection) && intent.id != null
      ? Object.values(result[collection] || {}).filter(annotation => String(annotation.id) === String(intent.id)) : [];
    if (matches.length !== 1) throw businessError('EDIT_ANNOTATION_ID_MISMATCH', { collection, id: intent.id });
    // An explicit native edit sets one direction for the whole annotation.
    // Without an intent, ordinary OVE normalization must not invent a direction.
    const target = matches[0];
    const wasReverse = target.location.parts.every(part => part.strand === -1);
    const parts = wasReverse === (intent.strand === -1) ? target.location.parts : target.location.parts.slice().reverse();
    target.location = { ...target.location, parts: parts.map(part => ({ ...part, strand: intent.strand })) };
  }
  return result;
}
/** Project canonical content only when handing it to an OVE component or mature sequence library. */
export function sequenceDataToOve(canonicalMolecule: Molecule & { features: Annotation[] }): Carrier<ReturnType<typeof annotationToOve>> & { sequence: string; features: ReturnType<typeof annotationToOve>[] };
export function sequenceDataToOve(canonicalMolecule: Molecule): Carrier<ReturnType<typeof annotationToOve>> & { sequence: string };
export function sequenceDataToOve(canonicalMolecule: Molecule): Carrier<ReturnType<typeof annotationToOve>> & { sequence: string } {
  const source = cloneDeep(canonicalMolecule), context = contextOf(source), hidden: HiddenEntry[] = [];
  // Unrenderable annotations travel outside OVE's geometry arrays, never as fake ranges.
  // The edit sink must shift their canonical locations using the explicit content edit.
  for (const collection of coordinateCollections) {
    if (source[collection] == null) continue;
    const array = Array.isArray(source[collection]);
    const visible: [string, Annotation][] = [];
    for (const [key, annotation] of Object.entries(source[collection])) {
      const location = validateLocation(annotation.location, context);
      if (!location.parts.length || location.parts.some(part => part.boundary || part.span.start === part.span.end)) hidden.push({ collection, key, annotation: { ...annotation, location } });
      else visible.push([key, annotation]);
    }
    source[collection] = array ? visible.map(([, annotation]) => annotation) : Object.fromEntries(visible);
  }
  const result = transformMolecule(source, annotationToOve);
  result.size = context.length;
  result.topology = source.circular ? 'circular' : 'linear';
  if (typeof source.proteinSequence === 'string') result.proteinSize = source.proteinSequence.length;
  if (hidden.length) result[HIDDEN] = hidden;
  return result;
}
