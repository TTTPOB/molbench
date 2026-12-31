import { useTranslation } from '@molbench/i18n';
import useLatestCallback from '../../hooks/useLatestCallback.ts';
import React from 'react';
import error2String from '@molbench/utils/error2String';
import { Alert, Button, FormControl, TextField } from '@mui/material';

type TextFieldValidateProps<Result> = {
  getterFunction: (input: string) => Result | null | Promise<Result | null>;
  onChange: (input: string, result: Result | null) => void;
  label: string; defaultHelperText?: string; formatError?: typeof error2String;
};

export default function TextFieldValidate<Result>({ getterFunction, onChange, label, defaultHelperText = '', formatError = error2String }: TextFieldValidateProps<Result>) {
  const { t } = useTranslation('ui');
  const [helperText, setHelperText] = React.useState('');
  const [userInput, setUserInput] = React.useState('');
  const [error, setError] = React.useState(false);
  const [connectionError, setConnectionError] = React.useState<{ cause: unknown } | null>(null);
  const [connectionAttempt, setConnectionAttempt] = React.useState(0);
  // Validation follows typed input/retry, not inline parent callback identities.
  const validateInput = useLatestCallback(() => {
    onChange('', null);
    setError(false);
    if (userInput !== '') {
      let active = true;
      setHelperText(t('ui:validating_field', { label: label }));
      const timeOutId = setTimeout(async () => {
        try {
          const resp = await getterFunction(userInput);
          if (!active) return;
          if (resp === null) {
            setHelperText(t('ui:field_does_not_exist', { label }));
            setError(true);
          } else {
            setHelperText('');
          }
          onChange(userInput, resp);
        } catch (e) {
          if (active) setConnectionError({ cause: e });
        }
      }, 500);
      return () => { active = false; clearTimeout(timeOutId); };
    }
    setHelperText(defaultHelperText);
  });
  React.useEffect(() => validateInput(), [userInput, connectionAttempt, validateInput]);

  if (connectionError) {
    return (
      <Alert
        sx={{ alignItems: 'center' }}
        severity="error"
        action={(
          <Button color="primary" size="small" onClick={() => { setConnectionError(null); setConnectionAttempt(connectionAttempt + 1); }}>{t('ui:retry')}</Button>
    )}
      >{formatError(connectionError.cause)}</Alert>
    );
  }
  return (
    <FormControl fullWidth>
      <TextField
        label={label}
        value={userInput}
        error={error}
        helperText={helperText}
        onChange={(event) => { setUserInput(event.target.value); }}
      />
    </FormControl>

  );
}
