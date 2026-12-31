import { useTranslation } from '@molbench/i18n';
import useLatestCallback from '../../hooks/useLatestCallback.ts';
import * as React from 'react';
import { Autocomplete, TextField, Alert, Button, FormControl } from '@mui/material';
import type { FormControlProps } from '@mui/material';
import error2String from '@molbench/utils/error2String';

type Props<Option> = Omit<FormControlProps, 'onChange'> & {
  setValue: (value: Option | null) => void; getOptions: (input: string) => Promise<Option[]>;
  getOptionLabel: (option: Option) => string; isOptionEqualToValue: (option: Option, value: Option) => boolean;
  textLabel: string; disableFiltering?: boolean; formatError?: typeof error2String;
};
export default function PostRequestSelect<Option>({ setValue, getOptions, getOptionLabel, isOptionEqualToValue, textLabel,
  disableFiltering = true, formatError = error2String, ...rest }: Props<Option>) {
  const { t } = useTranslation('ui');
  const [selection, setSelection] = React.useState<Option | null>(null);
  const [options, setOptions] = React.useState<Option[]>([]);
  const [connectAttempt, setConnectAttempt] = React.useState(0);
  const [failure, setFailure] = React.useState<{ cause: unknown } | null>(null);
  const [userInput, setUserInput] = React.useState('');
  const [noOptionsKey, setNoOptionsKey] = React.useState('');
  // Selecting an option changes its display text, not the search resource.
  const scheduleFetch = useLatestCallback(() => {
    let active = true;
    async function fetchData() {
      if (userInput.length < 3) { setNoOptionsKey(''); setOptions([]); return; }
      setFailure(null); setOptions([]); setNoOptionsKey('loading_options');
      try {
        const received = await getOptions(userInput);
        if (active) { setOptions(received); setNoOptionsKey(received.length ? '' : 'no_results_found'); }
      } catch (cause) { if (active) setFailure({ cause }); }
    }
    const timer = setTimeout(() => fetchData(), 500);
    return () => { active = false; clearTimeout(timer); };
  });
  React.useEffect(() => scheduleFetch(), [connectAttempt, scheduleFetch]);
  React.useEffect(() => { setSelection(null); setUserInput(''); setOptions([]); setNoOptionsKey(''); }, [setValue, getOptions, getOptionLabel, isOptionEqualToValue]);
  if (failure) return <Alert severity="error" sx={{ alignItems: 'center' }} action={<Button color="primary" size="small" onClick={() => { setFailure(null); setConnectAttempt(value => value + 1); }}>{t('ui:retry')}</Button>}>{formatError(failure.cause)}</Alert>;
  return <FormControl {...rest}><Autocomplete options={options} value={selection}
    onChange={(event, value) => { setSelection(value); setValue(value); setUserInput(value === null ? '' : getOptionLabel(value)); }}
    onInputChange={(event, value, reason) => {
      if (reason !== 'input' && reason !== 'clear') return;
      if (reason === 'input' && selection !== null) { setSelection(null); setValue(null); }
      setUserInput(value); setOptions([]); setConnectAttempt(attempt => attempt + 1);
    }}
    noOptionsText={t('ui:' + (noOptionsKey || 'type_at_least_3_characters_to_search'))}
    getOptionLabel={getOptionLabel} isOptionEqualToValue={isOptionEqualToValue} inputValue={userInput}
    filterOptions={disableFiltering ? options => options : undefined}
    renderInput={params => <TextField {...params} label={textLabel} />} /></FormControl>;
}
