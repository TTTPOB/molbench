import type { FileReference, Identifier } from '@molbench/protocol/schema';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { businessError } from '@molbench/protocol/errors';
import { syncChromatogramDataWithAlignment } from '@molbench/utils/sequenceManipulation';
import { comparisonMappings, prepareComparisonSource } from '../materialComparison.ts';
import { createAlignmentTrack, type AlignmentTrack, type AlignmentDifference } from './alignmentLayout.ts';
import { createTranslationAnalysis } from './translations.ts';
import { findAlignmentDifferences, groupConsecutiveDifferences } from './alignmentDifferences.ts';

export interface SequencingRead {
  id: string;
  name: string;
  alignment: FileReference['alignment'];
  molecule: SequencedMolecule;
}
export interface SequencingAlignmentModel {
  readonly referenceId: Identifier;
  readonly tracks: readonly AlignmentTrack[];
  readonly differences: readonly AlignmentDifference[];
}

function savedPair(alignment: FileReference['alignment']): [string, string] {
  if (!Array.isArray(alignment) || alignment.length !== 2 || typeof alignment[0] !== 'string' || typeof alignment[1] !== 'string'
    || !alignment[0].length || alignment[0].length !== alignment[1].length) throw businessError('INVALID_SAVED_SEQUENCING_ALIGNMENT');
  return [alignment[0], alignment[1]];
}

function projectTrack(molecule: SequencedMolecule, aligned: string, name: string, readId?: string, circular = !!molecule.circular): AlignmentTrack {
  const id = readId === undefined ? 'reference' : 'read:' + readId;
  // Trace samples have their own single orientation producer; do not copy them through biological annotation transforms.
  const { chromatogramData, ...dna } = molecule;
  const source = prepareComparisonSource({ key: id, label: name, sequenceData: dna });
  const mappings = comparisonMappings(source, aligned, readId !== undefined, circular);
  const mapping = mappings.length === 1 ? mappings[0] : undefined;
  const track = { ...createAlignmentTrack({ id, name, aligned, source: mapping ? source.projected : {} }), sourceMapping: mapping };
  const sourceStatus = mappings.length === 1 ? 'mapped' : mappings.length ? 'ambiguous' : readId === undefined ? 'stale' : 'unmapped';
  const translations = mapping ? createTranslationAnalysis()(source.projected,
    { minimumSize: Number.MAX_SAFE_INTEGER, additionalStartCodons: false, frames: [] }) : [];
  if (readId === undefined || !chromatogramData?.baseTraces?.length) return { ...track, sourceStatus, translations };
  if (!mapping) return { ...track, sourceStatus, translations, traceUnavailable: mappings.length ? 'ambiguous' : 'unmapped' };
  const trace = syncChromatogramDataWithAlignment(chromatogramData, aligned);
  if (trace.baseCalls.join('').toUpperCase() !== track.sequence.toUpperCase()) return { ...track, sourceStatus, translations, traceUnavailable: 'unmapped' };
  return { ...track, sourceStatus, translations, trace: { baseTraces: trace.baseTraces, qualNums: trace.qualNums } };
}

export function projectSequencingReference({ reference, aligned }: { reference: SequencedMolecule; aligned: string }) {
  return projectTrack(reference, aligned, reference.name ?? '');
}

/** Saved columns and read traces do not depend on the current draft's bases or annotations. */
export function projectSavedReads({ reads, circular }: { reads: readonly SequencingRead[]; circular: boolean }) {
  const pairs = reads.map(read => savedPair(read.alignment));
  const aligned = pairs[0]?.[0];
  if (!aligned || pairs.some(pair => pair[0].toUpperCase() !== aligned.toUpperCase())) throw businessError('INVALID_SAVED_SEQUENCING_ALIGNMENT');
  const row = createAlignmentTrack({ id: 'reference', name: '', aligned, source: {} });
  const tracks = reads.map((read, i) => {
    const track = projectTrack(read.molecule, pairs[i][1], read.name, read.id, circular);
    return { ...track, differences: groupConsecutiveDifferences(findAlignmentDifferences([row.map, track.map])).filter(item => item.type !== 'gap') };
  });
  const differences = groupConsecutiveDifferences(findAlignmentDifferences([row.map, ...tracks.map(track => track.map)]));
  return { row, tracks, differences };
}

export function createSequencingAlignmentModel({ referenceId, reference, reads }: {
  referenceId: Identifier; reference: SequencedMolecule; reads: readonly SequencingRead[];
}): SequencingAlignmentModel {
  const saved = reads.length ? projectSavedReads({ reads, circular: !!reference.circular }) : null;
  const row = projectSequencingReference({ reference, aligned: saved?.row.map.aligned ?? reference.sequence });
  return { referenceId, tracks: [row, ...saved?.tracks ?? []], differences: saved?.differences ?? [] };
}
