import { businessError } from '@molbench/protocol/errors';
import { comparisonTrack, type compareMaterials } from '@molbench/core/materialComparison';
import { createAlignmentTrack } from '@molbench/core/editor/alignmentTrack';
import type { AlignmentDifference } from '@molbench/core/editor/alignmentDifferences';
import { createEffectiveContent } from '@molbench/core/editor/effectiveContent';
import { createRowAnalysis } from '@molbench/core/editor/analysis';

export type ComparisonModelInput = Pick<Awaited<ReturnType<typeof compareMaterials>>, 'alignment' | 'left' | 'right' | 'leftMappings' | 'rightMappings' | 'differenceGroups'>;

export function createComparisonModelExecutor() {
  return (result: ComparisonModelInput) => {
    const tracks = (['left', 'right'] as const).map((side, index) => {
      const track = comparisonTrack(result[side], result.alignment[index], result[`${side}Mappings`]);
      const mappings = result[`${side}Mappings`], sourceMapping = mappings.length === 1 ? mappings[0] : undefined;
      return { ...createAlignmentTrack({ id: side, name: track.alignmentData.name || '', aligned: result.alignment[index], source: sourceMapping ? result[side].projected : {},
        molecularWeight: typeof track.sequenceData.molecularWeight === 'number' ? track.sequenceData.molecularWeight : undefined }), sourceMapping };
    });
    const differences = result.differenceGroups.flatMap<AlignmentDifference>(group => {
      const type = group.kind === 'substitution' ? 'mismatch' : group.kind;
      if (type !== 'mismatch' && type !== 'ambiguous' && type !== 'insertion' && type !== 'deletion') throw businessError('COMPARISON_ALIGNMENT_INVALID');
      return type === 'mismatch' || type === 'ambiguous'
        ? group.columns.map(column => ({ startColumn: column.msaColumn, endColumn: column.msaColumn + 1, type }))
        : [{ startColumn: group.span.start, endColumn: group.span.end, type }];
    });
    const molecule = result.left.projected;
    const reference = result.leftMappings.length === 1 ? { molecule, analysis: createRowAnalysis()(createEffectiveContent()(molecule)) } : undefined;
    return { tracks: tracks.map((track, i) => i === 0 ? track : { ...track, differences }), differences, reference };
  };
}
