import { algorithmErrorDetail, useTranslation } from '@molbench/i18n';
import { IconButton, Tooltip, Table, TableBody, Typography } from '@mui/material';
import WorkbenchDialog from '../../dialogs/WorkbenchDialog';
import React from 'react';
import InfoIcon from '@mui/icons-material/Info';
import WarningIcon from '@mui/icons-material/Warning';
import { formatGcContent, formatMeltingTemperature } from '@molbench/utils/primerDetailsFormatting';
import TableSection from './TableSection';
import PCRTable from './PCRTable';
import StructurePrediction from './StructurePrediction';
import ThermodynamicSource from './ThermodynamicSource';

import type useMultiplePrimerDetails from './useMultiplePrimerDetails';
import type { usePCRDetails } from './usePCRDetails';

type PendingPrimer = Parameters<typeof useMultiplePrimerDetails>[0][number] & { length: number };
type LoadedPrimer = ReturnType<typeof useMultiplePrimerDetails>['primerDetails'][number];
type Props = {
  primerDetails: PendingPrimer | LoadedPrimer;
  pcrDetails?: ReturnType<typeof usePCRDetails>['pcrDetails'];
};
type DialogProps = Props & Pick<React.ComponentProps<typeof WorkbenchDialog>, 'open' | 'onClose'>;
const structureKeys: ('homodimer' | 'hairpin')[] = ['homodimer', 'hairpin'];

export function PrimerInfoDialog({ primerDetails, open, onClose, pcrDetails = [] }: DialogProps) {
  const { t } = useTranslation('ui');
  const details = 'melting_temperature_status' in primerDetails ? primerDetails : undefined;
  const related = pcrDetails.filter(({ fwdPrimer, rvsPrimer }) => fwdPrimer.id === primerDetails.id || rvsPrimer.id === primerDetails.id);
  const methodDescriptions: Record<string, string> = {
    'primer3-oligotm-long-sequence-gc': t('ui:full_length_tm_uses_an_empirical_gc_length_formula_not_a_nearest_neighbor_site_calcul'),
    'primer3-oligotm-nearest-neighbor': t('ui:full_length_ideal_complement_tm_uses_a_nearest_neighbor_estimate_not_the_current_site'),
  };
  const method = details?.melting_temperature_method;
  const methodDescription = (method && methodDescriptions[method]) || t('ui:the_method_for_full_length_ideal_complement_tm_was_not_recorded');
  return <WorkbenchDialog title={t('ui:primer_thermodynamic_and_structure_details')} open={open} onClose={onClose} maxWidth="md">
    <Typography variant="body2" sx={{ mb: 1 }}>{t('ui:full_length_ideal_complement_tm_includes_5_additions_and_is_not_the_current_site_tm')}</Typography>
    {method !== null && <Typography variant="body2" sx={{ mb: 1 }}>{methodDescription}</Typography>}
    <Table size="small"><TableBody><TableSection title={t('ui:complete_physical_primer')} values={[
      [t('ui:name'), primerDetails.name], [t('ui:length'), primerDetails.length],
      [t('ui:full_length_ideal_complement_tm_not_site_tm'), details?.melting_temperature_status === 'calculated' ? `${formatMeltingTemperature(details?.melting_temperature)} °C` : t('ui:tm_unavailable', { reason: details?.melting_temperature_reason_details ? algorithmErrorDetail(details?.melting_temperature_reason_details) : details?.melting_temperature_reason || t('ui:not_calculated') })],
      [t('ui:gc_full_sequence'), `${formatGcContent(details?.gc_content)}%`],
    ]} /></TableBody></Table>
    <ThermodynamicSource value={{ method: details?.melting_temperature_method, implementation: details?.implementation, effective_settings: details?.melting_temperature_effective_settings, reason: details?.melting_temperature_reason, reason_details: details?.melting_temperature_reason_details }} label={t('ui:full_length_tm_method_and_conditions')} />
    {details?.melting_temperature_basis && <Typography variant="caption">{t('ui:ideal_complement_reference')}{details?.melting_temperature_basis}</Typography>}
    {details?.concrete_3prime_ideal_complement && <><Table size="small"><TableBody><TableSection title={t('ui:concrete3PrimeTm.title')} values={[
      [t('ui:sequence'), details?.concrete_3prime_ideal_complement.sequence],
      [t('ui:concrete3PrimeTm.idealTm'), `${formatMeltingTemperature(details?.concrete_3prime_ideal_complement.melting_temperature)} °C`],
    ]} /></TableBody></Table><ThermodynamicSource value={{ method: details?.concrete_3prime_ideal_complement.melting_temperature_method, implementation: details?.implementation, effective_settings: details?.concrete_3prime_ideal_complement.effective_settings, input_scope: 'concrete-3prime-segment' }} /></>}
    <StructurePrediction title={t('ui:homodimer')} result={details?.homodimer} />
    <StructurePrediction title={t('ui:hairpin')} result={details?.hairpin} />
    {related.length > 0 && <Typography variant="body2" sx={{ mt: 1 }}>{t('ui:the_pcr_records_below_describe_annealing_fragments_at_recording_time_not_current_bind')}</Typography>}
    {related.map(detail => <PCRTable key={detail.sourceId} pcrDetail={detail} />)}
  </WorkbenchDialog>;
}

export default function PrimerInfoIcon({ primerDetails, pcrDetails = [], size = 'medium' }: Props & { size?: 'small' | 'medium' }) {
  const { t } = useTranslation('ui');
  const [open, setOpen] = React.useState(false);
  const details = 'melting_temperature_status' in primerDetails ? primerDetails : undefined;
  const predicted = structureKeys.filter(key => details?.[key]?.status === 'calculated');
  const unsupported = details?.melting_temperature_status === 'unsupported' || structureKeys.some(key => details?.[key]?.status === 'unsupported');
  const disabled = details === undefined;
  const warning = predicted.length > 0 || unsupported;
  const tooltip = disabled ? t('ui:thermodynamic_details_have_not_been_calculated') : unsupported ? t('ui:some_thermodynamic_calculations_are_unsupported_this_is_not_an_absence_of_detected_st') : predicted.length ? t('ui:predicted_structures', { structures: predicted.map(key => t(`ui:${key}`)).join(' / ') }) : t('ui:view_primer_thermodynamic_sources_and_details');
  return <>
    <Tooltip title={tooltip} placement="top" arrow><span><IconButton size={size} aria-label={t('ui:primer_thermodynamic_and_structure_details')} disabled={disabled} onClick={() => setOpen(true)}>
      {warning ? <WarningIcon fontSize={size} color="warning" /> : <InfoIcon fontSize={size} />}
    </IconButton></span></Tooltip>
    {open && <PrimerInfoDialog primerDetails={primerDetails} pcrDetails={pcrDetails} open={open} onClose={() => setOpen(false)} />}
  </>;
}
