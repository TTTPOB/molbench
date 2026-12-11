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

/** Project saved, complete MSA rows and real parsed molecules. Never infer a unique source or synthesize DNA. */
export function createSequencingAlignmentModel({ referenceId, reference, reads }: {
  referenceId: Identifier; reference: SequencedMolecule; reads: readonly SequencingRead[];
}): SequencingAlignmentModel {
  const pairs = reads.map(read => savedPair(read.alignment));
  const referenceAligned = pairs[0]?.[0] ?? reference.sequence;
  if (pairs.some(pair => pair[0].toUpperCase() !== referenceAligned.toUpperCase())) throw businessError('INVALID_SAVED_SEQUENCING_ALIGNMENT');
  const translate = createTranslationAnalysis();
  const makeTrack = (molecule: SequencedMolecule, aligned: string, id: string, name: string, isReference: boolean): AlignmentTrack => {
    // Trace samples have their own single orientation producer; do not copy them through biological annotation transforms.
    const { chromatogramData, ...dna } = molecule;
    const source = prepareComparisonSource({ key: id, label: name, sequenceData: dna });
    const mappings = comparisonMappings(source, aligned, !isReference, !!reference.circular);
    const mapping = mappings.length === 1 ? mappings[0] : undefined;
    const track = { ...createAlignmentTrack({ id, name, aligned, source: mapping ? source.projected : {} }), sourceMapping: mapping };
    const sourceStatus = mappings.length === 1 ? 'mapped' : mappings.length ? 'ambiguous' : isReference ? 'stale' : 'unmapped';
    const translations = mapping ? translate(source.projected,
      { minimumSize: Number.MAX_SAFE_INTEGER, additionalStartCodons: false, frames: [] }) : [];
    // FASTQ quality scores do not imply per-base chromatogram samples.
    if (isReference || !chromatogramData?.baseTraces?.length) return { ...track, sourceStatus, translations };
    if (mappings.length !== 1) return { ...track, sourceStatus, translations, traceUnavailable: mappings.length ? 'ambiguous' : 'unmapped' };
    const trace = syncChromatogramDataWithAlignment(chromatogramData, aligned);
    if (trace.baseCalls.join('').toUpperCase() !== track.sequence.toUpperCase()) return { ...track, sourceStatus, translations, traceUnavailable: 'unmapped' };
    return { ...track, sourceStatus, translations, trace: { baseTraces: trace.baseTraces, qualNums: trace.qualNums } };
  };
  const tracks = [makeTrack(reference, referenceAligned, 'reference', reference.name ?? '', true),
    ...reads.map((read, i) => makeTrack(read.molecule, pairs[i][1], 'read:' + read.id, read.name, false))];
  const withReadDifferences = tracks.map((track, index) => index === 0 ? track : { ...track,
    differences: groupConsecutiveDifferences(findAlignmentDifferences([tracks[0].map, track.map])).filter(item => item.type !== 'gap') });
  return { referenceId, tracks: withReadDifferences, differences: groupConsecutiveDifferences(findAlignmentDifferences(tracks.map(track => track.map))) };
}
