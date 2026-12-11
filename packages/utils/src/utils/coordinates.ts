import type { Location } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import { CoordinateError, validateContext, validateLocation, normalizeLocation, validateBoundary, fromOve, rangeLength, splitSpan } from '@molbench/protocol/coordinates';
export * from '@molbench/protocol/coordinates';
// Inclusive drawing operations stay distinct from canonical half-open rangeLength.
export { getRangeLength, getSequenceWithinRange, normalizePositionByRangeLength, reversePositionInRange,
  expandOrContractRangeByLength, invertRange, getPositionFromAngle, getOverlapsOfPotentiallyCircularRanges, getRangeAngles } from '@teselagen/range-utils/index.js';
export { annotationFromOve, annotationToOve, sequenceDataFromOve, sequenceDataToOve, locationEnvelope } from './sequenceCoordinates.ts';

const invalidInsdc: () => never = () => { throw new CoordinateError('COORDINATE_INVALID_INSDC'); };
function splitParts(value: string) {
  const parts = [];
  let depth = 0, begin = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '(') depth++;
    else if (value[i] === ')') { if (--depth < 0) invalidInsdc(); }
    else if (value[i] === ',' && depth === 0) { parts.push(value.slice(begin, i)); begin = i + 1; }
  }
  if (depth !== 0) invalidInsdc();
  parts.push(value.slice(begin));
  if (parts.some(part => !part)) invalidInsdc();
  return parts;
}
// This is the user-coordinate grammar, not a GenBank file parser. Numerical
// leaves use the same validated OVE adapter as every other inclusive input.
function parseLocation(value: string, context: CoordinateContext): Location {
  const group = /^(join|order|complement)\((.*)\)$/i.exec(value);
  if (group) {
    const operator = group[1].toLowerCase(), children = splitParts(group[2]);
    if (operator === 'complement') {
      if (children.length !== 1) invalidInsdc();
      const location = parseLocation(children[0], context);
      return { ...location, parts: location.parts.slice().reverse().map(part => ({ ...part, strand: -part.strand })) };
    }
    const locations = children.map(child => parseLocation(child, context));
    // A flat Location cannot silently turn mixed order/join semantics into one operator.
    if (locations.some(location => location.parts.length > 1 && location.operator !== operator)) invalidInsdc();
    return { operator, parts: locations.flatMap(location => location.parts) };
  }
  const cut = /^(\d+)\^(\d+)$/.exec(value);
  if (cut) {
    const position = Number(cut[1]), right = Number(cut[2]);
    validateBoundary({ position }, context);
    if (right !== (context.circular && position === context.length ? 1 : position + 1)) invalidInsdc();
    return { operator: 'join', parts: [{ boundary: { position }, strand: 1 }] };
  }
  const leaf = /^[<>]?(\d+)(?:\.\.[<>]?(\d+))?$/.exec(value);
  if (!leaf) invalidInsdc();
  const start = Number(leaf[1]) - 1, end = Number(leaf[2] ?? leaf[1]) - 1;
  return { operator: 'join', parts: [{ span: fromOve({ start, end }, context), strand: 1 }] };
}
/** Return ordered biological-read parts, not a rewrite of the author's source string. */
export function fromInsdc(value: unknown, context: CoordinateContext, unknownStrandIndices: unknown = []): Location {
  validateContext(context);
  if (typeof value !== 'string' || !value.trim()) invalidInsdc();
  const location = parseLocation(value.replace(/\s+/g, ''), context);
  const indices = unknownStrandIndices === true ? location.parts.map((_, index) => index) : unknownStrandIndices;
  if (!Array.isArray(indices) || indices.some(index => !Number.isInteger(index) || !location.parts[index])) invalidInsdc();
  location.parts = location.parts.map((part, index) => indices.includes(index) ? { ...part, strand: 0 } : part);
  return normalizeLocation(location, context);
}
export function toInsdc(value: unknown, context: CoordinateContext, { unknownAsForward = false } = {}) {
  const raw = value !== null && typeof value === 'object' ? value : undefined;
  const location = validateLocation(raw && 'parts' in raw && raw.parts ? raw : { operator: 'join', parts: [{ [raw && 'position' in raw && raw.position !== undefined ? 'boundary' : 'span']: value, strand: 1 }] }, context);
  if (!location.parts.length) throw new CoordinateError('COORDINATE_EMPTY_RANGE');
  const parts = location.parts.flatMap(part => {
    if (part.strand === 0 && !unknownAsForward) throw new CoordinateError('COORDINATE_UNKNOWN_STRAND');
    let text;
    if (part.boundary !== undefined) {
      const { position } = part.boundary;
      const right = context.circular && position === context.length ? 1 : position + 1;
      text = position + '^' + right;
    } else {
      if (rangeLength(part.span, context) === 0) throw new CoordinateError('COORDINATE_EMPTY_RANGE');
      const spans = splitSpan(part.span, context);
      const ranges = spans.map(span => span.end - span.start === 1 ? String(span.start + 1) : (span.start + 1) + '..' + span.end);
      // Mature INSDC readers reject nested join/order groups. Flatten a span
      // inside its parent, retaining a single root complement(join(...)) spelling.
      if (ranges.length > 1 && (location.operator === 'order' || location.parts.length > 1)) {
        if (part.strand === -1) ranges.reverse();
        return ranges.map(range => part.strand === -1 ? 'complement(' + range + ')' : range);
      }
      text = ranges.length === 1 ? ranges[0] : 'join(' + ranges.join(',') + ')';
    }
    return part.strand === -1 ? 'complement(' + text + ')' : text;
  });
  return parts.length === 1 && location.operator === 'join' ? parts[0] : location.operator + '(' + parts.join(',') + ')';
}
