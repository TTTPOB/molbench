import { algorithmErrorDetail, useTranslation } from '@molbench/i18n';
import React from 'react';
import { Table, TableBody, Typography } from '@mui/material';
import TableSection from './TableSection';
import Primer3Figure from './Primer3Figure';
import ThermodynamicSource from './ThermodynamicSource';
import { formatMeltingTemperature, formatDeltaG } from '@molbench/utils/primerDetailsFormatting';

import type { ThermodynamicResult } from '@molbench/protocol/schema';

type StructurePredictionProps = { title: string; result?: Partial<ThermodynamicResult> | null };

export default function StructurePrediction({ title, result }: StructurePredictionProps) {
  const { t } = useTranslation('ui');
  const calculated = result?.status === 'calculated';
  const description = result?.status === 'no-structure' ? t('ui:no_structure_detected_by_the_model_this_does_not_establish_absence_of_experimental_ri')
    : result?.status === 'unsupported' ? t('ui:structure_unsupported', { reason: result.reason_details ? algorithmErrorDetail(result.reason_details) : result.reason || t('ui:no_reason_provided') })
      : calculated ? t('ui:single_structure_thermodynamic_estimate_for_the_complete_input_not_experimental_ampli') : t('ui:not_calculated_no_recorded_result');
  return <section aria-label={title}>
    <Typography component="h3" variant="subtitle1" sx={{ mt: 1 }}>{title}</Typography>
    <Typography variant="body2">{description}</Typography>
    {calculated && <Table size="small"><TableBody><TableSection values={[
      ['Tm', `${formatMeltingTemperature(result.melting_temperature)} °C`],
      ['ΔG', `${formatDeltaG(result.deltaG)} cal/mol`],
      ['ΔH', `${formatDeltaG(result.deltaH)} cal/mol`],
      ['ΔS', `${typeof result.deltaS === 'number' && Number.isFinite(result.deltaS) ? result.deltaS.toFixed(1) : t('ui:unavailable')} cal/(mol K)`],
    ]} />{result.figure && <Primer3Figure figure={result.figure} />}</TableBody></Table>}
    <ThermodynamicSource value={result} />
  </section>;
}
