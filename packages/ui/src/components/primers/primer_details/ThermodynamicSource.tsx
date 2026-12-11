import { algorithmErrorDetail, useTranslation } from '@molbench/i18n';
import React from 'react';
import { Typography } from '@mui/material';

import type { ThermodynamicResult, BindingAlgorithm } from '@molbench/protocol/schema';

type Provenance = Partial<Pick<ThermodynamicResult, 'implementation' | 'input_scope' | 'input_lengths' | 'effective_settings' | 'model' | 'limitations' | 'reason' | 'reason_details'>> & Partial<Pick<BindingAlgorithm, 'name'>> & { method?: ThermodynamicResult['method'] | null };
type ThermodynamicSourceProps = { value?: Provenance | null; label?: React.ReactNode };

// Provenance is reported from the result being read, never inferred from the
// running client or used to relabel an old saved snapshot as a new calculation.
export default function ThermodynamicSource({ value, label }: ThermodynamicSourceProps) {
  const { t } = useTranslation('ui');
  label ??= t('ui:calculation_method_and_conditions');
  if (!value) return null;
  const implementation = value.implementation;
  const separator = t('ui:source_detail_list_separator');
  const capabilityLabels = new Map([
    ['implementation_version', t('ui:capability_implementation_version')],
    ['parameter_set', t('ui:capability_parameter_set')],
    ['max_alignment_length', t('ui:capability_max_alignment_length')],
    ['max_sequence_length', t('ui:capability_max_sequence_length')],
    ['max_loop', t('ui:capability_max_loop')],
  ]);
  const capabilityItems = Object.entries(implementation?.capabilities || {})
    .filter(([, recorded]) => recorded !== undefined)
    .map(([key, recorded]) => {
      const text = typeof recorded === 'object' ? JSON.stringify(recorded) : String(recorded);
      return `${capabilityLabels.get(key) ?? key} ${text}`;
    }).join(separator);
  const settingLabels: Partial<Record<string, readonly [string, string]>> = { primer_dna_conc: [t('ui:primer'), 'nM'], primer_salt_monovalent: [t('ui:monovalent_salt'), 'mM'], primer_salt_divalent: [t('ui:divalent_salt'), 'mM'], primer_dntp_conc: ['dNTP', 'mM'], temp_c: [t('ui:reference_temperature'), '°C'], max_loop: ['max_loop', 'nt'], max_nn_length: [t('ui:nearest_neighbor_length_limit'), 'nt'] };
  const conditions = Object.entries(value.effective_settings || {}).map(([key, number]) => {
    const [name, unit] = settingLabels[key] || [key, ''];
    return `${name} ${number} ${unit}`.trim();
  }).join(separator);
  return <details style={{ marginTop: 4 }}><summary data-testid="thermodynamic-source-toggle">{label}</summary>
    <Typography data-testid="thermodynamic-source-method" variant="caption" component="div">{value.method !== null && <>{t('ui:method')}{value.method || value.name || t('ui:not_recorded')}{separator}</>}{t('ui:implementation')}{implementation ? `${implementation.package} ${implementation.version}` : t('ui:version_not_recorded')}</Typography>
    {value.input_scope && <Typography data-testid="thermodynamic-source-input" variant="caption" component="div">{t('ui:input')}{value.input_scope === 'complete-physical-inputs' ? t('ui:complete_physical_input') : value.input_scope === 'concrete-3prime-segment' ? t('ui:concrete3PrimeTm.inputScope') : value.input_scope}{value.input_lengths ? t('ui:input_lengths_suffix', { lengths: value.input_lengths.join(' / ') }) : ''}</Typography>}
    {value.effective_settings && <Typography data-testid="thermodynamic-source-settings" variant="caption" component="div">{t('ui:calculation_conditions')}{conditions}</Typography>}
    {value.model && <Typography variant="caption" component="div">{t('ui:model')}{value.model === 'DNA-NN-single-structure-two-state-estimate' ? t('ui:dna_nearest_neighbor_single_structure_two_state_estimate_not_an_exact_multi_state_ens') : value.model}</Typography>}
    {capabilityItems && <Typography data-testid="thermodynamic-source-capabilities" variant="caption" component="div">{t('ui:implementation_scope')}{capabilityItems}</Typography>}
    {value.limitations && value.limitations.length > 0 && <Typography data-testid="thermodynamic-source-limitations" variant="caption" component="div">{t('ui:limitations')}{value.limitations.join(separator)}</Typography>}
    {value.reason && <Typography variant="caption" component="div">{t('ui:notes')}{value.reason_details ? algorithmErrorDetail(value.reason_details) : value.reason}</Typography>}
  </details>;
}
