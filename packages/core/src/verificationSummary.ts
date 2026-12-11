import { concreteDna } from '@molbench/utils/sequenceValidation';
import { validateSpan, splitSpan, validateBoundary } from '@molbench/protocol/coordinates';

import { businessError } from '@molbench/protocol/errors';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import type { FileReference, Molecule, Span } from '@molbench/protocol/schema';

type MsaColumn = {
  msaColumn: number; referenceBase: string; readBase: string;
  referenceOrdinal: number | null; readOrdinal: number | null;
  referenceIndex?: number | null; readIndex?: number | null;
  referenceNeighbors?: { left: number | null; right: number | null } | null;
  referenceBoundary?: ReturnType<typeof validateBoundary> | null;
  kind?: string;
};

const ungap = (value: string) => value.replaceAll('-', '').toUpperCase();
const mod = (i: number, n: number) => ((i % n) + n) % n;

// These are exact identity/rotation mappings of an existing MSA, not new alignments.
function rotations(original: string, aligned: string, circular: Molecule['circular']) {
  if (!original.length || original.length !== aligned.length) return [];
  if (!circular) return original === aligned ? [0] : [];
  const doubled = original + original;
  const result = [];
  for (let offset = doubled.indexOf(aligned); offset >= 0 && offset < original.length;
    offset = doubled.indexOf(aligned, offset + 1)) result.push(offset);
  return result;
}
function ranges(indices: number[]) {
  const sorted = [...new Set(indices)].sort((a, b) => a - b), result: Span[] = [];
  for (const index of sorted) {
    const last = result.at(-1);
    if (last && last.end === index) last.end++;
    else result.push({ start: index, end: index + 1 });
  }
  return result;
}
function position(mapping: { rotation: number; strand: number }, ordinal: number, length: number) {
  const oriented = mod(mapping.rotation + ordinal, length);
  return mapping.strand === -1 ? length - 1 - oriented : oriented;
}

/** All positions are 0-based; ranges half-open; MSA columns retain their original index. */
export function verificationSummary({ reference, parsedRead, alignment, span, includeTrace = false, readSpan }: {
  reference: Molecule & { sequence: string }; parsedRead: Molecule & { sequence: string };
  alignment: FileReference['alignment']; span?: Span | null; includeTrace?: boolean; readSpan?: Span | null;
}) {
  const calls = parsedRead.sequence, raw = calls.toUpperCase(), ref = reference.sequence.toUpperCase();
  const valid = Array.isArray(alignment) && alignment.length === 2 && alignment.every(row => typeof row === 'string')
    && alignment[0].length === alignment[1].length;
  if (!valid) throw businessError('INVALID_SAVED_SEQUENCING_ALIGNMENT');
  const [msaRef, msaRead] = alignment.map(row => row.toUpperCase());
  const referenceMappings = rotations(ref, ungap(msaRef), reference.circular).map(rotation => ({ rotation, strand: 1 }));
  // Circular alignment can permute a linear read across the reference origin.
  const readMappings = [1, -1].flatMap(strand => rotations(strand === 1 ? raw : getReverseComplementSequenceString(raw),
    ungap(msaRead), !!reference.circular).map(rotation => ({ rotation, strand })));
  const strands = [...new Set(readMappings.map(mapping => mapping.strand))];
  const chrom = parsedRead.chromatogramData;
  const quality = chrom?.qualNums ? [...chrom.qualNums] : null;
  const baseTraces = chrom?.baseTraces;
  const hasTrace = !!baseTraces?.some(trace => (['aTrace', 'cTrace', 'gTrace', 'tTrace'] as const).some(key => trace[key]?.length));
  const columns: MsaColumn[] = [];
  let refOrdinal = -1, readOrdinal = -1;
  for (let i = 0; i < msaRef.length; i++) {
    if (msaRef[i] !== '-') refOrdinal++;
    if (msaRead[i] !== '-') readOrdinal++;
    columns.push({ msaColumn: i, referenceBase: msaRef[i], readBase: msaRead[i],
      referenceOrdinal: msaRef[i] === '-' ? null : refOrdinal,
      readOrdinal: msaRead[i] === '-' ? null : readOrdinal });
  }
  const readOrdinals = columns.flatMap(column => column.readOrdinal === null ? [] : [column.readOrdinal]);
  const previousReads: Array<number | null> = [], nextReads: Array<number | null | undefined> = [],
    previousRefs: Array<number | null> = [], nextRefs: Array<number | null> = [];
  let readNeighbor: number | null = null, refNeighbor: number | null = null;
  for (const column of columns) {
    previousReads.push(readNeighbor); previousRefs.push(refNeighbor);
    if (column.readOrdinal !== null) readNeighbor = column.readOrdinal;
    if (column.referenceOrdinal !== null) refNeighbor = column.referenceOrdinal;
  }
  readNeighbor = null; refNeighbor = null;
  for (let i = columns.length - 1; i >= 0; i--) {
    nextReads[i] = readNeighbor; nextRefs[i] = refNeighbor;
    if (columns[i].readOrdinal !== null) readNeighbor = columns[i].readOrdinal;
    if (columns[i].referenceOrdinal !== null) refNeighbor = columns[i].referenceOrdinal;
  }
  for (const column of columns) {
    column.referenceIndex = column.referenceOrdinal !== null && referenceMappings.length === 1
      ? position(referenceMappings[0], column.referenceOrdinal, ref.length) : null;
    column.readIndex = column.readOrdinal !== null && readMappings.length === 1
      ? position(readMappings[0], column.readOrdinal, raw.length) : null;
    if (column.referenceOrdinal === null) {
      // A gap in the reference is a boundary, never a reference base coordinate.
      const left = previousRefs[column.msaColumn];
      const right = nextRefs[column.msaColumn];
      column.referenceNeighbors = referenceMappings.length === 1 ? {
        left: left != null ? position(referenceMappings[0], left, ref.length) : reference.circular ? mod(referenceMappings[0].rotation - 1, ref.length) : null,
        right: right != null ? position(referenceMappings[0], right, ref.length) : reference.circular ? position(referenceMappings[0], 0, ref.length) : null,
      } : null;
      const neighbors = column.referenceNeighbors;
      column.referenceBoundary = neighbors ? validateBoundary({ position: neighbors.right ?? (neighbors.left === null ? 0 : neighbors.left + 1) }, { length: ref.length, circular: !!reference.circular }) : null;
      column.kind = column.readOrdinal === null ? 'empty' : 'insertion';
    } else if (column.readOrdinal !== null) {
      // Ambiguous basecalls are observed coverage, not confirmed matches or substitutions.
      column.kind = column.referenceBase.length !== 1 || column.readBase.length !== 1
        || !concreteDna.test(column.referenceBase) || !concreteDna.test(column.readBase)
        ? 'ambiguous' : column.referenceBase === column.readBase ? 'match' : 'substitution';
    } else {
      let previous: number | null | undefined = previousReads[column.msaColumn];
      let next = nextReads[column.msaColumn];
      if (reference.circular) { previous ??= readOrdinals.at(-1); next ??= readOrdinals[0]; }
      const interpretations = readMappings.map(mapping => {
        if (previous == null || next == null) return 'uncovered';
        const a = mod(mapping.rotation + previous, raw.length);
        const b = mod(mapping.rotation + next, raw.length);
        // The end→start break of the original linear read is missing coverage, not a deletion.
        return b === a + 1 ? 'deletion' : 'uncovered';
      });
      column.kind = interpretations.length && interpretations.every(kind => kind === interpretations[0])
        ? interpretations[0] : 'gap_unknown';
    }
  }
  const selected = !span ? columns : columns.filter(column => {
    const ordinals = column.referenceOrdinal !== null ? [column.referenceOrdinal]
      : [nextRefs[column.msaColumn] ?? (reference.circular ? 0 : null)];
    // For an ambiguous reference, include any possible coordinate rather than choosing the first rotation.
    return referenceMappings.length ? referenceMappings.some(mapping => ordinals.some(ordinal => ordinal != null
      && inRange(position(mapping, ordinal, ref.length), span, ref.length, !!reference.circular))) : true;
  });
  const covered = columns.filter((column): column is MsaColumn & { referenceOrdinal: number } => column.referenceOrdinal !== null
    && ['match', 'substitution', 'deletion', 'ambiguous'].some(kind => kind === column.kind));
  const uncovered = columns.filter((column): column is MsaColumn & { referenceOrdinal: number } => column.kind === 'uncovered' && column.referenceOrdinal !== null);
  // Covered/uncovered kinds carry reference bases; unique mappings give them non-null indices.
  const facts = {
    coordinateSystem: { positions: '0-based', ranges: '0-based half-open', msaColumns: '0-based original MSA columns',
      mapping: 'original oriented index = (rotation + ordinal) % length; reverse original index = length - 1 - oriented index' },
    basecalls: calls, quality, traceAvailable: hasTrace,
    direction: strands.length === 1 ? strands[0] : null,
    mappingStatus: { reference: referenceMappings.length === 1 ? 'unique' : referenceMappings.length ? 'ambiguous' : 'unknown',
      read: readMappings.length === 1 ? 'unique' : readMappings.length ? 'ambiguous' : 'unknown' },
    referenceMappings, readMappings, referenceLength: ref.length, readLength: raw.length,
    msa: { reference: alignment[0], read: alignment[1], columns: selected },
    differences: selected.filter(column => ['substitution', 'insertion', 'deletion', 'ambiguous', 'gap_unknown'].some(kind => kind === column.kind)),
    coverage: referenceMappings.length === 1 ? { operator: 'join', parts: ranges(covered.map(column => position(referenceMappings[0], column.referenceOrdinal, ref.length))).map(span => ({ span, strand: 0 })) } : null,
    uncovered: referenceMappings.length === 1 ? { operator: 'join', parts: ranges(uncovered.map(column => position(referenceMappings[0], column.referenceOrdinal, ref.length))).map(span => ({ span, strand: 0 })) } : null,
    coverageMsaRanges: ranges(covered.map(column => column.msaColumn)),
    uncoveredMsaRanges: ranges(uncovered.map(column => column.msaColumn)),
    requestedSpan: span || null,
    limitations: ['Saved align_sanger MSA is an algorithm result, not an experimental pass/fail.',
      'Only exact raw-read identity/rotation establishes direction and original read indices; scoring ties or alternative alignments are not recorded by align_sanger.'],
  };
  if (includeTrace) {
    if (readSpan) validateRange(readSpan, raw.length, false);
    const indices = readSpan ? Array.from({ length: readSpan.end - readSpan.start }, (_, i) => i + readSpan.start)
      : readMappings.length === 1 ? [...new Set(selected.filter((column): column is MsaColumn & { readIndex: number } => column.readIndex != null).map(column => column.readIndex))].sort((a, b) => a - b) : [];
    // hasTrace establishes the chromatogram and baseTraces used in the true branch below.
    const trace = { available: hasTrace, coordinateSystem: 'original read 0-based indices',
      reason: !hasTrace ? 'No chromatogram peaks in the parsed file' : !readSpan && readMappings.length !== 1 ? 'Ambiguous read mapping; supply readSpan for original peaks' : null,
      bases: hasTrace && chrom && baseTraces ? indices.map(readIndex => ({ readIndex, base: calls[readIndex], quality: quality?.[readIndex] ?? null,
        peakPosition: chrom.basePos?.[readIndex] ?? null, traces: baseTraces[readIndex] ?? null })) : [] };
    return { ...facts, trace };
  }
  return facts;
}
export function validateRange(span: Span, length: number, circular: boolean) {
  validateSpan(span, { length, circular: !!circular });
  if (span.start === span.end) throw businessError('COORDINATE_EMPTY_RANGE');
}
function inRange(index: number, span: Span, length: number, circular: boolean) {
  return splitSpan(span, { length, circular }).some(part => index >= part.start && index < part.end);
}
