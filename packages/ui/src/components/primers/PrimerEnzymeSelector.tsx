import React from 'react';
import { cutsiteCounts } from '@molbench/core/editor/cutsites';
import { createCutsiteClient } from '../../editor/backgroundRows/cutsiteClient.ts';
import SequenceAnalysisContext from '../../editor/SequenceAnalysisContext';
import type { RequestedFacts } from '../../background/index.ts';
import LoadingState from '../LoadingState';
import { Box, Button, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { useEnzymeCatalog } from "../../providers/EnzymeCatalogContext";
import { useEnzymeGroups } from '@molbench/utils/enzymeGroups';
import { enzymeDisplayPresets, enzymeDisplayCountModes as countModes, selectEnzymeNames } from '@molbench/utils/enzymeDisplayFilter';
import EnzymeSelect from '../form/EnzymeSelect';

import { useDocumentViewport, useEditorSourceView } from '../WorkbenchViewContext';
import type { EnzymeDisplayFilter } from '@molbench/utils/enzymeDisplayFilter';
import type usePrimerComparisonCounts from './usePrimerComparisonCounts';

interface Props {
  value: string[]; onChange: (names: string[]) => void;
  filter: EnzymeDisplayFilter; onFilterChange: (filter: EnzymeDisplayFilter) => void;
  countsByName?: Record<string, number>; comparison?: ReturnType<typeof usePrimerComparisonCounts>;
  oligo?: RequestedFacts<unknown>; disabled?: boolean; namesUnavailable?: boolean;
}

export default function PrimerEnzymeSelector({ value, onChange, filter, onFilterChange, countsByName, comparison, oligo, disabled = false, namesUnavailable = false }: Props) {
  const { t } = useTranslation('ui');
  const { catalog, phase } = useEnzymeCatalog();
  disabled ||= phase !== 'ready';
  const groups = useEnzymeGroups();
  const editorSource = useEditorSourceView();
  const viewport = useDocumentViewport();
  const frame = React.useContext(SequenceAnalysisContext);
  const source = editorSource.getCurrentEditorSource();
  const hasMainSelection = !!source && !source.molecule.isProtein
    && !!viewport.getDocumentViewState()?.read('display').restrictionEnzymes?.enzymeDisplayFilter;
  const [copyPhase, setCopyPhase] = React.useState<'idle' | 'pending' | 'error'>('idle');
  const copyRequest = React.useRef<AbortController | null>(null);
  React.useLayoutEffect(() => {
    setCopyPhase('idle');
    return () => { copyRequest.current?.abort(); copyRequest.current = null; };
  }, [editorSource, viewport, filter, catalog.byName, disabled]);
  const copyMainCollection = async () => {
    const current = editorSource.getCurrentEditorSource(), owner = viewport.getDocumentViewState();
    const selected = owner?.read('display').restrictionEnzymes?.enzymeDisplayFilter;
    if (disabled || copyRequest.current || !current || current.molecule.isProtein || !selected) return;
    const publish = (sites: Parameters<typeof cutsiteCounts>[0]) =>
      onChange(selectEnzymeNames(catalog.byName, cutsiteCounts(sites), selected, groups).map(name => catalog.byName[name].name));
    if (frame?.phase === 'ready' && frame.cutsites.phase === 'ready' && frame.source.sequenceId === current.sequenceId
        && frame.source.molecule === current.molecule && !current.molecule.noSequence && frame.catalog.byName === catalog.byName) {
      setCopyPhase('idle');
      publish(frame.cutsites.value);
      return;
    }
    const controller = new AbortController(), client = createCutsiteClient();
    copyRequest.current = controller;
    setCopyPhase('pending');
    const isCurrent = () => {
      const latest = editorSource.getCurrentEditorSource();
      return viewport.getDocumentViewState() === owner && latest?.sequenceId === current.sequenceId && latest.molecule === current.molecule
        && owner?.read('display').restrictionEnzymes?.enzymeDisplayFilter === selected;
    };
    let sites;
    try {
      sites = await client.run({ sequence: current.molecule.sequence, circular: !!current.molecule.circular, catalog: catalog.byName }, controller.signal);
    } catch {
      if (!controller.signal.aborted) setCopyPhase(isCurrent() ? 'error' : 'idle');
      return;
    } finally {
      client.dispose();
      if (copyRequest.current === controller) copyRequest.current = null;
    }
    if (controller.signal.aborted) return;
    setCopyPhase('idle');
    if (isCurrent()) publish(sites);
  };
  const failure = copyPhase === 'error' ? { retry: copyMainCollection } : oligo?.phase === 'error' ? oligo : comparison?.countsFailure;
  const copyPending = copyPhase === 'pending';
  const pending = copyPending || oligo?.phase === 'pending' || comparison?.pending;
  const options = React.useMemo(() => {
    const priority = (enzyme: typeof catalog.entries[number]) => enzyme.cutKnown && [1, 2].includes(countsByName?.[enzyme.name.toLowerCase()] ?? 0) ? 0 : 1;
    return [...catalog.entries].sort((a, b) => priority(a) - priority(b)).map(enzyme => enzyme.name);
  }, [catalog, countsByName]);
  const text = (key: string) => t('ove:enzymeDisplay.' + key);
  const countMode = Object.entries(countModes).find(([, count]) => count.min === filter.count.min && count.max === filter.count.max)?.[0] || 'any';
  return <Stack spacing={1.25}>
    <Typography variant="body2">{t('primer_enzymes_count_scope')}</Typography>
    <Box role="group" aria-label={text('presets')} sx={{ display: 'flex', gap: .5, flexWrap: 'wrap' }}>
      {Object.entries(enzymeDisplayPresets).map(([key, preset]) => <Button key={key} size="small" disabled={disabled} onClick={() => onFilterChange(preset)}>{text(key)}</Button>)}
      {Object.keys(groups).map(name => <Button key={name} size="small" disabled={disabled} onClick={() => onFilterChange({ ...enzymeDisplayPresets.all, source: 'group', groupName: name })}>{name}</Button>)}
    </Box>
    <Stack direction="row" spacing={1}>
      <TextField select fullWidth size="small" label={text('source')} value={filter.source} onChange={event => event.target.value === 'specified' ? onChange(value) : onFilterChange({ ...filter, source: event.target.value })} disabled={disabled}>
        {['all', 'commercial', 'nondegenerate6plus', 'typeIIS', 'group', 'specified'].map(key => <MenuItem key={key} value={key} disabled={key === 'specified' && namesUnavailable}>{text(key)}</MenuItem>)}
      </TextField>
      <TextField select fullWidth size="small" label={text('counts')} value={countMode} onChange={event => { const count = Object.entries(countModes).find(([key]) => key === event.target.value)?.[1]; if (count) onFilterChange({ ...filter, count }); }} disabled={disabled}>
        {Object.keys(countModes).map(key => <MenuItem key={key} value={key}>{text(key)}</MenuItem>)}
      </TextField>
    </Stack>
    {filter.source === 'group' && <TextField select size="small" label={text('groupName')} value={filter.groupName} onChange={event => onFilterChange({ ...filter, groupName: event.target.value })} disabled={disabled}>
      <MenuItem value="">{text('chooseGroup')}</MenuItem>{Object.keys(groups).map(name => <MenuItem key={name} value={name}>{name}</MenuItem>)}
    </TextField>}
    <Tooltip title={hasMainSelection ? '' : t('primer_enzymes_main_unavailable')}><span>
      <Button size="small" disabled={disabled || !hasMainSelection || copyPending} onClick={copyMainCollection}>{t('primer_enzymes_use_main')}</Button>
    </span></Tooltip>
    <Typography variant="body2" sx={{ textAlign: 'right' }}>{t('primer_count_oligo')} / {t(comparison?.scope === 'product' ? 'primer_count_product' : 'primer_count_template')}</Typography>
    {failure || pending ? <LoadingState variant="inline" layout="inline" label={!copyPending && oligo?.phase !== 'pending' && comparison?.pending && comparison.counts ? t('primer_count_pending') : undefined}
      error={failure ? t('common:loadingState.calculationFailed') : undefined} onRetry={failure?.retry} />
      : <Typography variant="caption" color="text.secondary">{comparison?.scope === 'product' ? t('primer_count_product_ready') : comparison?.error ? t('primer_count_template_error', { message: comparison.error }) : t('primer_count_template_fallback')}</Typography>}
    <EnzymeSelect comparisonCountsByName={comparison?.counts ?? undefined} comparisonLabel={t(comparison?.scope === 'product' ? 'primer_count_product' : 'primer_count_template')} value={value} disabled={disabled || namesUnavailable} onChange={onChange} label={t('choose_enzymes_to_display')} placeholder={t('search_enzyme_names')} options={options} countsByName={countsByName} />
    <Typography variant="caption" color="text.secondary">{t('primer_enzymes_priority_help')}</Typography>
  </Stack>;
}
