import type { Annotation, AnnotationCollection, Annotations, EditEvent, EndChemistry, Location, LocationPart, Molecule, Span } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import { fragmentGeometry, type FragmentSelection } from '@molbench/protocol/fragmentSelection';
import { businessError } from '@molbench/protocol/errors';
import { validateLocation, normalizeLocation, validateSpan, validateBoundary, validateContext, splitSpan, rangeLength } from '@molbench/protocol/coordinates';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { assertDna, hasSequence, materialName } from './sequenceValidation.ts';
import { sequenceContent } from './sequenceContent.ts';

type EditableMolecule = Molecule & Partial<Record<AnnotationCollection, Annotations | null>>;
type SequencedMolecule = EditableMolecule & { sequence: string };
const collections: AnnotationCollection[] = ['features', 'parts', 'primers', 'translations', 'warnings', 'assemblyPieces', 'lineageAnnotations', 'guides', 'orfs', 'cutsites', 'oligoFeatures'];
const contextOf = (data: SequencedMolecule) => ({ length: data.sequence.length, circular: !!data.circular });
const mod = (p: number, n: number) => ((p % n) + n) % n;
const values = (collection: Annotations | null | undefined): Annotation[] => Array.isArray(collection) ? collection : Object.values(collection || {});

function mapCollection(collection: Annotations | null | undefined, transform: (annotation: Annotation) => Annotation | null): Annotations | null | undefined {
  if (collection == null) return collection;
  return Array.isArray(collection) ? collection.flatMap(item => { const next = transform(item); return next ? [next] : []; })
    : Object.fromEntries(Object.entries(collection).flatMap(([key, item]) => { const next = transform(item); return next ? [[key, next]] : []; }));
}
function spanPieces(part: LocationPart & { span: Span }, context: CoordinateContext) {
  const pieces = splitSpan(part.span, context);
  // Subdivide one negative-strand Span in its own read order; never reorder Location parts.
  return part.strand === -1 ? pieces.reverse() : pieces;
}
function transformedLocation(location: Location, context: CoordinateContext): Location {
  const parts = location.operator === 'order' ? location.parts.flatMap<LocationPart>(part => part.span
    ? spanPieces(part, context).map(span => ({ ...part, span })) : [part]) : location.parts;
  return normalizeLocation({ ...location, parts }, context);
}
function joined(parts: LocationPart[], context: CoordinateContext) {
  const result: LocationPart[] = [];
  for (const part of parts) {
    const last = result.at(-1);
    if (!last?.span || !part.span) { result.push(part); continue; }
    let span;
    if (part.strand === -1) {
      if (last.span.start === part.span.end) span = { start: part.span.start, end: last.span.end };
    } else if (last.span.end === part.span.start) span = { start: last.span.start, end: part.span.end };
    if (span && span.end - span.start <= context.length) last.span = span;
    else result.push(part);
  }
  return normalizeLocation({ operator: 'join', parts: result }, context).parts;
}

type GeometryEdit = Pick<EditEvent, 'kind' | 'span' | 'boundary' | 'insert' | 'circular'>;

export function reverseComplementSpan(span: Span, context: CoordinateContext): Span {
  const length = span.end - span.start;
  const start = context.circular ? mod(context.length - span.end, context.length) : context.length - span.end;
  return { start, end: start + length };
}

/** Reverse complement and topology preserve canonical geometry, including empty locations. */
export function reverseComplementLocation(location: Location, context: CoordinateContext): Location {
  if (!location.parts.length) return structuredClone(location);
  return transformedLocation({ ...location, parts: location.parts.map(part => part.boundary
    ? { ...part, boundary: { position: context.length - part.boundary.position }, strand: -part.strand || 0 }
    : { ...part, span: reverseComplementSpan(part.span, context), strand: -part.strand || 0 }) }, context);
}

export function changeLocationTopology(location: Location, circular: boolean, context: CoordinateContext): Location {
  if (!location.parts.length) return structuredClone(location);
  return transformedLocation({ ...location, parts: location.parts.flatMap<LocationPart>(part => !circular && part.span
    ? spanPieces(part, context).map(span => ({ ...part, span })) : [{ ...part }]) }, { length: context.length, circular });
}

/** The only canonical annotation geometry implementation for both browser and Agent edits. */
export function transformAnnotationLocation(value: unknown, edit: GeometryEdit & { kind: "reverseComplement" }, context: CoordinateContext): Location;
export function transformAnnotationLocation(value: unknown, edit: GeometryEdit, context: CoordinateContext): Location | null;
export function transformAnnotationLocation(value: unknown, edit: GeometryEdit, context: CoordinateContext): Location | null {
  return transformKnownLocation(validateLocation(value, context), edit, context);
}

function transformKnownLocation(location: Location, edit: GeometryEdit, context: CoordinateContext): Location | null {
  if (!location.parts.length) return structuredClone(location);
  const n = context.length;
  if (edit.kind === 'reverseComplement') return reverseComplementLocation(location, context);
  if (edit.kind === 'rotate') {
    const { position: p } = validateBoundary(edit.boundary, context);
    return transformedLocation({ ...location, parts: location.parts.map(part => part.boundary
      ? { ...part, boundary: { position: p === 0 ? part.boundary.position : mod(part.boundary.position - p, n) } }
      : { ...part, span: { start: mod(part.span.start - p, n), end: mod(part.span.start - p, n) + part.span.end - part.span.start } }) }, context);
  }
  if (edit.kind === 'topology') {
    const nextContext = validateContext({ length: n, circular: edit.circular });
    return changeLocationTopology(location, nextContext.circular, context);
  }
  if (!['splice', 'extract'].includes(edit.kind ?? '')) return structuredClone(location);
  let insertLength = 0;
  const insert = edit.insert;
  if (typeof insert === 'string') insertLength = insert.length;
  else if (insert != null) {
    if (!hasSequence(insert)) throw businessError('INVALID_DNA_SEQUENCE');
    insertLength = insert.sequence.length;
  }
  if (edit.kind === 'extract') {
    const sliceSpan = validateSpan(edit.span, context), segments = splitSpan(sliceSpan, context);
    const localContext = { length: sliceSpan.end - sliceSpan.start, circular: context.circular && sliceSpan.end - sliceSpan.start === n };
    let offset = 0;
    const windows = segments.map(span => { const piece = { span, offset }; offset += span.end - span.start; return piece; });
    const ascending = windows.length === 2 ? [windows[1], windows[0]] : windows;
    const pieces = location.parts.flatMap<LocationPart>(part => {
      if (part.boundary) {
        for (const { span, offset } of windows) if (part.boundary.position >= span.start && part.boundary.position <= span.end) {
          return [{ ...part, boundary: { position: offset + part.boundary.position - span.start } }];
        }
        return [];
      }
      const out: LocationPart[] = [], windowsInReadOrder = part.strand === -1 ? [...ascending].reverse() : ascending;
      for (const original of spanPieces(part, context)) for (const { span, offset } of windowsInReadOrder) {
        const start = Math.max(original.start, span.start), end = Math.min(original.end, span.end);
        if (start < end) {
          out.push({ ...part, span: { start: offset + start - span.start, end: offset + end - span.start } });
        }
      }
      return joined(out, localContext);
    });
    return pieces.length ? transformedLocation({ ...location, parts: pieces }, localContext) : null;
  }
  const deletion = edit.span ? validateSpan(edit.span, context) : (() => { const boundary = validateBoundary(edit.boundary, context); return { start: boundary.position, end: boundary.position }; })();
  const wraps = deletion.end > n, removed = deletion.end - deletion.start;
  const nextContext = { length: n - removed + insertLength, circular: context.circular };
  const linear = (span: Span, start: number, end: number) => {
    if (start === end) {
      const first = span.start >= start ? span.start + insertLength : span.start;
      const last = span.end > start ? span.end + insertLength : span.end;
      return { start: first, end: span.start === span.end ? first : last };
    }
    if (span.start >= start && span.end <= end && span.start !== span.end) return null;
    const delta = insertLength - (end - start);
    const first = span.start < start ? span.start : span.start >= end ? span.start + delta : start + insertLength;
    const last = span.end <= start ? span.end : span.end > end ? span.end + delta : start;
    return last >= first ? { start: first, end: last } : null;
  };
  const point = (p: number) => wraps
    ? p >= deletion.end - n && p <= deletion.start ? p - (deletion.end - n) + insertLength : insertLength
    : p < deletion.start ? p : p >= deletion.end ? p + insertLength - removed : deletion.start + insertLength;
  const parts = location.parts.flatMap<LocationPart>(part => {
    if (part.boundary) {
      const p = part.boundary.position;
      const deleted = wraps ? p > deletion.start || p < deletion.end - n : p > deletion.start && p < deletion.end;
      return deleted ? [] : [{ ...part, boundary: { position: point(p) } }];
    }
    const pieces = spanPieces(part, context).flatMap(span => {
      let mapped;
      if (wraps) {
        const start = Math.max(span.start, deletion.end - n), end = Math.min(span.end, deletion.start);
        if (start < end) mapped = { start: start - (deletion.end - n) + insertLength, end: end - (deletion.end - n) + insertLength };
      } else mapped = linear(span, deletion.start, deletion.end);
      return mapped && mapped.start < mapped.end ? [{ ...part, span: mapped }] : [];
    });
    if (context.circular && part.span.end > n && insertLength) {
      const containsJunction = [-n, 0, n].some(turn => part.span.start < deletion.start + turn && part.span.end > deletion.end + turn);
      if (containsJunction) {
        const insertionStart = wraps ? 0 : deletion.start;
        const insertionEnd = insertionStart + insertLength;
        const head = pieces.find(piece => piece.span.start === insertionEnd);
        const tail = pieces.find(piece => piece.span.end === insertionStart);
        if (head) head.span.start = insertionStart;
        else if (tail) tail.span.end = insertionEnd;
      }
    }
    return joined(pieces, nextContext);
  });
  return parts.length ? transformedLocation({ ...location, parts }, nextContext) : null;
}

function transformMolecule(data: SequencedMolecule, edit: EditEvent, sequence: string, circular = !!data.circular, extractionSpan?: Span): SequencedMolecule {
  const result: SequencedMolecule = { ...structuredClone(data), sequence, circular };
  for (const collection of collections) if (data[collection] !== undefined) {
    if (extractionSpan && edit.options?.excludeCollections?.includes(collection)) {
      result[collection] = Array.isArray(data[collection]) ? [] : {};
      continue;
    }
    result[collection] = mapCollection(data[collection], annotation => {
      const originalLocation = validateLocation(annotation.location, contextOf(data));
      const location = transformKnownLocation(originalLocation, edit, contextOf(data));
      if (!location) return null;
      if (extractionSpan && edit.options?.excludePartialAnnotations?.includes(collection)) {
        const beforeLength = rangeLength(originalLocation, contextOf(data)), afterLength = rangeLength(location, contextOf(result));
        if (beforeLength !== afterLength || originalLocation.parts.some(part => {
          const boundary = part.boundary;
          return boundary && !splitSpan(extractionSpan, contextOf(data)).some(span => boundary.position >= span.start && boundary.position <= span.end);
        })) return null;
      }
      return { ...structuredClone(annotation), location };
    });
  }
  return result;
}

/** Replay a precise canonical event; observed browser molecules never become authority. */
export function applyCanonicalSequenceEdit(data: SequencedMolecule, edit: EditEvent, { mode = 'replay' }: { mode?: string } = {}): { sequenceData: SequencedMolecule; event: EditEvent } {
  if (!['normalize', 'replay'].includes(mode)) throw businessError('INVALID_EDIT_MODE');
  const event = structuredClone(edit);
  const context = contextOf(data), n = context.length;
  let sequenceData: SequencedMolecule;
  let changesFrame = false;
  if (edit.kind === 'splice') {
    let insertData: SequencedMolecule;
    if (typeof edit.insert === 'object') {
      assertDna(edit.insert);
      insertData = edit.insert;
    } else {
      insertData = { sequence: edit.insert ?? '', circular: false, extraLines: [] };
      if (edit.insert !== undefined) assertDna(insertData);
    }
    const span = edit.span ? validateSpan(edit.span, context) : null;
    if (span && edit.boundary) throw businessError('CONFLICTING_EDIT_COORDINATES');
    if (span && span.start === span.end) throw businessError('INVALID_RANGE');
    const removal = span ?? (() => { const { position } = validateBoundary(edit.boundary, context); return { start: position, end: position }; })();
    let pasted: SequencedMolecule = { ...sequenceContent(typeof edit.insert === 'object' ? structuredClone(insertData) : insertData), sequence: insertData.sequence };
    delete pasted.chromatogramData;
    if (typeof edit.insert === 'object') {
      const ids = new Set(collections.flatMap(collection => values(data[collection]).map(annotation => String(annotation.id))));
      for (const collection of collections) if (pasted[collection] !== undefined) pasted[collection] = mapCollection(pasted[collection], annotation => {
        let id = annotation.id;
        if (id == null || id === '' || ids.has(String(id))) {
          if (mode === 'replay') throw businessError('EDIT_ANNOTATION_ID_MISMATCH');
          do { id = crypto.randomUUID(); } while (ids.has(String(id)));
        }
        ids.add(String(id)); return { ...annotation, id };
      });
      event.insert = structuredClone(pasted);
    }
    if (edit.strand === -1) pasted = applyCanonicalSequenceEdit(pasted, { add: [], update: [], remove: [], kind: 'reverseComplement' }).sequenceData;
    const first = removal.start, end = removal.end;
    const sequence = end > n ? pasted.sequence + data.sequence.slice(end - n, first)
      : data.sequence.slice(0, first) + pasted.sequence + data.sequence.slice(end);
    sequenceData = transformMolecule(data, { ...edit, insert: pasted.sequence }, sequence);
    // An empty linear document receives a physical molecule, not an internal base insertion.
    if (n === 0 && !data.circular && typeof edit.insert === 'object') {
      Object.assign(sequenceData, endGeometry(pasted), { endChemistry: normalizeEndChemistry(pasted.endChemistry) });
    }
    const offset = end > n ? 0 : first;
    for (const collection of collections) if (pasted[collection] != null) {
      const copied = values(pasted[collection]).map(annotation => {
        const location = changeLocationTopology(validateLocation(annotation.location, contextOf(pasted)), false, contextOf(pasted));
        return { ...annotation, location: { ...location, parts: location.parts.map(part => part.span
          ? { ...part, span: { start: part.span.start + offset, end: part.span.end + offset } }
          : { ...part, boundary: { position: part.boundary.position + offset } }) } };
      });
      const existing = sequenceData[collection];
      sequenceData[collection] = Array.isArray(existing) || existing === undefined ? [...values(existing), ...copied]
        : { ...existing, ...Object.fromEntries(copied.map(annotation => [annotation.id, annotation])) };
    }
  } else if (edit.kind === 'extract') {
    if (edit.options && (Object.keys(edit.options).some(key => !['excludeCollections', 'excludePartialAnnotations'].includes(key))
      || Object.values(edit.options).some(list => !Array.isArray(list) || list.some(name => !collections.includes(name))))) throw businessError('INVALID_EXTRACT_OPTIONS');
    const span = validateSpan(edit.span, context);
    changesFrame = span.start !== 0;
    const sequence = splitSpan(span, context).map(part => data.sequence.slice(part.start, part.end)).join('');
    sequenceData = transformMolecule(data, edit, sequence, context.circular && span.end - span.start === n, span);
    if (edit.strand === -1) sequenceData = applyCanonicalSequenceEdit(sequenceData, { add: [], update: [], remove: [], kind: 'reverseComplement' }).sequenceData;
  } else if (edit.kind === 'reverseComplement') {
    changesFrame = true;
    sequenceData = transformMolecule(data, edit, getReverseComplementSequenceString(data.sequence));
  } else if (edit.kind === 'rotate') {
    if (!context.circular) throw businessError('ROTATION_REQUIRES_CIRCULAR');
    const { position } = validateBoundary(edit.boundary, context);
    changesFrame = position !== 0;
    sequenceData = transformMolecule(data, edit, data.sequence.slice(position) + data.sequence.slice(0, position));
  } else if (edit.kind === 'topology') {
    if (typeof edit.circular !== 'boolean') throw businessError('INVALID_TOPOLOGY');
    sequenceData = transformMolecule(data, edit, data.sequence, edit.circular);
  } else if (edit.kind === 'annotations') {
    const collection = collections.find(collection => collection === edit.collection);
    if (!collection) throw businessError('INVALID_ANNOTATION_COLLECTION');
    const byId = new Map(values(data[collection]).map(annotation => [String(annotation.id), annotation]));
    for (const id of edit.remove) { if (!byId.delete(String(id))) throw businessError('ANNOTATION_NOT_FOUND'); }
    for (const annotation of edit.update) {
      if (!byId.has(String(annotation.id))) throw businessError('ANNOTATION_NOT_FOUND');
      validateLocation(annotation.location, context); byId.set(String(annotation.id), structuredClone(annotation));
    }
    for (const annotation of edit.add) {
      if (byId.has(String(annotation.id))) throw businessError('DUPLICATE_FEATURE_ID', { v0: annotation.id ?? '?' });
      validateLocation(annotation.location, context); byId.set(String(annotation.id), structuredClone(annotation));
    }
    sequenceData = { ...structuredClone(data), [collection]: Array.isArray(data[collection]) || data[collection] === undefined ? [...byId.values()] : Object.fromEntries(byId) };
  } else if (edit.kind === 'properties') {
    if ((edit.description === undefined && edit.name === undefined)
      || (edit.description !== undefined && typeof edit.description !== 'string')
      || Object.keys(edit).some(key => !['kind', 'name', 'description', 'add', 'update', 'remove'].includes(key))
      || edit.add.length > 0 || edit.update.length > 0 || edit.remove.length > 0) throw businessError('INVALID_PROPERTY_EDIT');
    sequenceData = { ...structuredClone(data),
      ...(edit.description !== undefined ? { description: edit.description } : {}),
      ...(edit.name !== undefined ? { name: materialName(edit.name) } : {}) };
  } else if (edit.kind === 'ends') {
    sequenceData = structuredClone(data);
    for (const key of ['overhang_crick_3prime', 'overhang_watson_3prime', 'endChemistry']) if (edit[key] !== undefined) sequenceData[key] = structuredClone(edit[key]);
  } else throw businessError('INVALID_EDIT_KIND');
  if (edit.kind === 'splice') sequenceData = preserveEndStateForBaseEdit(data, sequenceData, { explicit: n === 0 && !data.circular && typeof edit.insert === 'object' });
  if (['extract', 'reverseComplement'].includes(edit.kind ?? '') && ['overhang_crick_3prime', 'overhang_watson_3prime', 'endChemistry'].some(key => Object.hasOwn(data, key))) {
    Object.assign(sequenceData, extractedEndState(data, edit.kind === 'extract' ? edit.span : null, edit.kind === 'reverseComplement' ? -1 : edit.strand ?? 1));
  }
  if (edit.kind === 'topology' && !!data.circular !== !!edit.circular) sequenceData = preserveEndStateForBaseEdit(data, sequenceData);
  const physical = (molecule: Molecule) => [!!molecule.circular, molecule.overhang_crick_3prime ?? 0, molecule.overhang_watson_3prime ?? 0, normalizeEndChemistry(molecule.endChemistry)];
  if (data.sequence !== sequenceData.sequence || changesFrame || !!data.circular !== !!sequenceData.circular) {
    // Citation coverage belongs to the original record, not to an edited DNA feature.
    const biopython = sequenceData.biopython;
    const annotations = biopython && typeof biopython === 'object' && 'annotations' in biopython ? biopython.annotations : undefined;
    const references = annotations && typeof annotations === 'object' && 'references' in annotations ? annotations.references : undefined;
    if (Array.isArray(references)) {
      const values: unknown[] = references;
      for (const reference of values) {
        if (reference && typeof reference === 'object' && 'location' in reference && Array.isArray(reference.location)) reference.location = [];
      }
    }
  }
  if (data.sequence !== sequenceData.sequence || changesFrame || JSON.stringify(physical(data)) !== JSON.stringify(physical(sequenceData))) {
    // Evidence belongs to the original template frame. Keep it immutable and mark
    // it stale before a consumer validates against the edited molecule length.
    for (const collection of collections) for (const annotation of values(sequenceData[collection])) {
      if (annotation.bindingSearch) annotation.bindingSearch = { ...annotation.bindingSearch, stale: true };
    }
  }
  const nextContext = contextOf(sequenceData);
  for (const collection of collections) for (const annotation of values(sequenceData[collection])) validateLocation(annotation.location, nextContext);
  return { sequenceData, event };
}

const unknownEndChemistry = () => ({ watson5Prime: 'unknown', crick5Prime: 'unknown' });
const normalizeEndChemistry = (value: EndChemistry | null | undefined) => ({ ...unknownEndChemistry(), ...value });
const endGeometry = (data: Molecule) => ({ overhang_crick_3prime: data.overhang_crick_3prime ?? 0, overhang_watson_3prime: data.overhang_watson_3prime ?? 0 });

export function preserveEndStateForBaseEdit(before: SequencedMolecule, after: SequencedMolecule, { explicit = false } = {}) {
  if (explicit) return after;
  const hasEnds = ['overhang_crick_3prime', 'overhang_watson_3prime', 'endChemistry'].some(key => Object.hasOwn(before, key));
  if (!hasEnds) return after;
  if (!!before.circular !== !!after.circular) {
    const geometry = endGeometry(before);
    if (after.circular && (geometry.overhang_crick_3prime || geometry.overhang_watson_3prime)) {
      throw businessError('CIRCULARIZE_OVERHANG_UNSUPPORTED');
    }
    return { ...after, overhang_crick_3prime: 0, overhang_watson_3prime: 0, endChemistry: unknownEndChemistry(), ligation: undefined };
  }
  after = { ...after, ...endGeometry(before), endChemistry: normalizeEndChemistry(before.endChemistry) };
  if (before.sequence === after.sequence) return after;
  const a = before.sequence, b = after.sequence;
  let start = 0;
  while (start < Math.min(a.length, b.length) && a[start].toUpperCase() === b[start].toUpperCase()) start += 1;
  let suffix = 0;
  while (suffix < Math.min(a.length, b.length) - start && a[a.length - suffix - 1].toUpperCase() === b[b.length - suffix - 1].toUpperCase()) suffix += 1;
  const end = a.length - suffix;
  const geometry = endGeometry(before);
  const left = Math.abs(geometry.overhang_crick_3prime), right = Math.abs(geometry.overhang_watson_3prime);
  if (!before.circular && ((left && start < left) || (right && end > a.length - right))) {
    throw businessError('OVERHANG_EDIT_REQUIRES_PHYSICAL_END');
  }
  const endChemistry = normalizeEndChemistry(before.endChemistry);
  if (start === 0) endChemistry.watson5Prime = 'unknown';
  if (end === a.length) endChemistry.crick5Prime = 'unknown';
  return { ...after, ...geometry, endChemistry, ligation: undefined };
}

/** Extract a physical viewport fragment using the existing annotation clipping and RC transforms.
 * Signed overhangs are the canonical strand-boundary projection, not another cut-site engine.
 */
export function extractFragmentSelection(data: SequencedMolecule, fragment: FragmentSelection, strand = 1, options?: EditEvent['options']): SequencedMolecule {
  const geometry = fragmentGeometry(fragment, contextOf(data));
  const edit = { kind: 'extract', span: geometry.union, options, add: [], update: [], remove: [] };
  let result = applyCanonicalSequenceEdit(data, edit).sequenceData;
  if (result.circular) result = applyCanonicalSequenceEdit(result, { kind: 'topology', circular: false, add: [], update: [], remove: [] }).sequenceData;
  // Opening a circle at a staggered cut can expose the same template columns at both ends.
  const extra = geometry.extent.end - geometry.extent.start - result.sequence.length;
  if (extra > 0) {
    const span = { start: geometry.union.start, end: geometry.union.start + extra };
    const offset = result.sequence.length;
    result.sequence += splitSpan(span, contextOf(data)).map(part => data.sequence.slice(part.start, part.end)).join('');
    for (const collection of collections) if (result[collection] != null) {
      const originals = new Map(values(data[collection]).map(annotation => [annotation.id, annotation]));
      result[collection] = mapCollection(result[collection], annotation => {
        const original = originals.get(annotation.id);
        const suffix = original && transformKnownLocation(validateLocation(original.location, contextOf(data)), { kind: 'extract', span }, contextOf(data));
        if (!suffix) return annotation;
        const parts = suffix.parts.map(part => part.span
          ? { ...part, span: { start: part.span.start + offset, end: part.span.end + offset } }
          : { ...part, boundary: { position: part.boundary.position + offset } });
        const location = validateLocation(annotation.location, contextOf(result));
        return { ...annotation, location: { ...location, parts: [...location.parts, ...parts] } };
      });
    }
  }
  Object.assign(result, {
    circular: false,
    overhang_crick_3prime: geometry.watsonStart - geometry.crickStart,
    overhang_watson_3prime: geometry.watsonEnd - geometry.crickEnd,
    endChemistry: {
      watson5Prime: fragment.left.source.kind === 'cut' ? 'P' : normalizeEndChemistry(data.endChemistry).watson5Prime,
      crick5Prime: fragment.right.source.kind === 'cut' ? 'P' : normalizeEndChemistry(data.endChemistry).crick5Prime,
    },
  });
  delete result.duplex;
  delete result.ligation;
  return strand === -1 ? applyCanonicalSequenceEdit(result, { kind: 'reverseComplement', add: [], update: [], remove: [] }).sequenceData : result;
}

/** The stored sequence is the complementary union; plain text copies only physical Watson bases. */
export function physicalWatsonSequence(data: SequencedMolecule): string {
  return data.sequence.slice(Math.max(data.overhang_crick_3prime ?? 0, 0), data.sequence.length + Math.min(data.overhang_watson_3prime ?? 0, 0));
}

export function extractedEndState(data: SequencedMolecule, range: Span | null | undefined, strand: number) {
  let geometry = endGeometry(data), chemistry = normalizeEndChemistry(data.endChemistry);
  if (range) {
    const segments = splitSpan(range, { length: data.sequence.length, circular: !!data.circular });
    chemistry = unknownEndChemistry();
    if (!data.circular && segments.length === 1) {
      const { start, end } = segments[0], length = data.sequence.length;
      const wStart = Math.max(geometry.overhang_crick_3prime, 0), cStart = Math.max(-geometry.overhang_crick_3prime, 0);
      const wEnd = length + Math.min(geometry.overhang_watson_3prime, 0), cEnd = length - Math.max(geometry.overhang_watson_3prime, 0);
      if (Math.max(start, wStart, cStart) >= Math.min(end, wEnd, cEnd)) {
        throw businessError('SINGLE_STRAND_RANGE_UNSUPPORTED');
      }
      geometry = { overhang_crick_3prime: Math.max(start, wStart) - Math.max(start, cStart),
        overhang_watson_3prime: Math.min(end, wEnd) - Math.min(end, cEnd) };
      if (start <= wStart && end > wStart) chemistry.watson5Prime = normalizeEndChemistry(data.endChemistry).watson5Prime;
      if (end >= cEnd && start < cEnd) chemistry.crick5Prime = normalizeEndChemistry(data.endChemistry).crick5Prime;
    } else geometry = { overhang_crick_3prime: 0, overhang_watson_3prime: 0 };
  }
  if (strand === -1) {
    geometry = { overhang_crick_3prime: geometry.overhang_watson_3prime, overhang_watson_3prime: geometry.overhang_crick_3prime };
    chemistry = { watson5Prime: chemistry.crick5Prime, crick5Prime: chemistry.watson5Prime };
  }
  return { ...geometry, endChemistry: chemistry };
}

