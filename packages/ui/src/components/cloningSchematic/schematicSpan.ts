import type { Span } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import { rangeLength, toDisplay, validateContext, validateSpan, validateSpanShape } from '@molbench/protocol/coordinates';

// A recorded template traversal can repeat bases: full-circle PCR may anneal past its start.
// Keep that biological read length; only drawing/coordinate operations need one-turn pieces.
export function recordedSpanParts(span: Span, context: CoordinateContext): [Span, ...Span[]] {
  const checked = validateContext(context), value = validateSpanShape(span);
  if (!checked.circular || value.end - value.start <= checked.length) return [validateSpan(value, checked)];
  const first = validateSpan({ start: value.start, end: checked.length }, checked), rest: Span[] = [];
  let remaining = value.end - checked.length;
  while (remaining > 0) {
    const count = Math.min(remaining, checked.length);
    rest.push({ start: 0, end: count });
    remaining -= count;
  }
  return [first, ...rest];
}

export function recordedSpanLength(span: Span, context: CoordinateContext) {
  return recordedSpanParts(span, context).reduce((length, part) => length + rangeLength(part, context), 0);
}

export function recordedSpanToDisplay(span: Span, context: CoordinateContext) {
  const [first, ...rest] = recordedSpanParts(span, context);
  return { ...toDisplay(first, context), end: toDisplay(rest.at(-1) ?? first, context).end };
}

// A recorded span stays unrolled past the original template length.
export function spanCrossesOrigin(span: Span, length: number) {
  return span.end > length;
}
