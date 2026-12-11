import React from 'react';
import { Alert, Autocomplete, Box, Button, Checkbox, FormControlLabel, IconButton, MenuItem, TextField, Tooltip } from '@mui/material';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { useTranslation } from '@molbench/i18n';
import { isEqual } from 'lodash-es';
import { defaultEnzymeDisplayFilter, enzymeDisplayPresets, enzymeDisplayCountModes } from '@molbench/utils/enzymeDisplayFilter';
import type { EnzymeDisplayFilter } from '@molbench/utils/enzymeDisplayFilter';
import type { CatalogModel } from '@molbench/utils/enzymeCatalog';
import LoadingState from '../../components/LoadingState';

export interface EnzymeFilterProps {
  catalog: CatalogModel; phase: 'loading' | 'ready' | 'error'; error?: string; retry: () => void;
  filter: EnzymeDisplayFilter; countsByName: Record<string, number>; visibleNames: readonly string[];
  groups: Record<string, readonly string[]>;
  onFilterChange: (filter: EnzymeDisplayFilter) => void;
  preferredEnzymes?: readonly string[]; onPreferredEnzymesChange?: (names: readonly string[]) => void;
  onManage: () => void; onInfo: (name: string) => void;
}

// Filter choices are owned by the caller. Only expansion/custom-range presentation is local.
export default function EnzymeFilter({ catalog, phase, error, retry, filter, countsByName, visibleNames, groups, onFilterChange, onManage, onInfo, preferredEnzymes = [], onPreferredEnzymesChange }: EnzymeFilterProps) {
  const { t } = useTranslation('ove');
  const text = (key: string) => t('enzymeDisplay.' + key);
  const [customRange, setCustomRange] = React.useState(false);
  const commercialSource = filter.source === 'commercial' || filter.source === 'nondegenerate6plus';
  const mode = Object.entries(enzymeDisplayCountModes).find(([, value]) => isEqual(value, filter.count))?.[0] ?? 'range';
  const setAdvanced = (patch: Partial<EnzymeDisplayFilter['advanced']>) => onFilterChange({ ...filter, advanced: { ...filter.advanced, ...patch } });
  const fieldWidth = { width: '100%', maxWidth: 520 } as const;
  const numeric = (key: string, value: number | null, change: (value: number | null) => void) => <TextField type="number" size="small" label={text(key)} value={value ?? ''} placeholder={text('noUpperLimit')} inputProps={{ min: 0, step: 1 }} onChange={event => change(event.target.value === '' ? null : Math.max(0, Math.trunc(Number(event.target.value))))} />;
  const choice = (key: string, value: string, options: readonly string[], change: (value: string) => void) => <TextField select size="small" label={text(key)} value={value} sx={fieldWidth} onChange={event => change(event.target.value)}>{options.map(option => <MenuItem key={option} value={option}>{text(option)}</MenuItem>)}</TextField>;
  const activePreset = Object.entries(enzymeDisplayPresets).find(([, preset]) => filter.source === preset.source && (commercialSource || filter.commercialOnly === preset.commercialOnly) && isEqual(filter.count, preset.count) && isEqual(filter.advanced, preset.advanced) && (filter.source !== 'specified' || isEqual(filter.names.map(name => name.toLowerCase()).sort(), preset.names.map(name => name.toLowerCase()).sort())))?.[0];
  return <Box component="section" aria-label={t('filterCutSitesLabel')} data-testid="enzyme-display-filter" sx={{ display: 'grid', gap: 1, minWidth: 0, width: '100%' }}>
    {phase === 'loading' ? <LoadingState label={t('loadingEnzymes')} /> : phase === 'error' ? <LoadingState error={error || t('catalogUnavailable')} onRetry={retry} /> : <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}><output aria-live="polite" data-testid="enzyme-display-summary">{t('enzymeDisplay.summary', { enzymes: visibleNames.length, sites: visibleNames.reduce((sum, name) => sum + (countsByName[name.toLowerCase()] ?? 0), 0) })}</output><Button onClick={onManage}>{t('manageEnzymes')}</Button></Box>
      <Box role="group" aria-label={text('presets')} sx={{ display: 'flex', flexWrap: 'wrap', gap: .5 }}>{Object.entries(enzymeDisplayPresets).map(([key, preset]) => <Button key={key} aria-pressed={key === activePreset} sx={key === activePreset ? { bgcolor: 'action.selected' } : undefined} onClick={() => { setCustomRange(false); onFilterChange(preset); }}>{text(key)}</Button>)}</Box>
      <Box role="group" aria-label={text('customGroups')} sx={{ display: 'flex', flexWrap: 'wrap', gap: .5 }}>{Object.keys(groups).map(name => <Button key={name} aria-pressed={filter.source === 'group' && filter.groupName === name} sx={filter.source === 'group' && filter.groupName === name ? { bgcolor: 'action.selected' } : undefined} onClick={() => onFilterChange({ ...defaultEnzymeDisplayFilter, source: 'group', groupName: name, commercialOnly: false, count: enzymeDisplayCountModes.any })}>{name}</Button>)}</Box>
      {choice('source', filter.source, ['all', 'commercial', 'nondegenerate6plus', 'typeIIS', 'group', 'specified'], source => { setCustomRange(false); onFilterChange(source === 'specified' ? { ...filter, source, commercialOnly: false, count: enzymeDisplayCountModes.any, advanced: defaultEnzymeDisplayFilter.advanced } : { ...filter, source }); })}
      <FormControlLabel label={text('commercialOnly')} control={<Checkbox checked={commercialSource || filter.commercialOnly} disabled={commercialSource} onChange={event => onFilterChange({ ...filter, commercialOnly: event.target.checked })} />} />
      {filter.source === 'group' && <TextField select size="small" label={text('groupName')} value={filter.groupName} sx={fieldWidth} onChange={event => onFilterChange({ ...filter, groupName: event.target.value })}><MenuItem value="">{text('chooseGroup')}</MenuItem>{Object.keys(groups).map(name => <MenuItem key={name} value={name}>{name}</MenuItem>)}</TextField>}
      {filter.source === 'specified' && <Autocomplete multiple sx={fieldWidth} options={catalog.entries} value={filter.names.flatMap(name => catalog.byName[name.toLowerCase()] ?? [])} isOptionEqualToValue={(a, b) => a.name === b.name} getOptionLabel={enzyme => enzyme.name} filterOptions={(options, { inputValue }) => options.filter(enzyme => (enzyme.name + ' ' + enzyme.site).toLowerCase().includes(inputValue.toLowerCase()))} onChange={(_, values) => onFilterChange({ ...filter, names: values.map(enzyme => enzyme.name.toLowerCase()) })} renderOption={(props, enzyme) => <li {...props} key={enzyme.name}>{enzyme.name} · {enzyme.site} ({countsByName[enzyme.name.toLowerCase()] ?? 0}){enzyme.cutKnown ? '' : ' · ' + text('unknown')}<Tooltip title={t('enzymeDisplay.detailsFor', { name: enzyme.name })}><IconButton aria-label={t('enzymeDisplay.detailsFor', { name: enzyme.name })} onClick={event => { event.stopPropagation(); onInfo(enzyme.name.toLowerCase()); }}><InfoOutlined /></IconButton></Tooltip></li>} renderInput={params => <TextField {...params} label={text('chooseEnzymes')} />} />}
      {onPreferredEnzymesChange && <Autocomplete multiple sx={fieldWidth} options={catalog.entries} value={preferredEnzymes.flatMap(name => catalog.byName[name.toLowerCase()] ?? [])} isOptionEqualToValue={(a, b) => a.name === b.name} getOptionLabel={enzyme => enzyme.name} onChange={(_, values) => onPreferredEnzymesChange(values.map(enzyme => enzyme.name))} renderInput={params => <TextField {...params} label={text('preferredEnzymes')} helperText={text('preferredEnzymesHelp')} />} />}
      {choice('counts', customRange ? 'range' : mode, ['any', 'single', 'double', 'singleDual', 'range'], value => { setCustomRange(value === 'range'); const count = Object.entries(enzymeDisplayCountModes).find(([key]) => key === value)?.[1]; if (count) onFilterChange({ ...filter, count }); })}
      {(customRange || mode === 'range') && <Box role="group" aria-label={text('counts')} sx={{ ...fieldWidth, display: 'flex', gap: 1 }}>{numeric('min', filter.count.min, min => onFilterChange({ ...filter, count: { ...filter.count, min } }))}{numeric('max', filter.count.max, max => onFilterChange({ ...filter, count: { ...filter.count, max } }))}</Box>}
      {filter.count.min != null && filter.count.max != null && filter.count.min > filter.count.max && <Alert severity="error" sx={fieldWidth}>{text('rangeInvalid')}</Alert>}
      <Box component="details"><summary>{text('advanced')}</summary><Box sx={{ ...fieldWidth, display: 'grid', gap: 1, pt: 1 }}>
        {choice('cutKnowledge', filter.advanced.cutKnown, ['any', 'known', 'unknown'], cutKnown => setAdvanced({ cutKnown }))}
        <Box component="fieldset" sx={{ border: 0, p: 0, m: 0 }}><legend>{text('length')}</legend><Box sx={{ display: 'flex', gap: 1 }}>{numeric('min', filter.advanced.minLength, minLength => setAdvanced({ minLength }))}{numeric('max', filter.advanced.maxLength, maxLength => setAdvanced({ maxLength }))}</Box></Box>
        {choice('degeneracy', filter.advanced.degeneracy, ['any', 'nondegenerate', 'degenerate'], degeneracy => setAdvanced({ degeneracy }))}
        {choice('endType', filter.advanced.endType, ['any', 'blunt', 'fivePrime', 'threePrime', 'mixed', 'unknown'], endType => setAdvanced({ endType }))}
        <small>{text('recognitionCountHelp')}</small>
      </Box></Box>
      {phase === 'ready' && !visibleNames.length && <p role="status">{text('empty')}</p>}
      <Box component="details" data-testid="enzyme-site-details"><summary data-testid="enzyme-site-details-toggle">{text('siteDetails')}</summary><Box sx={{ display: 'flex', flexWrap: 'wrap' }}>{visibleNames.map(name => <Button key={name} onClick={() => onInfo(name)} aria-label={t('enzymeDisplay.detailsFor', { name: catalog.byName[name.toLowerCase()]?.name ?? name })}>{catalog.byName[name.toLowerCase()]?.name ?? name} ({countsByName[name.toLowerCase()] ?? 0})</Button>)}</Box></Box>
    </>}
  </Box>;
}
