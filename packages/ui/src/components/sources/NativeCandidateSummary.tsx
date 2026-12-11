import { useTranslation } from '@molbench/i18n';
import React from 'react';
import useSettledSize from '../../hooks/useSettledSize';
import LayoutSkeleton from '../LayoutSkeleton';

import { Alert, Paper, Tooltip, Typography } from '@mui/material';
import ReadonlyLinearMap from '../../editor/maps/ReadonlyLinearMap';
import { defaultRowDisplay } from '@molbench/core/editor/types';
import CircularMapCanvas from '../../editor/maps/CircularMapCanvas.tsx';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import OverhangsDisplay from '../OverhangsDisplay';
import type { Candidate } from '@molbench/core/document/controller';
type MaterialRecord = NonNullable<Candidate['sequence']>;
type SummaryCandidate = Partial<Pick<Candidate, 'candidateId' | 'targetSourceId' | 'outputMode'>> & { sequence: MaterialRecord };

const candidateDisplay={...defaultRowDisplay,parts:true,cutsites:false};

// Both readonly maps consume the parsed canonical candidate.
export default function NativeCandidateSummary({ candidate, title }: { candidate: SummaryCandidate; title?: string }) {
  const { t } = useTranslation('ui');
  const sequenceData = React.useMemo(() => {
    const data = recordMolecule(candidate.sequence);
    if (typeof data.sequence !== 'string') throw new Error('A candidate summary requires canonical sequence bases');
    return { ...data, sequence: data.sequence };
  }, [candidate.sequence]);
  const mapRef = React.useRef<HTMLDivElement>(null);
  const size = useSettledSize(mapRef, 'width');
  const width = size.width || 300;
  return <Paper variant="outlined" sx={{ p: 1, minWidth: 0 }} data-testid="native-candidate-summary">
    <Typography variant="subtitle2">{title ?? t('ui:sequence_diagram_of_the_selected_candidate_preview_only')}</Typography>
    {candidate.targetSourceId !== undefined && <Alert severity="info">{t('ui:on_confirmation')}{candidate.outputMode === 'replace' ? t('ui:replace') : t('ui:add')}{t('ui:the_product_of_this_operation_preserve_the_original_step_and_downstream_connections')}</Alert>}
    <div ref={mapRef} style={{ minWidth: 0, position: 'relative' }}>
      {sequenceData.circular
        ? <CircularMapCanvas key={candidate.candidateId} molecule={sequenceData} sequenceId={candidate.sequence.id ?? candidate.candidateId}
          width={width} height={Math.min(width, 320)} showControls={false} analyze={false}
          display={{ annotationVisibility: { cutsites: false, cutsitesInSequence: false } }} />
        : <ReadonlyLinearMap key={candidate.candidateId} molecule={sequenceData} width={width} display={candidateDisplay} />}
      <LayoutSkeleton shape={sequenceData.circular ? 'ring' : 'line'} visible={size.pending} />
    </div>
    <OverhangsDisplay sequenceData={sequenceData} sequence={candidate.sequence} />
    {sequenceData.endChemistry && !sequenceData.circular && <Tooltip title={t('ui:result_strand_identity')}><Typography variant="body2">{t('ui:result_five_prime_ends', { upper: sequenceData.endChemistry.watson5Prime, lower: sequenceData.endChemistry.crick5Prime })}</Typography></Tooltip>}
    {sequenceData.ligation && <Alert severity={sequenceData.ligation.status === 'sealed' ? 'info' : 'warning'}>{t('ui:sealing_at_current_junctions')}{({ sealed: t('ui:all_evaluated_junctions_can_be_sealed'), nicked: t('ui:partially_sealable_unsealed_strands_remain'), unsealed: t('ui:compatible_association_unsealed_not_ligated'), unknown: t('ui:sealing_undetermined') })[sequenceData.ligation.status]}{t('ui:geometry')}{sequenceData.circular ? t('ui:circular') : t('ui:joining_candidate')}{t('ui:does_not_imply_covalent_sealing_evaluates_current_junctions_only_assuming_standard_3_')}{sequenceData.ligation.junctions.map((junction, index) => <Typography key={index} variant="body2">{t('ui:junction')}{' '}{index + 1}{t('ui:punct_colon')}#{junction.leftSequenceId} → #{junction.rightSequenceId}{t('ui:punct_semicolon')}<Tooltip title={t('ui:result_strand_identity')}><span>{t('ui:result_strand_sealing', { upper: junction.seals.watson, lower: junction.seals.crick })}</span></Tooltip></Typography>)}
    </Alert>}
  </Paper>;
}
