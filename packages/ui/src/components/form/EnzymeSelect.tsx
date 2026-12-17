import React from 'react';
import { Autocomplete, Chip, CircularProgress, TextField } from '@mui/material';
import type { AutocompleteValue } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { useEnzymeCatalog } from "../../providers/EnzymeCatalogContext";
import EnzymeTooltip from './EnzymeTooltip';

type Counts = Readonly<Record<string, number>>;
type Props = { label?: React.ReactNode; placeholder?: string; disabled?: boolean; requireCuts?: boolean; options?: string[]; countsByName?: Counts; comparisonCountsByName?: Counts; comparisonLabel?: string } & (
  { multiple: false; value: string | null; onChange: (value: string | null) => void } |
  { multiple?: true; value: string[]; onChange: (value: string[]) => void }
);

export default function EnzymeSelect(props: Props) {
  const { label, placeholder, disabled = false, requireCuts = false, options: orderedOptions, countsByName, comparisonCountsByName, comparisonLabel } = props;
  const { t } = useTranslation('ui');
  const { catalog, phase } = useEnzymeCatalog();
  const options = React.useMemo(() => orderedOptions || catalog.entries.map(enzyme => enzyme.name), [catalog, orderedOptions]);
  const render = <Multiple extends boolean,>(selection: { multiple: Multiple; value: AutocompleteValue<string, Multiple, false, false>; onChange: (value: AutocompleteValue<string, Multiple, false, false>) => void }) => <Autocomplete<string, Multiple, false, false> fullWidth multiple={selection.multiple} limitTags={3} value={selection.value} disabled={disabled || phase !== 'ready'} forcePopupIcon options={options}
    loading={phase === 'loading'} loadingText={t('ui:retrieving_enzymes')} noOptionsText={t('ui:enzyme_not_recorded')}
    getOptionDisabled={name => requireCuts && !catalog.byName[name.toLowerCase()].cutKnown}
    filterOptions={(available, { inputValue }) => { const query = inputValue.trim().toUpperCase(); return available.filter(name => (name + ' ' + catalog.byName[name.toLowerCase()].site).toUpperCase().includes(query)); }}
    renderTags={(names, getTagProps) => names.map((name, index) => { const { key, ...tagProps } = getTagProps({ index }); return <EnzymeTooltip key={key} enzyme={catalog.byName[name.toLowerCase()]} summary={name}><Chip {...tagProps} label={name} /></EnzymeTooltip>; })}
    renderOption={({ key, ...props }, name) => {
      const enzymeKey = name.toLowerCase();
      const enzyme = catalog.byName[enzymeKey];
      const primer = countsByName ? countsByName[enzymeKey] ?? 0 : '—';
      const count = comparisonCountsByName ? comparisonCountsByName[enzymeKey] ?? 0 : '—';
      return <EnzymeTooltip key={key} enzyme={enzyme} placement="bottom-start">
        <li {...props} aria-label={name} style={{ display: 'flex', gap: 12, minHeight: 36 }}>
          <span>{name}</span><span style={{ fontFamily: 'monospace', fontSize: 12, marginLeft: 'auto' }}>{enzyme.site}</span>
          {(countsByName || comparisonLabel) && <span style={{ minWidth: comparisonLabel ? 65 : 20, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}
            aria-label={comparisonLabel ? t('primer_count_pair', { enzyme: name, primer, scope: comparisonLabel, count }) : undefined}>
            {primer}{comparisonLabel && ' / ' + count}
          </span>}
          {!enzyme.cutKnown && <small>{t('ui:enzyme_cut_unknown')}</small>}
        </li>
      </EnzymeTooltip>;
    }}
    onChange={(_, selected) => selection.onChange(selected)}
    renderInput={params => <TextField {...params} label={label || t('ui:enzymes_used')} placeholder={placeholder}
      InputProps={{ ...params.InputProps, endAdornment: <>{phase === 'loading' && <CircularProgress size={16} aria-label={t('ui:retrieving_enzymes')} />}{params.InputProps.endAdornment}</> }} />} />;
  return props.multiple === false ? render({ multiple: false, value: props.value, onChange: props.onChange }) : render({ multiple: true, value: props.value, onChange: props.onChange });
}
