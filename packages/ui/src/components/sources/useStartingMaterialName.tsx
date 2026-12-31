import { useProjectSelector } from '../WorkbenchViewContext';
import React from 'react';
import { TextField } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import { uniqueMaterialName } from '@molbench/utils/materialNames';
import { materialName } from '@molbench/utils/sequenceValidation';
import { useTaskParameter } from './sourceParameters';

type NamedSource = Pick<ProjectSnapshotData['sources'][number], 'type' | 'output_name'>;

export function useStartingMaterialName(source: NamedSource & { id?: number }, suggestion: string) {
  const { t } = useTranslation('ui');
  const molecules = useProjectSelector(cloning => cloning.moleculesById);
  const [draft, setDraft] = useTaskParameter<NamedSource>('source', { type: source.type }, 'parameters');
  // Existing materials may carry a name only on the molecule, including imported names with spaces.
  const existing = source.output_name || (source.id !== undefined ? molecules[source.id]?.name : undefined);
  if (source.id !== undefined && existing) return { name: existing, field: null };

  const value = draft.output_name ?? (existing || uniqueMaterialName(suggestion.replace(/\s+/g, '_'),
    Object.values(molecules).map(molecule => molecule.name ?? '')));
  let name: string | null = null;
  try { name = materialName(value); } catch { /* Keep invalid drafts editable and explain the constraint inline. */ }
  const field = <TextField fullWidth size="small" sx={{ my: 1 }} label={t('ui:startingMaterial.materialName')}
    value={value} onChange={event => setDraft({ ...draft, output_name: event.target.value })}
    error={name === null} helperText={name === null ? t('collab:business.INVALID_MATERIAL_NAME') : undefined} />;
  return { name, field };
}
