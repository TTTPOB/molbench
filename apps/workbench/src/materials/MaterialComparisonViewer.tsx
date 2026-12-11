import { businessError } from '@molbench/protocol/errors';
import type { AlignmentDifference } from '@molbench/core/editor/alignmentLayout';
import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { comparisonTrack, compareMaterials } from '@molbench/core/materialComparison';
import { createAlignmentTrack } from '@molbench/core/editor/alignmentLayout';
import { createEffectiveContent } from '@molbench/core/editor/effectiveContent';
import { createRowAnalysis } from '@molbench/core/editor/analysis';
import AlignmentView from '@molbench/ui/editor/alignment/AlignmentView';

/** Material comparisons own no editor state; all source mapping remains in the scientific producer. */
export default function MaterialComparisonViewer({ result, selectedColumn = null }: { result?: Awaited<ReturnType<typeof compareMaterials>> | null; selectedColumn?: number | null }) {
  const { t } = useTranslation();
  const model = React.useMemo(() => {
    if (!result?.alignment) return null;
    const tracks = (['left', 'right'] satisfies ('left' | 'right')[]).map((side, index) => {
      const track = comparisonTrack(result[side], result.alignment[index], result[`${side}Mappings`]);
      const mappings = result[`${side}Mappings`], sourceMapping = mappings.length === 1 ? mappings[0] : undefined;
      return { ...createAlignmentTrack({ id: side, name: track.alignmentData.name || t('collab:business.MATERIAL_LABEL'), aligned: result.alignment[index], source: sourceMapping ? result[side].projected : {},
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
  }, [result, t]);
  return model ? <AlignmentView reference={model.reference} tracks={model.tracks} differences={model.differences} selectedColumn={selectedColumn}
    label={t('collab:materialComparisonViewer.alignmentLabel')} height={520} /> : null;
}
