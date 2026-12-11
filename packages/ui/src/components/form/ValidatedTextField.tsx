import { useTranslation } from '@molbench/i18n';
import useLatestCallback from '../../hooks/useLatestCallback.ts';
import { TextField } from '@mui/material';
import type { TextFieldProps } from '@mui/material';
import React from 'react';
import CustomFormHelperText from './CustomFormHelperText';

type ValidatedTextFieldProps = Omit<TextFieldProps, 'id' | 'value' | 'onChange' | 'error' | 'helperText'> & {
  id: string; value: string; onInputChange: NonNullable<TextFieldProps['onChange']>;
  errorChecker: (value: string) => { error: boolean; helperText: React.ReactNode };
  updateValidationStatus: (id: string, error: boolean) => void;
  submissionAttempted?: boolean; floatingHelperText?: boolean; initialHelperText?: React.ReactNode;
};

function ValidatedTextField({ id, value, onInputChange, errorChecker, updateValidationStatus, required, submissionAttempted, floatingHelperText, initialHelperText = '', ...rest }: ValidatedTextFieldProps) {
  const { t } = useTranslation('ui');
  const defaultPars: Partial<TextFieldProps> = { inputProps: { style: { fontSize: 14 } }, FormHelperTextProps: { component: 'div' } };
  const [error, setError] = React.useState(false);
  const [helperText, setHelperText] = React.useState<React.ReactNode>(initialHelperText);
  const [touched, setTouched] = React.useState(false);

  const handleChange: NonNullable<TextFieldProps['onChange']> = (event) => {
    onInputChange(event);
    setTouched(true);
  };

  // Updating parent validation state must not recursively revalidate an unchanged field.
  const validate = useLatestCallback(() => {
    if (!submissionAttempted && !touched) return;
    if (required && value.length === 0) {
      setError(true);
      setHelperText(t('ui:field_required'));
      updateValidationStatus(id, true);
      return;
    }
    const { error: newError, helperText: newHelperText } = errorChecker(value);
    setError(newError);
    setHelperText(newHelperText);
    updateValidationStatus(id, newError);
  });
  React.useEffect(() => { validate(); }, [value, touched, submissionAttempted, required, id, t, validate]);
  const renderedHelperText = floatingHelperText ? (<CustomFormHelperText>{helperText}</CustomFormHelperText>) : helperText;
  return (<TextField id={id} value={value} {...defaultPars} {...rest} onChange={handleChange} error={error} helperText={renderedHelperText} />);
}

export default ValidatedTextField;
