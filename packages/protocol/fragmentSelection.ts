import type { Boundary, Span } from './schema.generated.ts';
import { validateBoundary, validateBoundaryShape, validateSpan, validateSpanShape, type CoordinateContext } from './coordinates.ts';
import { fail } from './errors.ts';

export type FragmentEndpoint = {
  top: Boundary;
  bottom: Boundary;
  topBeforeBottom: boolean;
  source: { kind: 'cut'; enzymeName: string; recognition: Span; strand: 1 | -1; upstream: boolean }
    | { kind: 'natural'; side: 'left' | 'right' };
};
export type FragmentSelection = { left: FragmentEndpoint; right: FragmentEndpoint };
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const invalid = () => fail('COORDINATE_INVALID_LOCATION', { path: 'fragment' });

/** Shape checks precede contextual checks, just like ordinary viewport coordinates. */
export function validateFragmentShape(value: unknown): FragmentSelection {
  if (!object(value) || Object.keys(value).some(key => key !== 'left' && key !== 'right')) return invalid();
  for (const side of ['left', 'right'] as const) {
    const end = value[side];
    if (!object(end) || Object.keys(end).some(key => !['top', 'bottom', 'topBeforeBottom', 'source'].includes(key)) || typeof end.topBeforeBottom !== 'boolean') return invalid();
    validateBoundaryShape(end.top); validateBoundaryShape(end.bottom);
    const source = end.source;
    if (!object(source)) return invalid();
    if (source.kind === 'natural') {
      if (source.side !== side || Object.keys(source).some(key => !['kind', 'side'].includes(key))) return invalid();
    } else if (source.kind === 'cut') {
      if (Object.keys(source).some(key => !['kind', 'enzymeName', 'recognition', 'strand', 'upstream'].includes(key))
        || typeof source.enzymeName !== 'string' || !source.enzymeName || (source.strand !== 1 && source.strand !== -1) || typeof source.upstream !== 'boolean') return invalid();
      validateSpanShape(source.recognition);
    } else return invalid();
  }
  return value as FragmentSelection;
}

/** Endpoints retain physical strand offsets; spans are canonical projections of that geometry. */
export function fragmentGeometry(fragment: FragmentSelection, context: CoordinateContext) {
  validateFragmentShape(fragment);
  const { length, circular } = context;
  if (length < 1) return invalid();
  for (const end of [fragment.left, fragment.right]) {
    validateBoundary(end.top, context); validateBoundary(end.bottom, context);
    if (end.source.kind === 'cut') validateSpan(end.source.recognition, context);
    else if (circular) return invalid();
  }
  const mod = (position: number) => (position % length + length) % length;
  const offset = (end: FragmentEndpoint) => !circular ? end.bottom.position - end.top.position
    : end.topBeforeBottom ? mod(end.bottom.position - end.top.position) : -mod(end.top.position - end.bottom.position);
  const watsonStart = fragment.left.top.position;
  let watsonEnd = fragment.right.top.position;
  if (circular && watsonEnd <= watsonStart) watsonEnd += length;
  const crickStart = watsonStart + offset(fragment.left), crickEnd = watsonEnd + offset(fragment.right);
  if (watsonEnd <= watsonStart || crickEnd <= crickStart || watsonEnd - watsonStart > length || crickEnd - crickStart > length
    || Math.max(watsonStart, crickStart) >= Math.min(watsonEnd, crickEnd)) return invalid();
  const extent = { start: Math.min(watsonStart, crickStart), end: Math.max(watsonEnd, crickEnd) };
  const span = (start: number, end: number): Span => ({ start: circular ? mod(start) : start, end: (circular ? mod(start) : start) + Math.min(length, end - start) });
  return { watson: span(watsonStart, watsonEnd), crick: span(crickStart, crickEnd), union: span(extent.start, extent.end), extent,
    watsonStart, watsonEnd, crickStart, crickEnd };
}
