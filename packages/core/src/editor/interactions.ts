import type { FragmentEndpoint } from '@molbench/protocol/fragmentSelection';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import type { ViewportSelection } from '@molbench/protocol/session';
import type { Boundary, Location } from '@molbench/protocol/schema';
import type { ViewNavigation } from './viewTypes.ts';
import { locationEnvelope } from '@molbench/utils/coordinates';
import type { AnnotationRef, TranslationKind } from './types.ts';

export type CanonicalAnnotationIntent = { readonly cleavage?: FragmentEndpoint; readonly location: Location; readonly ref: AnnotationRef; readonly translationKind?: TranslationKind; readonly additive: boolean };

/** Range extension and annotation focus must agree. Ctrl/Meta choose cutsite geometry only. */
export function extendsAnnotationSelection(event: { readonly shiftKey: boolean }): boolean {
  return event.shiftKey;
}

export type SelectionGeometry = Pick<ViewportSelection, 'location' | 'boundary' | 'activeEnd' | 'cleavage'>;
const clamp = (value: number, length: number) => Math.max(0, Math.min(length, value));

/** The pressed/opposite endpoint stays fixed; screen and angle conversion belong to the pane. */
export function selectionAnchor(existing: SelectionGeometry | null | undefined, fallback: number, handle?: 'start' | 'end', context?: CoordinateContext): number {
  const span = existing?.location?.parts[0]?.span;
  if (span) return (handle ?? existing?.activeEnd) === 'start' ? span.end : span.start;
  if (existing?.cleavage && context) return cleavageBoundary(existing.cleavage, fallback, context);
  return existing?.boundary?.position ?? fallback;
}

/** A Shift press chooses the nearest turn around its fixed anchor; the explicit last boundary remains distinct. */
export function selectionFocus(anchor:number,position:number,{length,circular}:CoordinateContext):number {
  if(!circular||!length||position===length||Math.abs(position-anchor)===length)return position;
  const distance=position-anchor,half=length/2;
  return anchor+((distance+half)%length+length)%length-half;
}

/** A mixed endpoint uses the outside cleavage, lifted onto the nearest physical turn. */
function cleavageBoundary(cut: FragmentEndpoint, reference: number, context: CoordinateContext): number {
  const { length, circular } = context, top = cut.top.position;
  const mod = (value: number) => (value % length + length) % length;
  const bottom = circular
    ? top + (cut.topBeforeBottom ? mod(cut.bottom.position - top) : -mod(top - cut.bottom.position))
    : cut.bottom.position;
  const middle = (top + bottom) / 2;
  const offset = circular ? selectionFocus(reference, mod(middle), context) - middle : 0;
  const lower = Math.min(top, bottom) + offset, upper = Math.max(top, bottom) + offset;
  return (lower + upper) / 2 < reference ? lower : upper;
}

/** Ordinary position plus a cut is one flat range, never a recognition interval or duplex fragment. */
export function selectionIncludingCleavage(existing: SelectionGeometry | null | undefined, cut: FragmentEndpoint, context: CoordinateContext): SelectionGeometry {
  const anchor = selectionAnchor(existing, cut.top.position, undefined, context);
  return selectionFromAnchor(anchor, cleavageBoundary(cut, anchor, context) - anchor, context);
}

/** Anchor and displacement may be unrolled; the published range is always canonical and at most one turn. */
export function selectionFromAnchor(anchor: number, distance: number, { length, circular }: CoordinateContext) {
  const extent = Math.max(-length, Math.min(length, Math.round(distance))), lower = Math.min(anchor, anchor + extent);
  const start = circular ? length ? (lower % length + length) % length : 0 : clamp(lower, length);
  const end = circular ? start + Math.abs(extent) : clamp(Math.max(anchor, anchor + extent), length);
  return end > start
    ? { location: { operator: 'join' as const, parts: [{ span: { start, end }, strand: 0 }] }, boundary: null, activeEnd: extent < 0 ? 'start' as const : 'end' as const } satisfies SelectionGeometry
    : { location: null, boundary: { position: circular && length && (anchor < 0 || anchor > length) ? (anchor % length + length) % length : clamp(anchor, length) }, activeEnd: undefined } satisfies SelectionGeometry;
}

/** Ordered display axes share keyboard motion, not the underlying document coordinates. */
export function axisFocusForKey(key: string, shift: boolean, { start, end, activeEnd }: {
  start: number; end: number; activeEnd?: 'start' | 'end';
}, { length, circular }: CoordinateContext, columns = 1) {
  const distance: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns, Home: -length, End: length };
  if (!Object.hasOwn(distance, key)) return null;
  const moving = activeEnd === 'start' ? start : end;
  const destination = key === 'Home' ? 0 : key === 'End' ? length
    : !shift && start !== end && (key === 'ArrowLeft' || key === 'ArrowRight') ? (key === 'ArrowLeft' ? start : end)
      : moving + distance[key];
  return circular ? destination : clamp(destination, length);
}

export function selectionForKey(existing: SelectionGeometry | null | undefined, key: string, shift: boolean, context: CoordinateContext, columns = 1) {
  const part = existing?.location?.parts[0], span = part?.span;
  const start = span?.start ?? existing?.boundary?.position ?? part?.boundary?.position ?? 0, end = span?.end ?? start;
  const focus = axisFocusForKey(key, shift, { start, end, activeEnd: existing?.activeEnd }, context, columns);
  if (focus === null) return null;
  const anchor = shift ? selectionAnchor(existing, focus, undefined, context) : focus;
  return { selection: selectionFromAnchor(anchor, focus - anchor, context), focus };
}

/** Extend to an entire annotation, preserving both objects rather than only their anchor points. */
export function selectionIncludingLocation(existing: SelectionGeometry | null | undefined, location: Location, context: CoordinateContext): SelectionGeometry {
  const target = locationEnvelope(location, context);
  if (!target) return { location, boundary: null, activeEnd: 'end' };
  const previous = existing?.location ? locationEnvelope(existing.location, context) : null;
  const anchor = selectionAnchor(existing, target.start);
  const start = previous?.start ?? anchor, end = previous?.end ?? anchor;
  // Lift the whole target onto the nearest turn, using actual coordinates, never strand or label position.
  const midpoint = (target.start + target.end) / 2, reference = (start + end) / 2;
  // Midpoints are not explicit end-of-sequence boundaries: normalize before applying the point rule.
  const turn = (value: number) => context.circular && context.length ? (value % context.length + context.length) % context.length : value;
  const offset = selectionFocus(turn(reference), turn(midpoint), context) + reference - turn(reference) - midpoint;
  const lower = Math.min(start, target.start + offset), upper = Math.max(end, target.end + offset);
  return lower < start ? selectionFromAnchor(upper, lower - upper, context) : selectionFromAnchor(lower, upper - lower, context);
}

/** Resolve an explicit reading request; ordinary selection updates never imply navigation. */
export function resolveNavigationBoundary({selection,edge}:{selection:SelectionGeometry;edge:ViewNavigation['edge']},context:CoordinateContext):Boundary|null {
  if(selection.boundary)return {position:selection.boundary.position};
  if(!selection.location)return null;
  const point=selection.location.parts[0]?.boundary;
  if(point)return {position:point.position};
  const span=locationEnvelope(selection.location,context);
  if(!span)return null;
  const position=edge==='start'||selection.activeEnd==='start'?span.start:span.end;
  return {position:context.circular&&position>context.length?position%context.length:position};
}
