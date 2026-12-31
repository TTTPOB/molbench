import { useTranslation } from '@molbench/i18n';
import useLatestCallback from '../../hooks/useLatestCallback.ts';
import LoadingState from '../LoadingState';
import * as React from 'react';
import { Autocomplete, TextField, Alert, Button, FormControl, FormHelperText, InputLabel, MenuItem, Select } from '@mui/material';
import type { FormControlProps } from '@mui/material';
import error2String from '@molbench/utils/error2String';

type Props<Option> = Omit<FormControlProps, 'onChange'> & {
  requestFunction: () => Promise<Option[]>; resourceKey: string; label: string;
  messages: { loadingMessage: string; errorMessage: string };
  onChange: (value: Option | (Option | string)[] | string | null, options: Option[]) => void;
  getOptionLabel: (option: Option) => string; multiple?: boolean; autoComplete?: boolean;
  noOptionsMessage?: string; formatError?: typeof error2String;
};
type Request<Option> = { key: string | null; phase: 'loading' | 'ready' | 'error'; options: Option[]; cause: unknown };
export default function GetRequestMultiSelect<Option>({ requestFunction, resourceKey, label, messages, onChange,
  multiple = true, autoComplete = true, getOptionLabel, noOptionsMessage, formatError = error2String, ...rest }: Props<Option>) {
  const { t } = useTranslation('ui');
  noOptionsMessage ??= t('ui:no_options_found');
  const { loadingMessage, errorMessage } = messages;
  const [connectAttempt, setConnectAttempt] = React.useState(0);
  const requestKey = JSON.stringify([resourceKey, connectAttempt]);
  const [request, setRequest] = React.useState<Request<Option>>({ key: null, phase: 'loading', options: [], cause: null });
  // Resource changes/retry are requests; callback identities are not.
  const loadOptions = useLatestCallback(() => {
    let active = true;
    setRequest({ key: requestKey, phase: 'loading', options: [], cause: null });
    requestFunction().then(options => {
      if (active) setRequest({ key: requestKey, phase: 'ready', options, cause: null });
    }).catch((cause: unknown) => {
      if (active) setRequest({ key: requestKey, phase: 'error', options: [], cause });
    });
    return () => { active = false; };
  });
  React.useEffect(() => loadOptions(), [requestKey, loadOptions]);
  const current: Request<Option> = request.key === requestKey ? request : { key: requestKey, phase: 'loading', options: [], cause: null };
  const options = current.options;
  if (current.phase === 'error') return <Alert severity="error" action={<Button onClick={() => setConnectAttempt(attempt => attempt + 1)}>{t('ui:retry')}</Button>}>
    {t('ui:inputErrors.optionsLoadFailed', { message: errorMessage, reason: formatError(current.cause) })}
  </Alert>;
  if (current.phase === 'loading') return <LoadingState label={loadingMessage} />;
  return <FormControl {...rest}>
    {autoComplete ? <Autocomplete<Option, boolean, false, true> multiple={multiple} freeSolo forcePopupIcon options={options}
      onChange={(event, value) => onChange(value, options)}
      getOptionLabel={option => typeof option === 'string' ? option : getOptionLabel(option)}
      defaultValue={multiple ? [] : ''}
      renderInput={params => <TextField {...params} label={label} helperText={options.length === 0 ? noOptionsMessage : ''} />} />
      : <><InputLabel id={'select-' + label.replaceAll(' ', '-')}>{label}</InputLabel>
        <Select<string | string[]> multiple={multiple} onChange={event => onChange(event.target.value, options)} label={label} defaultValue={multiple ? [] : ''} error={options.length === 0}>
          {options.map(option => <MenuItem key={getOptionLabel(option)} value={getOptionLabel(option)}>{getOptionLabel(option)}</MenuItem>)}
        </Select><FormHelperText>{options.length === 0 ? noOptionsMessage : ''}</FormHelperText></>}
  </FormControl>;
}
