// Read-only projection of recorded step facts into a cloning schematic model.
// Every value comes from recorded project state: this module reads fields, slices
// recorded coordinates and adds up recorded lengths. It never searches, aligns,
// predicts or scores DNA.

import { fromInsdc, rangeLength, splitSpan, CoordinateError, validateSpan } from '@molbench/utils/coordinates';
import { reverseComplementSpan } from '@molbench/utils/canonicalSequenceEdits';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { recordedSpanLength } from './schematicSpan.ts';

import type { Source, SourceInput, Molecule, Primer, Span, Location, LocationPart } from '@molbench/protocol/schema';

type SchematicKind = 'pcr' | 'overhang' | 'homology' | 'anneal' | 'extension' | 'generic';
type SourceView = Pick<Source, 'id' | 'type' | 'input' | 'left_edge' | 'right_edge' | 'restriction_enzymes'> & Partial<Pick<Source, 'circular' | 'forward_primer' | 'reverse_primer' | 'overlap_pcr'>>;
type MoleculeView = Pick<Molecule, 'sequence' | 'name' | 'circular' | 'ligation' | 'overhang_crick_3prime' | 'overhang_watson_3prime'>;
type PrimerView = Pick<Primer, 'id' | 'name' | 'sequence'>;
type Environment = {
  readMolecule: (id: NonNullable<SourceInput['sequence']>) => MoleculeView | null | undefined;
  primers: readonly PrimerView[];
  nameOf: (id: SourceInput['sequence'] | null) => string;
};
type StepEnvironment = Environment & { source: SourceView; productLength: number };
type RecordedParts = { parts: [LocationPart, ...LocationPart[]]; length: number };
type ProductRange = { span: Span; inputIndex: number };
export type ProductSourceRange = { span: Span } & (
  | { kind: 'input'; inputIndex: number }
  | { kind: 'overlap' | 'added' }
);
type InputView = Pick<ReturnType<typeof buildInput>,
  'index' | 'name' | 'isPrimer' | 'length' | 'circular' | 'reverseComplemented' | 'usedSpan'>
  & Partial<Pick<ReturnType<typeof buildInput>, 'displayLeft' | 'displayRight'>>
  & {
    sequenceId: ReturnType<typeof material>['sequenceId'];
    cutEnds?: NonNullable<ReturnType<typeof cutEnd>>[];
    highlightRanges?: ProductRange[];
  };
type SchematicCommon = {
  sourceType: string;
  enzymes: string[];
  product: { sequenceId: number; name: string; length: number; circular: boolean; ranges: ProductRange[] };
  inputs: InputView[];
  seams: ReturnType<typeof buildSeams>;
  restriction: ReturnType<typeof buildRestrictionEnds> | null;
  missingCutRecords: boolean;
};
export type CloningSchematicModel = SchematicCommon & (
  | { kind: 'pcr'; pcr: ReturnType<typeof buildPcr>; duplex: null; extension: null }
  | { kind: 'anneal'; pcr: null; duplex: ReturnType<typeof buildDuplex>; extension: null }
  | { kind: 'extension'; pcr: null; duplex: null; extension: ReturnType<typeof buildExtension> & { ranges: ProductRange[]; productRanges: ProductRange[] } }
  | { kind: Exclude<SchematicKind, 'pcr' | 'anneal' | 'extension'>; pcr: null; duplex: null; extension: null }
);

const isInteger = (value: unknown): value is number => Number.isInteger(value);
const present = <Value>(value: Value | null): value is Value => value !== null;

const overhangTypes = new Set<Source['type']>(['LigationSource', 'RestrictionAndLigationSource']);
const homologyTypes = new Set<Source['type']>(['GibsonAssemblySource', 'InFusionSource', 'OverlapExtensionPCRLigationSource',
  'InVivoAssemblySource', 'HomologousRecombinationSource']);

/** Which preview a recorded step can draw. Unrecognized operations get the generic one. */
export function schematicKind(sourceType: Source['type']): SchematicKind {
  if (sourceType === 'PCRSource') return 'pcr';
  if (overhangTypes.has(sourceType) || sourceType === 'RestrictionEnzymeDigestionSource') return 'overhang';
  if (homologyTypes.has(sourceType)) return 'homology';
  if (sourceType === 'OligoHybridizationSource') return 'anneal';
  if (sourceType === 'PolymeraseExtensionSource') return 'extension';
  return 'generic';
}

const asCount = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const asText = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
const asBases = (value: unknown) => {
  const text = asText(value);
  return text ? text.toUpperCase() : null;
};

// Recorded source locations retain their original text; geometry is canonical.
function recordedParts(location: unknown, length: number | null, circular: boolean): RecordedParts | null {
  const value = asText(location);
  if (!value || !isInteger(length) || length < 1) return null;
  try {
    const [first, ...rest] = fromInsdc(value, { length, circular }).parts;
    return first ? { parts: [first, ...rest], length } : null;
  }
  catch (error) { if (error instanceof CoordinateError) return null; throw error; }
}
function partsLength(parts: Location['parts'], length: number) {
  return rangeLength({ operator: 'join', parts }, { length, circular: true });
}
function partsBases(sequence: string | null, parts: Location['parts']) {
  if (!sequence) return null;
  const context = { length: sequence.length, circular: true };
  const bases = parts.map(part => {
    if (part.boundary) return '';
    const text = splitSpan(part.span, context).map(span => sequence.slice(span.start, span.end)).join('');
    return part.strand === -1 ? getReverseComplementSequenceString(text) : text;
  }).join('');
  return bases ? bases.toUpperCase() : null;
}
function terminalRegion({ sequence, length, circular, location, kind }: { sequence: string | null; length: number | null; circular: boolean; location: unknown; kind: SchematicKind }) {
  const recorded = recordedParts(location, length, circular);
  if (!recorded) return null;
  const { parts } = recorded;
  return { recordedLocation: asText(location), location: { operator: 'join', parts } satisfies Location,
    length: partsLength(parts, recorded.length), sequence: partsBases(sequence, parts), kind };
}
function span(range: Span | null, length: number | null | undefined) {
  return range && length != null ? rangeLength(range, { length, circular: true }) : null;
}
// A contribution may run across several product turns; each highlight spans at most one.
function splitContribution(range: Span | null, length: number) {
  if (!range || !isInteger(length) || length < 1) return [];
  const out = [];
  let remaining = range.end - range.start, start = range.start % length;
  while (remaining > 0) {
    const amount = Math.min(remaining, length);
    out.push({ span: { start, end: start + amount } });
    remaining -= amount; start = (start + amount) % length;
  }
  return out;
}
function mirror(span: Span, length: number, circular: boolean) {
  const context = { length, circular };
  return reverseComplementSpan(validateSpan(span, context), context);
}
const firstBoundary = (region: ReturnType<typeof terminalRegion>) => region?.location.parts[0]?.span?.start ?? region?.location.parts[0]?.boundary?.position;
const lastBoundary = (region: ReturnType<typeof terminalRegion>) => region?.location.parts.at(-1)?.span?.end ?? region?.location.parts.at(-1)?.boundary?.position;

function material({ sequenceId, nameOf, readMolecule, primers }: Environment & { sequenceId: SourceInput['sequence'] | null }) {
  const primer = primers.find(item => item && item.id === sequenceId) || null;
  const data = sequenceId == null ? null : readMolecule(sequenceId) || null;
  const sequence = asBases(primer && primer.sequence) || asBases(data && data.sequence);
  return {
    sequenceId,
    name: nameOf(sequenceId),
    isPrimer: Boolean(primer),
    sequence,
    data,
    length: sequence ? sequence.length : null,
    circular: Boolean(data && data.circular),
  };
}

function buildInput({ edge, index, kind, readMolecule, primers, nameOf }: Environment & { edge: SourceInput; index: number; kind: SchematicKind }) {
  const sequenceId = edge && edge.sequence !== undefined ? edge.sequence : null;
  const record = material({ sequenceId, nameOf, readMolecule, primers });
  const reverseComplemented = Boolean(edge && edge.reverse_complemented);
  const leftLocation = asText(edge && edge.left_location);
  const rightLocation = asText(edge && edge.right_location);
  // INSDC end locations already use the assembly orientation, including RC inputs.
  const orientedSequence = reverseComplemented && record.sequence
    ? getReverseComplementSequenceString(record.sequence) : record.sequence;
  const region = (location: unknown) => terminalRegion({ sequence: orientedSequence, length: record.length, circular: record.circular, location, kind });
  const displayLeft = region(leftLocation);
  const displayRight = region(rightLocation);
  // Map the oriented span back to the original input map, not the product frame.
  let usedSpan: Span | null = null;
  const start = leftLocation ? firstBoundary(displayLeft) : (record.circular ? null : 0);
  const end = rightLocation ? lastBoundary(displayRight) : (record.circular ? null : record.length);
  if (isInteger(start) && isInteger(end) && record.length !== null && (record.circular || end > start)) usedSpan = {
    start: record.circular ? start % record.length : start,
    end: record.circular ? start % record.length + (end - start > 0 ? end - start : end - start + record.length) : end,
  };
  if (usedSpan && reverseComplemented && record.length !== null) usedSpan = mirror(usedSpan, record.length, record.circular);
  return {
    index, sequenceId, name: record.name, isPrimer: record.isPrimer, length: record.length,
    circular: record.circular, reverseComplemented, displayLeft, displayRight, usedSpan,
  };
}

// A recorded cut end names the watson cut and the signed overhang that offsets the
// crick cut (pydna: crick = watson - overhang), so both strand cuts are known from the
// saved pair. The position stays in the input's own forward coordinates.
function cutEnd({ end, cut, length, circular }: { end: 'left' | 'right'; cut: Source['left_edge']; length: number | null | undefined; circular: boolean }) {
  if (!cut || !isInteger(cut.boundary?.position)) return null;
  const overhang = isInteger(cut.overhang) ? cut.overhang : null;
  const position = cut.boundary?.position;
  let crickPosition = overhang === null ? null : position - overhang;
  if (crickPosition !== null && circular && isInteger(length) && length > 0) {
    crickPosition = ((crickPosition % length) + length) % length;
  }
  return { end, enzyme: asText(cut.enzyme), boundary: { position }, overhang, crickBoundary: crickPosition === null ? null : { position: crickPosition } };
}

// The product keeps the cut of every fragment end it was assembled from, recorded 1:1
// with the assembly inputs in the input's own forward coordinates. A step saved before
// those cuts were recorded has none, and then no cut marker is invented from the span.
function recordedCutEnds(product: MoleculeView | null, input: InputView) {
  const recorded = product && product.ligation && Array.isArray(product.ligation.inputCuts)
    ? product.ligation.inputCuts : null;
  if (!recorded) return [];
  const entry = recorded[input.index] || null;
  if (!entry || (isInteger(entry.inputIndex) && entry.inputIndex !== input.index)) return [];
  const ends: ['left' | 'right', Source['left_edge']][] = [['left', entry.left], ['right', entry.right]];
  return ends.map(([end, cut]) => cutEnd({ end, cut, length: input.length, circular: input.circular }))
    .filter(present);
}

// A seam joins the display-right end of one fragment to the display-left end of the
// next one, and one pair closes a circular assembly. In every recorded example both
// sides hold the same bases, so a single set of bases represents the join.
function buildSeams({ inputs, product, kind }: { inputs: readonly InputView[]; product: MoleculeView; kind: SchematicKind }) {
  const total = inputs.length;
  if (!total) return [];
  const pairs = [];
  for (let index = 0; index < total - 1; index += 1) pairs.push([index, index + 1]);
  if (product.circular) pairs.push([total - 1, 0]);
  return pairs.map(([leftIndex, rightIndex], index) => {
    const left = inputs[leftIndex];
    const right = inputs[rightIndex];
    const leftEnd = left.displayRight;
    const rightEnd = right.displayLeft;
    const found = product.ligation?.junctions.find(item => item.leftInputIndex === leftIndex && item.rightInputIndex === rightIndex) || null;
    return {
      index, leftIndex, rightIndex, leftName: left.name, rightName: right.name,
      closesAssembly: rightIndex === 0,
      length: leftEnd && leftEnd.length !== undefined ? leftEnd.length : null,
      otherLength: rightEnd && rightEnd.length !== undefined ? rightEnd.length : null,
      sequence: (leftEnd && leftEnd.sequence) || (rightEnd && rightEnd.sequence) || null,
      kind,
      junction: found ? { status: asText(found.status) || 'unknown', reason: asText(found.reason) } : null,
    };
  });
}

// Place every used input span on the product by arithmetic on recorded lengths: the
// product is the inputs laid end to end, minus the recorded overlap at every join.
// Inconsistent arithmetic means the placement is not recorded, so nothing is drawn.
function assemblyProductRanges({ inputs, seams, productLength, circular }: { inputs: readonly InputView[]; seams: ReturnType<typeof buildSeams>; productLength: number; circular: boolean }) {
  if (!inputs.length || inputs.some(input => !input.usedSpan)) return [];
  const spans = inputs.map(input => span(input.usedSpan, input.length));
  if (!spans.every((value): value is number => Boolean(value))) return [];
  const overlaps = seams.map(seam => seam.length ?? 0);
  if (seams.some((seam, index) => overlaps[index] !== (seam.otherLength ?? 0)
    || overlaps[index] > Math.min(spans[seam.leftIndex], spans[seam.rightIndex]))) return [];
  const ranges: ProductRange[] = [];
  let offset = 0;
  for (let index = 0; index < inputs.length; index += 1) {
    if (index > 0) offset += spans[index - 1] - overlaps[index - 1];
    ranges.push({ span: { start: offset, end: offset + spans[index] }, inputIndex: index });
  }
  const closing = circular ? overlaps[overlaps.length - 1] : 0;
  const produced = ranges[ranges.length - 1].span.end - closing;
  if (produced !== productLength) return [];
  return ranges.flatMap(range => splitContribution(range.span, productLength)
    .map(part => ({ ...part, inputIndex: range.inputIndex })));
}

/** Classify the same placements that the schematic draws, without assigning a join to either input. */
export function productSourceRanges(model: CloningSchematicModel): ProductSourceRange[] {
  const { ranges, length, circular } = model.product;
  if (!ranges.length) return [];
  const placed = ranges.flatMap(range => splitSpan(range.span, { length, circular })
    .map(span => ({ span, inputIndex: range.inputIndex })));
  const boundaries = [...new Set([0, length, ...placed.flatMap(({ span }) => [span.start, span.end])])].sort((a, b) => a - b);
  const result: ProductSourceRange[] = [];
  for (let index = 1; index < boundaries.length; index++) {
    const span = { start: boundaries[index - 1], end: boundaries[index] };
    const covering = placed.filter(range => range.span.start <= span.start && span.end <= range.span.end);
    if (covering.length > 1) result.push({ span, kind: 'overlap' });
    else if (covering.length === 1) result.push({ span, kind: 'input', inputIndex: covering[0].inputIndex });
    else if (model.kind === 'pcr') result.push({ span, kind: 'added' });
    else return [];
  }
  return result;
}

function enzymesOf(source: SourceView) {
  const listed = Array.isArray(source.restriction_enzymes)
    ? source.restriction_enzymes.map(asText).filter(present) : [];
  if (listed.length) return [...new Set(listed)];
  const edges = [source.left_edge, source.right_edge].map(edge => asText(edge && edge.enzyme)).filter(present);
  return [...new Set(edges)];
}

function buildPrimer({ edge, role, primers, nameOf }: Pick<Environment, 'primers' | 'nameOf'> & { edge: SourceInput | null | undefined; role: 'forwardPrimer' | 'reversePrimer' }) {
  const id = edge && edge.sequence !== undefined ? edge.sequence : null;
  const record = primers.find(item => item && item.id === id) || null;
  const sequence = asBases(record && record.sequence);
  const length = sequence ? sequence.length : null;
  // The annealed part sits at the 3prime end of either primer, and the recorded
  // location covers exactly that part.
  const annealLocation = role === 'forwardPrimer' ? asText(edge && edge.right_location) : asText(edge && edge.left_location);
  const tailLocation = role === 'forwardPrimer' ? asText(edge && edge.left_location) : asText(edge && edge.right_location);
  const parts = recordedParts(annealLocation, length, false);
  const annealLength = parts ? partsLength(parts.parts, parts.length) : null;
  const tailLength = length !== null && annealLength !== null ? length - annealLength : null;
  return {
    id, role, name: nameOf(id), length, annealLength, tailLength,
    hasTail: Boolean(tailLocation) || (tailLength !== null && tailLength > 0),
  };
}

function buildPcr({ source, readMolecule, primers, nameOf, productLength, circular }: StepEnvironment & { circular: boolean }) {
  const edges = Array.isArray(source.input) ? source.input : [];
  const templateEdge = edges[1] || null;
  const templateId = templateEdge && templateEdge.sequence !== undefined ? templateEdge.sequence : null;
  const record = material({ sequenceId: templateId, nameOf, readMolecule, primers });
  const leftParts = recordedParts(templateEdge && templateEdge.left_location, record.length, record.circular);
  const rightParts = recordedParts(templateEdge && templateEdge.right_location, record.length, record.circular);
  let amplified: { span: Span; length: number; templateLength: number } | null = null;
  if (leftParts && rightParts) {
    const first = leftParts.parts[0], last = rightParts.parts.reduce((_previous, part) => part);
    const start = first.span?.start ?? first.boundary?.position, end = last.span?.end ?? last.boundary?.position;
    const length = leftParts.length;
    if (isInteger(start) && isInteger(end) && (record.circular || end > start)) {
      const oriented = record.circular ? { start: start % length, end: start % length + (end - start > 0 ? end - start : end - start + length) } : { start, end };
      const selected = templateEdge?.reverse_complemented ? mirror(oriented, length, record.circular) : oriented;
      amplified = { span: selected, length: recordedSpanLength(selected, { length, circular: !!record.circular }), templateLength: length };
    }
  }
  const forward = buildPrimer({ edge: edges[0], role: 'forwardPrimer', primers, nameOf });
  const reverse = buildPrimer({ edge: edges[2], role: 'reversePrimer', primers, nameOf });
  const template = {
    index: 0, sequenceId: templateId, name: record.name, isPrimer: false, length: record.length,
    circular: record.circular, reverseComplemented: Boolean(templateEdge && templateEdge.reverse_complemented),
    usedSpan: amplified?.span ?? null,
  };
  // The product is the amplified core once both primer tails are removed.
  const tailForward = forward.tailLength;
  const tailReverse = reverse.tailLength;
  const core = amplified && amplified.length > 0 && tailForward !== null && tailReverse !== null
    && amplified.length + tailForward + tailReverse === productLength
    ? [{ span: { start: tailForward, end: productLength - tailReverse }, inputIndex: 0 }]
    : [];
  return {
    template, primers: [forward, reverse], amplified,
    productRanges: core.flatMap(range => splitContribution(range.span, productLength)
      .map(part => ({ ...part, inputIndex: range.inputIndex }))),
    circular,
  };
}

// Two annealed oligos are described from recorded lengths alone: the paired core is
// the product minus the recorded terminal overhangs.
function buildDuplex({ source, readMolecule, primers, nameOf, product, productLength }: StepEnvironment & { product: MoleculeView }) {
  const edges = Array.isArray(source.input) ? source.input : [];
  const oligo = (edge: SourceInput | null) => {
    const id = edge && edge.sequence !== undefined ? edge.sequence : null;
    const record = material({ sequenceId: id, nameOf, readMolecule, primers });
    return { sequenceId: id, name: record.name, length: record.length, isPrimer: record.isPrimer };
  };
  const leftOverhang = Math.abs(asCount(product.overhang_crick_3prime) || 0);
  const rightOverhang = Math.abs(asCount(product.overhang_watson_3prime) || 0);
  return {
    top: oligo(edges[0] || null),
    bottom: oligo(edges[1] || null),
    width: productLength,
    pairedLength: Math.max(0, productLength - leftOverhang - rightOverhang),
    leftOverhang,
    rightOverhang,
  };
}

function buildExtension({ source, readMolecule, primers, nameOf, productLength }: StepEnvironment) {
  const edge = (Array.isArray(source.input) ? source.input : [])[0] || null;
  const record = material({ sequenceId: edge && edge.sequence, nameOf, readMolecule, primers });
  const data = record.data || {};
  const crick = asCount(data.overhang_crick_3prime);
  const watson = asCount(data.overhang_watson_3prime);
  return {
    name: record.name,
    sequenceId: record.sequenceId,
    length: record.length,
    circular: record.circular,
    // Only a negative count is a 5prime overhang, and only that gets filled in.
    filledLeft: crick !== null && crick < 0 ? -crick : 0,
    filledRight: watson !== null && watson < 0 ? -watson : 0,
    productLength,
  };
}

function buildRestrictionEnds({ source, productLength, input }: Pick<StepEnvironment, 'source' | 'productLength'> & { input: InputView | undefined }) {
  const inputLength = input && input.length;
  const cutOf = (edge: Source['left_edge']) => (edge && isInteger(edge.boundary?.position) ? edge.boundary?.position : null);
  const overhangOf = (edge: Source['left_edge']) => (edge && isInteger(edge.overhang) ? edge.overhang : null);
  const left = cutOf(source.left_edge);
  const right = cutOf(source.right_edge);
  const rightOverhang = overhangOf(source.right_edge);
  // The retained fragment runs from one recorded cut to the other, and a recorded
  // 5prime overhang (negative sign) keeps its own bases beyond the right cut. Only
  // arithmetic that reproduces the recorded product length is trusted.
  const between = isInteger(left) && isInteger(right) && inputLength
    ? (right >= left ? right - left : inputLength - left + right) : null;
  const retained = between === null ? null
    : [rightOverhang !== null && rightOverhang < 0 ? -rightOverhang : 0, 0]
      .map(tail => between + tail)
      .find(length => length === productLength) ?? null;
  // The recorded cuts still say which part of the input was kept when their
  // arithmetic does not reproduce the product length; only the product side needs
  // that check, so the input map keeps the recorded span either way.
  const usedSpan = between === null || !inputLength || left === null ? null
    : retained !== null
      ? { start: left % inputLength, end: left % inputLength + retained }
      : { start: left % inputLength, end: left % inputLength + between };
  // Both recorded edges are cut ends in the input's own coordinates, exactly like the
  // cut ends a one-pot assembly records, so one shape describes both display paths.
  const edges: ['left' | 'right', Source['left_edge']][] = [['left', source.left_edge], ['right', source.right_edge]];
  const cutEnds = edges.map(([end, edge]) => cutEnd({
      end,
      // A digest edge records its enzyme under its own field name.
      cut: edge && { enzyme: edge.enzyme, boundary: edge.boundary, overhang: edge.overhang },
      length: inputLength,
      circular: Boolean(input && input.circular),
    }))
    .filter(present);
  return {
    cutEnds,
    usedSpan,
    // The retained fragment only maps onto the whole product when the recorded cuts
    // explain its length; otherwise the product side is left unhighlighted.
    productRanges: usedSpan && span(usedSpan, inputLength) === productLength
      ? [{ span: { start: 0, end: productLength }, inputIndex: 0 }] : [],
  };
}

/**
 * Build the schematic of one recorded step: its direct inputs as small maps, the
 * recorded operation between them, and the product map.
 * Returns null when the step has no recorded output yet.
 */
export function cloningSchematicModel({ source, readMolecule, primers = [], nameOf = id => '#' + id }: { source: SourceView | null | undefined } & Pick<Environment, 'readMolecule'> & Partial<Environment>): CloningSchematicModel | null {
  if (!source || !source.type || source.id === undefined || source.id === null) return null;
  const product = readMolecule(source.id) || null;
  const productLength = asCount(product?.sequence?.length);
  if (!product || productLength === null) return null;
  const kind = schematicKind(source.type);
  const common: SchematicCommon = {
    sourceType: source.type,
    enzymes: enzymesOf(source),
    product: {
      sequenceId: source.id,
      name: asText(product.name) || nameOf(source.id),
      length: productLength,
      circular: Boolean(product.circular),
      ranges: [],
    },
    inputs: [],
    seams: [],
    restriction: null,
    missingCutRecords: false,
  };
  if (kind === 'pcr') {
    const pcr = buildPcr({ source, readMolecule, primers, nameOf, productLength, circular: common.product.circular });
    common.inputs = [pcr.template];
    common.product.ranges = pcr.productRanges;
    return { ...common, kind, pcr, duplex: null, extension: null };
  }
  if (kind === 'anneal') {
    return { ...common, kind, pcr: null, duplex: buildDuplex({ source, readMolecule, primers, nameOf, product, productLength }), extension: null };
  }
  if (kind === 'extension') {
    const extension = buildExtension({ source, readMolecule, primers, nameOf, productLength });
    const ranges = [];
    if (extension.length && extension.filledLeft > 0) ranges.push({ span: { start: 0, end: extension.filledLeft }, inputIndex: 0 });
    if (extension.length && extension.filledRight > 0) {
      ranges.push({ span: { start: extension.length - extension.filledRight, end: extension.length }, inputIndex: 0 });
    }
    const extended = { ...extension, ranges, productRanges: extension.length === productLength && productLength > 0
      ? [{ span: { start: 0, end: productLength }, inputIndex: 0 }] : [] };
    common.inputs = [{
      index: 0, sequenceId: extension.sequenceId, name: extension.name, isPrimer: false,
      length: extension.length, circular: extension.circular, reverseComplemented: false,
      usedSpan: null, highlightRanges: ranges,
    }];
    common.product.ranges = extended.productRanges;
    return { ...common, kind, pcr: null, duplex: null, extension: extended };
  }
  const model: CloningSchematicModel = { ...common, kind, pcr: null, duplex: null, extension: null };
  const edges = Array.isArray(source.input) ? source.input : [];
  model.inputs = edges.map((edge, index) => buildInput({ edge, index, kind, readMolecule, primers, nameOf }));
  // The bases a step takes from an input and the recorded cut of its ends are separate
  // facts: the span is the highlight, the cuts are the markers.
  model.inputs.forEach(input => { input.cutEnds = recordedCutEnds(product, input); });
  // A one-pot restriction-ligation records the actual cut of every end while it
  // computes. A step saved before that record existed has none, so the drawing
  // states the gap instead of leaving a reader without cut markers and without a
  // reason for it.
  const recordedCuts = product.ligation && Array.isArray(product.ligation.inputCuts)
    ? product.ligation.inputCuts : null;
  model.missingCutRecords = source.type === 'RestrictionAndLigationSource'
    && !(recordedCuts && recordedCuts.length);
  model.seams = buildSeams({ inputs: model.inputs, product, kind });
  if (source.type === 'RestrictionEnzymeDigestionSource') {
    const restriction = buildRestrictionEnds({ source, productLength, input: model.inputs[0] });
    model.restriction = restriction;
    if (model.inputs[0]) {
      if (restriction.usedSpan) model.inputs[0].usedSpan = restriction.usedSpan;
      model.inputs[0].cutEnds = restriction.cutEnds;
    }
    model.product.ranges = restriction.productRanges;
  } else if (kind !== 'generic' || edges.every(edge => edge.type === 'AssemblyFragment')) {
    // Generic steps use this placement only when they recorded a completed assembly, not just their inputs.
    model.product.ranges = assemblyProductRanges({
      inputs: model.inputs, seams: model.seams, productLength, circular: model.product.circular,
    });
  }
  return model;
}
