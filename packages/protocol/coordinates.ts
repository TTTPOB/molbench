import type { Span, Boundary, Location, LocationPart } from './schema.generated.ts';
export type { Span, Boundary, Location, LocationPart } from './schema.generated.ts';
export interface CoordinateContext { length: number; circular: boolean }
export type CoordinateRange = (Span & { parts?: never; position?: never })
  | (Boundary & { parts?: never; start?: never; end?: never })
  | (Location & { position?: never; start?: never; end?: never });
type DisplayRange = Exclude<CoordinateRange, Location>;

// Circular spans cover at most one turn; Location parts preserve biological order.
export { CoordinateError } from './errors.ts';
import { fail, failureContext } from './errors.ts';
const integer = (value: unknown): value is number => Number.isSafeInteger(value);
const contextShape = (value: unknown): value is CoordinateContext => object(value)
  && integer(value.length) && value.length >= 0 && typeof value.circular === 'boolean';
export function validateContext(value: unknown): CoordinateContext {
  if (!contextShape(value)) fail('COORDINATE_INVALID_CONTEXT', { path: !object(value) ? '' : !integer(value.length) || value.length < 0 ? 'length' : 'circular', expectedKeys: ['length', 'circular'] });
  return value;
}
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
function keys(value: unknown, expectedKeys: readonly string[], code: import('./errors.ts').CoordinateError['code']): asserts value is Record<string, unknown> {
  if (!object(value)) fail(code, { path: '', expectedType: 'object', expectedKeys });
  const unexpectedKeys = Object.keys(value).filter(key => !expectedKeys.includes(key));
  if (unexpectedKeys.length) fail(code, { path: '', unexpectedKeys, expectedKeys });
}

/** Wire shape checks do not invent a molecule length; contextual bounds are checked separately. */
export function validateSpanShape(value: unknown): Span {
  keys(value, ['start', 'end'], 'COORDINATE_INVALID_SPAN');
  if (!integer(value.start) || value.start < 0) fail('COORDINATE_INVALID_SPAN', { path: 'start', expectedType: 'nonnegative integer' });
  if (!integer(value.end) || value.end < value.start) fail('COORDINATE_INVALID_SPAN', { path: 'end', minimum: value.start, expectedType: 'integer' });
  if (value.start === value.end) fail('COORDINATE_EMPTY_RANGE', { path: 'end', start: value.start });
  return value as Span;
}
export function validateBoundaryShape(value: unknown): Boundary {
  keys(value, ['position'], 'COORDINATE_INVALID_BOUNDARY');
  if (!integer(value.position) || value.position < 0) fail('COORDINATE_INVALID_BOUNDARY', { path: 'position', expectedType: 'nonnegative integer' });
  return value as Boundary;
}
// Model parts retain opaque metadata; geometry and declared text fields are checked.
function assertModelLocationShape(value: unknown): asserts value is Location {
  keys(value, ['operator', 'parts'], 'COORDINATE_INVALID_LOCATION');
  if (value.operator !== 'join' && value.operator !== 'order') fail('COORDINATE_INVALID_LOCATION', { path: 'operator', expectedValues: ['join', 'order'] });
  if (!Array.isArray(value.parts)) fail('COORDINATE_INVALID_LOCATION', { path: 'parts', expectedType: 'array' });
  for (const [index, part] of value.parts.entries()) failureContext('parts[' + index + ']', { partIndex: index }, () => {
    if (!object(part)) fail('COORDINATE_INVALID_LOCATION', { path: '', expectedType: 'object' });
    if (![1, -1, 0].includes(part.strand as number)) fail('COORDINATE_INVALID_LOCATION', { path: 'strand', expectedValues: [1, -1, 0] });
    const unexpectedKeys = ['start', 'end', 'position'].filter(key => Object.hasOwn(part, key));
    if (unexpectedKeys.length) fail('COORDINATE_INVALID_LOCATION', { path: '', unexpectedKeys, expectedKeys: ['span', 'boundary', 'strand'] });
    if (Object.hasOwn(part, 'span') === Object.hasOwn(part, 'boundary')) fail('COORDINATE_INVALID_LOCATION', { path: '', exclusiveKeys: ['span', 'boundary'] });
    if (Object.hasOwn(part, 'span')) failureContext('span', {}, () => validateSpanShape(part.span));
    else failureContext('boundary', {}, () => validateBoundaryShape(part.boundary));
    for (const key of ['name', 'color', 'type'] as const) {
      if (part[key] !== undefined && typeof part[key] !== 'string') fail('COORDINATE_INVALID_LOCATION', { path: key, expectedType: 'string' });
    }
  });
}
export function validateModelLocationShape(value: unknown): Location {
  assertModelLocationShape(value);
  return value;
}

/** Incoming command geometry has no annotation metadata, even on a Location part. */
export function validateLocationShape(value: unknown) {
  const location = validateModelLocationShape(value);
  for (const [index, part] of location.parts.entries()) failureContext('parts[' + index + ']', { partIndex: index }, () => keys(part, ['span', 'boundary', 'strand'], 'COORDINATE_INVALID_LOCATION'));
  return location;
}

export function validateSpan(value: unknown, context: unknown) {
  const { length, circular } = validateContext(context);
  const span = validateSpanShape(value);
  if (circular && span.start >= length) fail('COORDINATE_INVALID_SPAN', { path: 'start', maximumExclusive: length });
  if (span.end > (circular ? span.start + length : length)) fail('COORDINATE_INVALID_SPAN', { path: 'end', maximum: circular ? span.start + length : length });
  return span;
}
export function validateBoundary(value: unknown, context: unknown) {
  const { length } = validateContext(context);
  const boundary = validateBoundaryShape(value);
  if (boundary.position > length) fail('COORDINATE_INVALID_BOUNDARY', { path: 'position', maximum: length });
  return boundary;
}
function validateLocationParts(value: unknown, context: unknown) {
  const checkedContext = validateContext(context);
  const location = validateModelLocationShape(value);
  for (const [index, part] of location.parts.entries()) failureContext('parts[' + index + ']', { partIndex: index }, () => {
    if (part.boundary !== undefined) failureContext('boundary', {}, () => validateBoundary(part.boundary, checkedContext));
    else failureContext('span', {}, () => validateSpan(part.span, checkedContext));
    if (location.operator === 'order' && part.span !== undefined && part.span.end > checkedContext.length) fail('COORDINATE_NON_CANONICAL_LOCATION', { path: 'span.end', maximum: checkedContext.length });
  });
  return { location, context: checkedContext };
}
const sameValue = (a: unknown, b: unknown): boolean => a === b || (object(a) && object(b)
  && Object.keys(a).length === Object.keys(b).length
  && Object.keys(a).every(key => Object.hasOwn(b, key) && sameValue(a[key], b[key])))
  || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => sameValue(item, b[index])));
function originJoin(first: LocationPart | undefined, second: LocationPart, context: CoordinateContext) {
  if (!context.circular || !first?.span || !second?.span || first.strand !== second.strand) return null;
  const { span: left, ...a } = first, { span: right, ...b } = second;
  if (!sameValue(a, b)) return null;
  const span = first.strand === -1
    ? left.start === 0 && right.end === context.length ? { start: right.start, end: context.length + left.end } : null
    : left.end === context.length && right.start === 0 ? { start: left.start, end: context.length + right.end } : null;
  return span && span.end - span.start <= context.length ? { ...first, span } : null;
}
/** The sole JS normalization boundary for newly constructed/external Locations. */
export function normalizeLocation(value: unknown, context: unknown) {
  const { location, context: checkedContext } = validateLocationParts(value, context);
  return normalizeKnownLocation(location, checkedContext);
}
function normalizeKnownLocation(location: Location, context: CoordinateContext) {
  if (location.operator !== 'join') return location;
  const parts: LocationPart[] = [];
  for (const part of location.parts) {
    const merged = originJoin(parts.at(-1), part, context);
    if (merged) parts[parts.length - 1] = merged;
    else parts.push(part);
  }
  return { ...location, parts };
}
/** Canonical DTOs are rejected, not silently rewritten, when normalization is needed. */
export function validateLocation(value: unknown, context: unknown) {
  const { location, context: checkedContext } = validateLocationParts(value, context);
  const normalized = normalizeKnownLocation(location, checkedContext);
  if (normalized.parts.length !== location.parts.length) fail('COORDINATE_NON_CANONICAL_LOCATION', { path: 'parts' });
  return location;
}
/**
 * Return one non-overlapping physical footprint, or null for disjoint/order/boundary paths.
 * The source parts retain their biological order and metadata; full turns retain their read-start anchor.
 */
export function contiguousSpan(location: Location, context: CoordinateContext) {
  validateLocation(location, context);
  const { parts } = location, { length, circular } = context;
  if (location.operator !== 'join' || !parts.length || !parts.every((part): part is LocationPart & { span: Span } => !!part.span)) return null;
  if (parts.length === 1) return { ...parts[0].span };
  if (parts.reduce((total, part) => total + part.span.end - part.span.start, 0) > length) return null;
  let components: Span[] = [];
  for (const part of parts) {
    for (const piece of splitSpan(part.span, context)) {
      let { start, end } = piece;
      const separate: Span[] = [];
      for (const component of components) {
        // Repeated bases are multiple contributions, not a span to deduplicate.
        if (Math.max(start, component.start) < Math.min(end, component.end)) return null;
        if (start <= component.end && end >= component.start) {
          start = Math.min(start, component.start); end = Math.max(end, component.end);
        } else separate.push(component);
      }
      components = [...separate, { start, end }];
    }
  }
  if (components.length === 1) {
    const span = components[0];
    if (circular && span.end - span.start === length) {
      // A full turn keeps its declared read-start anchor, also on the reverse strand.
      const start = parts.every(part => part.strand === -1) ? parts[0].span.end % length : parts[0].span.start;
      return { start, end: start + length };
    }
    return span;
  }
  if (circular && components.length === 2) {
    const head = components.find(span => span.start === 0), tail = components.find(span => span.end === length);
    if (head && tail) return { start: tail.start, end: length + head.end };
  }
  return null;
}

export function rangeLength(range: CoordinateRange, context: CoordinateContext): number {
  if (range?.parts !== undefined) {
    validateLocation(range, context);
    return range.parts.reduce((sum, part) => sum + rangeLength(part.span ?? part.boundary, context), 0);
  }
  if (range?.position !== undefined) { validateBoundary(range, context); return 0; }
  validateSpan(range, context);
  return range.end - range.start;
}
export function fromOve(range: Span, context: CoordinateContext) {
  const { length, circular } = validateContext(context);
  if (!range || !integer(range.start) || !integer(range.end) || range.start < 0 || range.end < 0
    || range.start >= length || range.end >= length || (range.start > range.end && !circular)) fail('COORDINATE_INVALID_OVE_RANGE', { path: !range || !integer(range.start) || range.start < 0 || range.start >= length ? 'start' : 'end', length, circular });
  return { start: range.start, end: range.end + 1 + (range.start > range.end ? length : 0) };
}
export function toOve(value: unknown, context: CoordinateContext) {
  const span = validateSpan(value, context);
  if (span.start === span.end) fail('COORDINATE_EMPTY_RANGE', { path: 'end' });
  return { start: span.start, end: (span.end - 1) % context.length };
}
type DisplayInput = Partial<Record<'position' | 'start' | 'end', unknown>>;
export function fromDisplay(range: { position: unknown; start?: never; end?: never }, context: CoordinateContext): Boundary;
export function fromDisplay(range: { start?: unknown; end?: unknown; position?: never }, context: CoordinateContext): Span;
export function fromDisplay(range: DisplayInput | null | undefined, context: CoordinateContext): Span | Boundary;
export function fromDisplay(range: DisplayInput | null | undefined, context: CoordinateContext) {
  validateContext(context);
  if (range?.position !== undefined) { const { position } = validateBoundary(range, context); return { position }; }
  if (!range || !integer(range.start) || !integer(range.end) || range.start < 1 || range.end < 1
    || range.start > context.length || range.end > context.length || (!context.circular && range.start > range.end)) fail('COORDINATE_INVALID_DISPLAY_RANGE', { path: !range || !integer(range.start) || range.start < 1 || range.start > context.length ? 'start' : 'end', length: context.length, circular: context.circular });
  return fromOve({ start: range.start - 1, end: range.end - 1 }, context);
}
export function toDisplay(range: Span & { position?: never }, context: CoordinateContext): { start: number; end: number };
export function toDisplay(range: DisplayRange | null | undefined, context: CoordinateContext): { position: number; start?: undefined; end?: undefined } | { start: number; end: number; position?: undefined };
export function toDisplay(range: DisplayRange | null | undefined, context: CoordinateContext) {
  if (range?.position !== undefined) { validateBoundary(range, context); return { position: range.position }; }
  const ove = toOve(range, context);
  return { start: ove.start + 1, end: ove.end + 1 };
}
/** Split an unrolled span only for consumers that require linear array slices. */
export function splitSpan(span: Span, context: CoordinateContext) {
  validateSpan(span, context);
  return span.end <= context.length ? [{ start: span.start, end: span.end }]
    : [{ start: span.start, end: context.length }, { start: 0, end: span.end - context.length }];
}
/** Agent wire uses explicit canonical wrappers, never legacy wrapped endpoints or segments. */
export function fromAgentWire(value: Record<string, unknown>, context: CoordinateContext) {
  validateContext(context);
  const keys = ['span', 'location', 'boundary'].filter(key => value?.[key] !== undefined);
  if (keys.length !== 1 || Object.keys(value || {}).some(key => !['span', 'location', 'boundary'].includes(key))) fail('COORDINATE_INVALID_AGENT_RANGE', { path: '', expectedKeys: ['span', 'location', 'boundary'], unexpectedKeys: Object.keys(value || {}).filter(key => !['span', 'location', 'boundary'].includes(key)) });
  const key = keys[0], coordinate = value[key];
  if (key === 'location') return failureContext(key, {}, () => validateLocation(validateLocationShape(coordinate), context));
  if (key === 'boundary') { const boundary = failureContext(key, {}, () => validateBoundary(coordinate, context)); return { position: boundary.position }; }
  const span = failureContext(key, {}, () => validateSpan(coordinate, context));
  return { start: span.start, end: span.end };
}
export function toAgentWire(value: CoordinateRange, context: CoordinateContext) {
  if (value?.parts !== undefined) { validateLocation(value, context); return { location: value }; }
  if (value?.position !== undefined) { validateBoundary(value, context); return { boundary: { position: value.position } }; }
  validateSpan(value, context);
  return { span: { start: value.start, end: value.end } };
}
