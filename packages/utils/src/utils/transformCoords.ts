import type { Identifier, Location, LocationPart, Source, SourceInput, Span } from '@molbench/protocol/schema';
import type { SequencedMolecule } from './sequenceValidation.ts';
import { CoordinateError, fromInsdc, rangeLength, splitSpan, validateSpan, normalizeLocation, validateBoundary } from './coordinates.ts';

const modulo = (value: number, size: number) => ((value % size) + size) % size;
const firstPosition = (location: Location) => {
  const part = location.parts[0];
  return part.span ? part.span.start : part.boundary.position;
};

/** Oriented parental contribution, including repeated terminal homology in ordered parts. */
export function assemblyFragmentCoordinates(fragment: SourceInput, size: number, circular: boolean | null | undefined) {
  const context = { length: size, circular: !!circular };
  const left = fragment.left_location ? fromInsdc(fragment.left_location, context) : null;
  const right = fragment.right_location ? fromInsdc(fragment.right_location, context) : null;
  const start = left ? firstPosition(left) : 0;
  const last = right?.parts.at(-1);
  const end = last ? (last.span ? last.span.end : last.boundary.position) : size;
  let length = end - start;
  const spans = (location: Location) => location.parts.flatMap(part => part.span ? splitSpan(part.span, context) : []);
  const overlaps = circular && left && right && spans(left).some(a => spans(right).some(b => Math.max(a.start, b.start) < Math.min(a.end, b.end)));
  if (circular && (length < 0 || (length === 0 && left && right))) length += size;
  if (overlaps) length = size + modulo(end - start, size);
  const parts: LocationPart[] = [];
  for (let offset = 0; offset < length; offset += size) {
    const anchor = circular ? modulo(start + offset, size) : start + offset;
    parts.push({ span: validateSpan({ start: anchor, end: anchor + Math.min(size, length - offset) }, context), strand: 1 });
  }
  if (!parts.length) parts.push({ boundary: validateBoundary({ position: circular ? modulo(start, size) : start }, context), strand: 1 });
  return { location: normalizeLocation({ operator: 'join', parts }, context), advance: length - (right ? rangeLength(right, context) : 0) };
}

/** Map a canonical contiguous product span; absent parental bases cannot cross a new junction. */
export default function getTransformCoords(source: Source, parentSequenceData: readonly (SequencedMolecule | null | undefined)[], productLength: number): (span: Span | null | undefined, id: Identifier | null | undefined) => Span | null {
  const input = source.input;
  if (!input?.some(fragment => fragment.type === 'AssemblyFragment')) return () => null;
  let offset = 0;
  if (source.type === 'PCRSource') {
    const primer = parentSequenceData.find(data => data?.id === input[0].sequence);
    // PCR sources may omit the primer record from the DNA-only parent list.
    const rightLocation = input[0].right_location;
    if (typeof rightLocation !== 'string') throw new CoordinateError('COORDINATE_INVALID_INSDC');
    const positions = rightLocation.match(/\d+/g);
    if (!positions) throw new CoordinateError('COORDINATE_INVALID_INSDC');
    const length = primer?.sequence.length ?? Math.max(...positions.map(Number));
    offset = firstPosition(fromInsdc(rightLocation, { length, circular: false }));
  }
  const refs = source.type === 'PCRSource' ? [input[1]] : input;
  const fragments = refs.flatMap(ref => {
    const parent = parentSequenceData.find(data => data?.id === ref.sequence);
    if (!parent) return [];
    const context = { length: parent.sequence.length, circular: !!parent.circular };
    const contribution = assemblyFragmentCoordinates(ref, parent.sequence.length, parent.circular);
    const frame = { ref, context, offset, start: firstPosition(contribution.location), length: rangeLength(contribution.location, context) };
    offset += contribution.advance;
    return [frame];
  });
  return (span, id) => {
    if (!span) return null;
    validateSpan(span, { length: productLength, circular: true });
    const length = span.end - span.start;
    if (!length) return null;
    for (const frame of fragments.filter(frame => frame.ref.sequence === id)) {
      const relative = modulo(span.start - frame.offset, productLength);
      const wholeCircle = frame.context.circular && frame.length >= frame.context.length && productLength === frame.context.length;
      if (length > frame.context.length || (!wholeCircle && relative + length > frame.length)) continue;
      let start = frame.start + relative;
      if (frame.context.circular) start = modulo(start, frame.context.length);
      if (frame.ref.reverse_complemented) start = frame.context.length - (start + length);
      if (frame.context.circular) start = modulo(start, frame.context.length);
      const mapped = { start, end: start + length };
      validateSpan(mapped, frame.context);
      return mapped;
    }
    return null;
  };
}
