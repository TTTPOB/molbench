import type { CloningSchematicModel } from './cloningSchematicModel';
import { recordedSpanParts } from './schematicSpan.ts';

type Range = CloningSchematicModel['product']['ranges'][number];
type Model = Pick<CloningSchematicModel, 'inputs' | 'product'>;

// One colour per direct input, shared by the step-details schematic and the
// process-graph hover overlay so both views name the same input the same way.
export const highlightColors = ['#c0392b', '#1f6feb', '#2e7d32', '#8e44ad', '#b9770e'];

export const colorOf = (inputIndex: number) => highlightColors[inputIndex % highlightColors.length];

// A wrapped recorded range becomes two highlights so both stay inside the map.
export function rangesOf(used: Range['span'] | null, length: number | null, inputIndex: number) {
  if (!used || length === null || !Number.isInteger(length)) return [];
  return recordedSpanParts(used, { length, circular: true }).map(span => ({ span, inputIndex }));
}

export const colored = (ranges: readonly Range[] | null | undefined) => (ranges || []).map(range => ({ ...range, color: colorOf(range.inputIndex) }));

// On a product, one highlight that covers the whole map would hide the feature names
// it is meant to sit behind without saying which part came from which input, so that
// single highlight is not drawn. Several partial ranges that together cover a product
// are different: they are how a multi-input assembly shows its segments. An input's
// own map keeps its recorded span even when it is the whole material, because there
// the colour is how the input is matched to its segment on the product.
export function visibleRanges(ranges: readonly Range[] | null | undefined, length: number) {
  if (!Number.isInteger(length)) return [];
  return (ranges || []).filter(range => !(range.span.end - range.span.start >= length));
}

// The segments a product map shows: as many recorded ranges as the step has
// contributing inputs. A single input would only cover the whole product, so
// nothing is drawn rather than hiding the product's own features.
export function productHighlightRanges(model: Model | null | undefined) {
  if (!model) return [];
  const mapped = model.inputs
    .filter(input => input.sequenceId !== null && input.sequenceId !== undefined);
  return mapped.length > 1 ? colored(visibleRanges(model.product.ranges, model.product.length)) : [];
}

// The product segments one material contributed, in the colour that step gives it.
// The rules are exactly the product-side rules above: only a step whose recorded
// coordinates reproduce the product length has segments at all, and a single-input
// product draws nothing. Used when a material is hovered and the graph shows where
// it goes: only the part of each later product that came from it is marked.
export function inputProductRanges(model: Model | null | undefined, sequenceId: CloningSchematicModel['inputs'][number]['sequenceId']) {
  if (!model) return null;
  const indices = model.inputs
    .filter(input => input.sequenceId === sequenceId)
    .map(input => input.index);
  if (!indices.length) return null;
  const color = colorOf(indices[0]);
  const ranges = productHighlightRanges(model)
    .filter(range => indices.indexOf(range.inputIndex) !== -1)
    .map(range => ({ ...range, color }));
  return { index: indices[0], color, ranges };
}

// What the process graph draws while one step is hovered: for every direct input
// card the recorded span this step takes from it, in that input's colour, and the
// product's own per-input segments. A material used twice keeps one card colour
// and accumulates both spans.
export function schematicCardHighlights(model: Model | null | undefined) {
  if (!model) return null;
  const inputs = new Map<number, NonNullable<ReturnType<typeof inputProductRanges>>>();
  model.inputs.forEach(input => {
    if (input.sequenceId === null || input.sequenceId === undefined) return;
    const ranges = colored(input.highlightRanges || rangesOf(input.usedSpan, input.length, input.index));
    const known = inputs.get(input.sequenceId);
    if (known) known.ranges = known.ranges.concat(ranges);
    else inputs.set(input.sequenceId, { index: input.index, color: colorOf(input.index), ranges });
  });
  return { inputs, productRanges: productHighlightRanges(model) };
}
