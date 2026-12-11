import { dnaNonEmpty, alignmentRow, concreteDna } from '@molbench/utils/sequenceValidation';
import { createAlignmentColumnMap, type OrdinalRange } from './editor/alignmentColumns.ts';
import { applyCanonicalSequenceEdit } from '@molbench/utils/canonicalSequenceEdits';

import { businessError } from '@molbench/protocol/errors';
import { t } from '@molbench/i18n/runtime';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { projectSequenceWindow } from '@molbench/utils/readOnlySequenceProjection';
import { cdsState } from './biologicalChecks.ts';
import { splitSpan, toDisplay, validateBoundary, validateLocation, normalizeLocation } from '@molbench/utils/coordinates';
import { annotationList } from './document/sequenceDataAnnotations.ts';
import { normalizeEditEvent } from './document/editAdapter.ts';
import type { AlignSangerRequest, AlignSangerResponse, Annotation, Molecule, Span } from '@molbench/protocol/schema';

type ComparisonInput = { sequenceData: Molecule; span?: Span | null; strand?: number; label?: string; key?: string };
type PreparedSource = ReturnType<typeof prepareComparisonSource>;
type Mapping = ReturnType<typeof comparisonMappings>[number];
type Side = 'left' | 'right';
type CdsState = ReturnType<typeof cdsState>;
type Align = (request: Required<AlignSangerRequest>) => Promise<AlignSangerResponse>;

const mod = (i: number, n: number) => ((i % n) + n) % n;
const ungap = (s: string) => s.replaceAll('-', '').toUpperCase();
const rangesOf = (indices: number[], source: PreparedSource) => {
  const ranges: Span[] = [];
  for (const index of [...new Set(indices)].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last?.end === index) last.end++;
    else ranges.push({ start: index, end: index + 1 });
  }
  // Navigation expects positive-axis origin order, not numeric sorting. Only
  // the two edge-touching pieces form a genuine contiguous circular interval.
  if (source?.sequenceData.circular && ranges.length === 2 && ranges[0].start === 0
    && ranges[1].end === source.sequenceData.sequence.length) ranges.reverse();
  return normalizeLocation({ operator: 'join', parts: ranges.map(span => ({ span, strand: 0 })) },
    { length: source.sequenceData.sequence.length, circular: !!source.sequenceData.circular });
};

function assertComparisonSequence(data: Molecule): asserts data is Molecule & { sequence: string } {
  if (typeof data?.sequence !== 'string' || !dnaNonEmpty.test(data.sequence)) throw businessError('COMPARISON_DNA_REQUIRED');
  if (data.isProtein) throw businessError('COMPARISON_PROTEIN_UNSUPPORTED');
}

/** Source DNA remains an immutable navigation baseline; spans are half-open. */
export function prepareComparisonSource<Input extends ComparisonInput>(source: Input) {
  const data = structuredClone(source.sequenceData);
  assertComparisonSequence(data);
  const strand = source.strand ?? 1;
  if (![1, -1].includes(strand)) throw businessError('COMPARISON_INVALID_STRAND');
  const span = source.span || { start: 0, end: data.sequence.length };
  const segments = splitSpan(span, { length: data.sequence.length, circular: !!data.circular });
  let positions = segments.flatMap(part => Array.from({ length: part.end - part.start }, (_, i) => part.start + i));
  const full = !source.span;
  // Preserve the exact source snapshot for navigation guards. Case normalization
  // and display labels belong only to the independent analysis/view projection.
  let projected = full ? structuredClone(data) : projectSequenceWindow(data, span);
  if (strand === -1) {
    positions.reverse();
    projected = full ? applyCanonicalSequenceEdit(projected, normalizeEditEvent({ kind: 'reverseComplement' }, { length: projected.sequence.length, circular: !!projected.circular })).sequenceData
      : projectSequenceWindow(data, span, { strand: -1 });
  }
  projected.sequence = projected.sequence.toUpperCase();
  projected.name = source.label || data.name || source.key || t('collab:business.MATERIAL_LABEL');
  return { ...structuredClone(source), sequenceData: data, strand, span, positions, projected,
    circular: full && !!data.circular, scope: full ? t('collab:business.COMPLETE_DNA_LABEL') : t('collab:business.SELECTED_DNA_LABEL'), coordinateSystem: '0-based half-open original DNA ranges' };
}

/** Exact identity/rotation mapping only; no alignment engine and no guessed origins. */
export function comparisonMappings(source: Pick<PreparedSource, 'projected' | 'circular'>, aligned: string, allowReverse = true, allowRotation = source.circular) {
  const target = ungap(aligned), raw = source.projected.sequence.toUpperCase();
  if (target.length !== raw.length) return [];
  return (allowReverse ? [1, -1] : [1]).flatMap(strand => {
    const oriented = strand === 1 ? raw : getReverseComplementSequenceString(raw);
    if (!allowRotation) return oriented === target ? [{ strand, rotation: 0 }] : [];
    const result = [], doubled = oriented + oriented;
    for (let rotation = doubled.indexOf(target); rotation >= 0 && rotation < raw.length;
      rotation = doubled.indexOf(target, rotation + 1)) result.push({ strand, rotation });
    return result;
  });
}
/** Exact source ordinal for an aligned ordinal; no origin is inferred here. */
export function comparisonSourceOrdinal(mapping: Mapping, ordinal: number, length: number) {
  const oriented = mod(mapping.rotation + ordinal, length);
  return mapping.strand === 1 ? oriented : length - 1 - oriented;
}

/** Keep both pieces when a real source range crosses the resolved display origin. */
export function comparisonAlignedRanges(mapping: Mapping, { startOrdinal, endOrdinal }: OrdinalRange, length: number): OrdinalRange[] {
  const start = mod((mapping.strand === 1 ? startOrdinal : length - endOrdinal) - mapping.rotation, length);
  const end = start + endOrdinal - startOrdinal;
  return end <= length ? [{ startOrdinal: start, endOrdinal: end }]
    : [{ startOrdinal: start, endOrdinal: length }, { startOrdinal: 0, endOrdinal: end - length }];
}

export function comparisonAlignedBoundary(mapping: Mapping, boundary: number, length: number) {
  const oriented = mapping.strand === 1 ? boundary : length - boundary;
  return mapping.rotation ? mod(oriented - mapping.rotation, length) : oriented;
}

function sourcePosition(source: PreparedSource, mapping: Mapping, ordinal: number) {
  return source.positions[comparisonSourceOrdinal(mapping, ordinal, source.positions.length)];
}
function columnLocation(source: PreparedSource, mappings: Mapping[], ordinal: number | null, consumed: number) {
  if (mappings.length !== 1) return null;
  const mapping = mappings[0];
  if (ordinal !== null) return { position: sourcePosition(source, mapping, ordinal) };
  const n = source.positions.length;
  return { boundary: { left: consumed ? sourcePosition(source, mapping, consumed - 1) : source.circular ? sourcePosition(source, mapping, n - 1) : null,
    right: consumed < n ? sourcePosition(source, mapping, consumed) : source.circular ? sourcePosition(source, mapping, 0) : null } };
}

export function summarizeMaterialAlignment(left: PreparedSource, right: PreparedSource, alignment: AlignSangerResponse) {
  if (!Array.isArray(alignment) || alignment.length !== 2 || !alignment[0]?.length
    || alignment.some(row => typeof row !== 'string' || !alignmentRow.test(row) || row.length !== alignment[0].length)) throw businessError('COMPARISON_ALIGNMENT_INVALID');
  // The reference is never reverse-complemented by the native endpoint. A circular
  // reference can permute the second row, even when that input was a linear fragment.
  const leftMappings = comparisonMappings(left, alignment[0], false);
  const rightMappings = comparisonMappings(right, alignment[1], true, left.circular || right.circular);
  const columns = [];
  const leftColumns = createAlignmentColumnMap(alignment[0]), rightColumns = createAlignmentColumnMap(alignment[1]);
  for (let i = 0; i < alignment[0].length; i++) {
    const leftColumn = leftColumns.columns[i], rightColumn = rightColumns.columns[i];
    const leftBase = leftColumn.base.toUpperCase(), rightBase = rightColumn.base.toUpperCase();
    const leftOrdinal = leftColumn.ordinal, rightOrdinal = rightColumn.ordinal;
    const kind = leftBase === '-' ? rightBase === '-' ? 'empty' : 'insertion'
      : rightBase === '-' ? 'deletion' : leftBase.length !== 1 || rightBase.length !== 1 || !concreteDna.test(leftBase) || !concreteDna.test(rightBase) ? 'ambiguous'
        : leftBase === rightBase ? 'match' : 'substitution';
    columns.push({ msaColumn: i, leftBase, rightBase, leftOrdinal, rightOrdinal, kind,
      left: columnLocation(left, leftMappings, leftOrdinal, leftColumn.consumed), right: columnLocation(right, rightMappings, rightOrdinal, rightColumn.consumed) });
  }
  const differences = columns.filter(column => !['match', 'empty'].includes(column.kind));
  const groups: Array<{ span: Span; kind: (typeof columns)[number]['kind']; columns: typeof columns }> = [];
  for (const column of differences) {
    const last = groups.at(-1);
    if (last && last.span.end === column.msaColumn && last.kind === column.kind) { last.span.end++; last.columns.push(column); }
    else groups.push({ span: { start: column.msaColumn, end: column.msaColumn + 1 }, kind: column.kind, columns: [column] });
  }
  const differenceGroups = groups.map(group => ({ ...group,
    leftBases: group.columns.map(c => c.leftBase).join(''),
    rightBases: group.columns.map(c => c.rightBase).join(''),
    leftLocation: leftMappings.length === 1 ? rangesOf(group.columns.flatMap(c => c.left?.position == null ? [] : [c.left.position]), left) : null,
    rightLocation: rightMappings.length === 1 ? rangesOf(group.columns.flatMap(c => c.right?.position == null ? [] : [c.right.position]), right) : null,
  }));
  const mappingStatus = (mappings: Mapping[]) => mappings.length === 1 ? 'unique' : mappings.length ? 'ambiguous' : 'unknown';
  return { alignment, columns, differences, differenceGroups, leftMappings, rightMappings,
    mappingStatus: { left: mappingStatus(leftMappings), right: mappingStatus(rightMappings) },
    equivalent: !differences.length && leftMappings.length > 0 && rightMappings.length > 0,
    coordinateSystem: 'Original DNA positions 0-based; ranges half-open; MSA columns 0-based',
    limitations: [t('collab:business.DNA_COMPARISON_SCOPE'),
      t('collab:business.DNA_COMPARISON_ALGORITHM'),
      t('collab:business.DNA_COMPARISON_DIFFERENCES'),
      t('collab:business.DNA_COMPARISON_COORDINATES')] };
}

function alignmentRequest(left: Pick<PreparedSource, 'projected' | 'circular'>, right: Pick<PreparedSource, 'projected'>): Required<AlignSangerRequest> {
  // Only the algorithm wire format uses traces; no Sequencing file entity is made.
  const data = { name: 'comparison_reference', sequence: left.projected.sequence, circular: left.circular, features: [], extraLines: [] };
  return { sequence: data, traces: [right.projected.sequence] };
}
export async function compareMaterials<Left extends ComparisonInput, Right extends ComparisonInput>({ left, right, align }: { left: Left; right: Right; align: Align }) {
  const preparedLeft = prepareComparisonSource(left), preparedRight = prepareComparisonSource(right);
  const alignment = await align(alignmentRequest(preparedLeft, preparedRight));
  return { kind: 'material-comparison', left: preparedLeft, right: preparedRight,
    ...summarizeMaterialAlignment(preparedLeft, preparedRight, alignment) };
}

export function comparisonTrack(source: PreparedSource, aligned: string, mappings: Mapping[]) {
  // Annotations must never be shown at guessed coordinates.
  if (mappings.length !== 1) return { sequenceData: { name: source.projected.name, sequence: ungap(aligned), extraLines: [] }, alignmentData: { name: source.projected.name, sequence: aligned } };
  const mapping = mappings[0];
  let data = structuredClone(source.projected);
  if (mapping.strand === -1) data = applyCanonicalSequenceEdit(data, normalizeEditEvent({ kind: 'reverseComplement' }, { length: data.sequence.length, circular: !!data.circular })).sequenceData;
  if (mapping.rotation) data = applyCanonicalSequenceEdit(data, normalizeEditEvent({ kind: 'rotate', boundary: { position: mapping.rotation } }, { length: data.sequence.length, circular: !!data.circular })).sequenceData;
  // The explicit CDS report owns code-aware biology; this material track retains drawing annotations.
  data.translations = [];
  return { sequenceData: data, alignmentData: { name: data.name, sequence: aligned } };
}

export function comparisonLocation<Result extends Awaited<ReturnType<typeof compareMaterials>>>(result: Result, side: Side, group: ReturnType<typeof summarizeMaterialAlignment>['differenceGroups'][number]) {
  const source = result[side], mappings = result[`${side}Mappings`];
  if (mappings.length !== 1) return null;
  const location = group[`${side}Location`];
  if (location?.parts.length) return { source, location };
  const gap = group.columns.find(c => c[side]?.boundary);
  const boundary = gap?.[side]?.boundary;
  // A gap is a caret between bases, not a fabricated base range.
  if (!boundary) return null;
  const forward = source.strand * mappings[0].strand === 1;
  let caret;
  if (boundary.left !== null && boundary.right !== null) {
    if (Math.abs(boundary.left - boundary.right) === 1) caret = Math.max(boundary.left, boundary.right);
    else if (source.sequenceData.circular && Math.abs(boundary.left - boundary.right) === source.sequenceData.sequence.length - 1) caret = 0;
    else return null; // A compound CDS exon boundary is not one original-DNA caret.
  } else if (boundary.right !== null) caret = boundary.right + (forward ? 0 : 1);
  else if (boundary.left !== null) caret = boundary.left + (forward ? 1 : 0);
  else return null;
  return { source, boundary: validateBoundary({ position: caret }, { length: source.sequenceData.sequence.length, circular: !!source.sequenceData.circular }) };
}

export function comparisonCdsOptions(source: ComparisonInput & { sequenceData: Molecule & { sequence: string } }) {
  return annotationList(source.sequenceData.features).flatMap((feature, index) => feature.type === 'CDS'
    ? [{ key: String(index), feature, label: `${feature.name || 'CDS'} (${validateLocation(feature.location, { length: source.sequenceData.sequence.length, circular: !!source.sequenceData.circular }).parts.map(part => { const display = toDisplay(part.span ?? part.boundary, { length: source.sequenceData.sequence.length, circular: !!source.sequenceData.circular }); return part.span ? display.start + '–' + display.end : display.position; }).join(', ')})` }] : []);
}
function codingSource<Input extends PreparedSource>(source: Input, feature: Annotation) {
  const state = cdsState(source.sequenceData, feature);
  if (state.translation === null) return { ...source, strand: state.strand, state };
  const context = { length: source.sequenceData.sequence.length, circular: !!source.sequenceData.circular };
  let positions = validateLocation(feature.location, context).parts.flatMap(part => {
    if (!part.span) return [];
    const indices = splitSpan(part.span, context).flatMap(span => Array.from({ length: span.end - span.start }, (_, i) => span.start + i));
    return part.strand === -1 ? indices.reverse() : indices;
  });
  positions = positions.slice(state.codonStart - 1);
  const sequence = state.bases.slice(state.codonStart - 1);
  return { ...source, strand: state.strand, state, positions, circular: false, projected: { name: source.label || source.sequenceData.name, sequence, circular: false, features: [], extraLines: [] } };
}

/** Phase is assessed only for a complete, uniquely mapped, coding-direction MSA. */
export function assessLocalPhase(alignment: AlignSangerResponse, before: CdsState, after: CdsState, mappingStatus = 'unique') {
  if (mappingStatus !== 'unique' || !before.translation || !after.translation
    || before.codonStart !== after.codonStart
    || before.translationTable !== after.translationTable
    || ungap(alignment[0]) !== before.bases.slice(before.codonStart - 1)
    || ungap(alignment[1]) !== after.bases.slice(after.codonStart - 1)) return { status: 'not-assessed', intervals: [], explanation: t('collab:business.DNA_COMPARISON_PHASE_UNKNOWN') };
  let a = 0, b = 0, open = null;
  const intervals = [];
  for (let i = 0; i < alignment[0].length;) {
    const startColumn = i;
    const gapSide = alignment[0][i] === '-' ? 0 : alignment[1][i] === '-' ? 1 : null;
    // A contiguous triplet indel is one event, not a biological frameshift at
    // its first and second alignment columns.
    do {
      if (alignment[0][i] !== '-') a++;
      if (alignment[1][i] !== '-') b++;
      i++;
    } while (gapSide !== null && i < alignment[0].length && alignment[gapSide][i] === '-' && alignment[1 - gapSide][i] !== '-');
    const phase = mod(b - a, 3);
    if (phase && !open) open = { startColumn, beforeOffset: a, afterOffset: b };
    if (!phase && open) { intervals.push({ ...open, endColumn: i, restored: true, beforeRestoreOffset: a, afterRestoreOffset: b }); open = null; }
  }
  if (open) intervals.push({ ...open, endColumn: alignment[0].length, restored: false });
  return { status: intervals.length ? 'local-shift' : 'no-shift-in-selected-alignment', intervals, terminalPhase: mod(b - a, 3),
    explanation: t('collab:business.DNA_COMPARISON_PHASE_SCOPE') };
}

/** Nearby AA from each original CDS reading frame, not a new protein alignment. */
export function comparisonAaWindow(result: Awaited<ReturnType<typeof compareMaterialCds>>, side: Side, group: ReturnType<typeof summarizeMaterialAlignment>['differenceGroups'][number], padding = 2) {
  const state = side === 'left' ? result.before : result.after;
  if (!state?.translation || !('columns' in result) || !result.columns) return null;
  const ordinalKey = side === 'left' ? 'leftOrdinal' : 'rightOrdinal';
  let offsets = group.columns.flatMap(c => c[ordinalKey] === null ? [] : [c[ordinalKey]]);
  if (!offsets.length) {
    const before = result.columns.slice(0, group.span.start).reverse().find(c => c[ordinalKey] !== null);
    const after = result.columns.slice(group.span.end).find(c => c[ordinalKey] !== null);
    offsets = [before?.[ordinalKey], after?.[ordinalKey]].filter((value): value is number => Number.isInteger(value));
  }
  if (!offsets.length) return null;
  const start = Math.max(0, Math.floor(Math.min(...offsets) / 3) - padding);
  const end = Math.min(state.translation.length, Math.floor(Math.max(...offsets) / 3) + padding + 1);
  return { startAa: start + 1, endAa: end, aminoAcids: state.translation.slice(start, end),
    codingDnaRange: { start: start * 3, end: Math.min(end * 3, state.bases.length - state.codonStart + 1) } };
}

export async function compareMaterialCds<Left extends ComparisonInput, Right extends ComparisonInput>({ left, right, leftFeature, rightFeature, align }: { left: Left; right: Right; leftFeature: Annotation; rightFeature: Annotation; align: Align }) {
  const a = codingSource(prepareComparisonSource(left), leftFeature), b = codingSource(prepareComparisonSource(right), rightFeature);
  if (!a.state.translation || !b.state.translation) return { kind: 'cds-comparison', before: a.state, after: b.state,
    localPhase: { status: 'not-assessed', intervals: [], explanation: t('collab:business.DNA_COMPARISON_CDS_UNSUPPORTED') } };
  if (!a.projected.sequence.length || !b.projected.sequence.length) throw businessError('DNA_COMPARISON_CDS_EMPTY');
  const alignment = await align(alignmentRequest(a, b));
  const summary = summarizeMaterialAlignment(a, b, alignment);
  const codingDirection = summary.leftMappings.length === 1 && summary.rightMappings.length === 1
    && summary.leftMappings[0].strand === 1 && summary.rightMappings[0].strand === 1;
  return { kind: 'cds-comparison', left: a, right: b, before: a.state, after: b.state, ...summary,
    localPhase: assessLocalPhase(alignment, a.state, b.state, codingDirection ? 'unique' : 'unknown'),
    aaChanged: a.state.translation !== b.state.translation,
    lengthDelta: b.projected.sequence.length - a.projected.sequence.length };
}
