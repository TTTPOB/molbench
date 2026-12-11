import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { Table, TableBody, Typography } from '@mui/material';
import { formatGcContent, formatMeltingTemperature } from '@molbench/utils/primerDetailsFormatting';
import TableSection from './TableSection';
import StructurePrediction from './StructurePrediction';
import ThermodynamicSource from './ThermodynamicSource';

import type { usePCRDetails } from './usePCRDetails';

type PCRDetail = ReturnType<typeof usePCRDetails>['pcrDetails'][number];

export default function PCRTable({ pcrDetail }: { pcrDetail: PCRDetail }) {
  const { t } = useTranslation('ui');
  const { sourceId, sourceType, fwdPrimer, rvsPrimer, heterodimer } = pcrDetail;
  const name = sourceType === 'PCRSource' ? 'PCR' : t('ui:hybridize_two_primers');
  const tm = (primer: PCRDetail['fwdPrimer']) => primer.melting_temperature_status === 'calculated' ? `${formatMeltingTemperature(primer.melting_temperature)} °C` : t('ui:tm_unavailable', { reason: primer.melting_temperature_reason || t('ui:not_calculated') });
  return <section className="pcr-table">
    <Typography variant="body2">{t('ui:ideal_complement_tm_of_the_recorded_annealing_fragment_not_the_current_site_tm')}</Typography>
    <Table size="small"><TableBody><TableSection title={`${name} ${sourceId}`} values={[
      [t('ui:primer_names'), fwdPrimer.name, rvsPrimer.name],
      [t('ui:recorded_annealing_length'), fwdPrimer.length, rvsPrimer.length],
      [t('ui:recorded_fragment_ideal_complement_tm'), tm(fwdPrimer), tm(rvsPrimer)],
      [t('ui:gc_recorded_fragment'), `${formatGcContent(fwdPrimer.gc_content)}%`, `${formatGcContent(rvsPrimer.gc_content)}%`],
      [t('ui:recorded_fragment_tm_difference'), fwdPrimer.melting_temperature_status === 'calculated' && rvsPrimer.melting_temperature_status === 'calculated' ? `${formatMeltingTemperature(fwdPrimer.melting_temperature - rvsPrimer.melting_temperature)} °C` : t('ui:unavailable')],
    ]} /></TableBody></Table>
    <ThermodynamicSource value={{ method: fwdPrimer.melting_temperature_method, implementation: fwdPrimer.implementation, effective_settings: fwdPrimer.melting_temperature_effective_settings }} label={t('ui:forward_recorded_fragment_tm_source')} />
    <ThermodynamicSource value={{ method: rvsPrimer.melting_temperature_method, implementation: rvsPrimer.implementation, effective_settings: rvsPrimer.melting_temperature_effective_settings }} label={t('ui:reverse_recorded_fragment_tm_source')} />
    <StructurePrediction title={t('ui:heterodimer')} result={heterodimer} />
  </section>;
}
