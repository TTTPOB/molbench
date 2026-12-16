import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { Alert, Box, Button, Stack } from '@mui/material';
import ValidatedTextField from '../form/ValidatedTextField';
import PrimerSequenceTools from './PrimerSequenceTools';

import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';

import type { Primer } from '@molbench/protocol/schema';

type FormPrimer = { id?: Primer['id'] | null; name: NonNullable<Primer['name']>; sequence: NonNullable<Primer['sequence']> };
type Props = { primer?: FormPrimer; submitPrimer: (primer: FormPrimer) => unknown; cancelForm: () => void; onSavingChange?: (saving: boolean) => void; existingNames: readonly string[]; sequenceHelpText?: React.ComponentProps<typeof ValidatedTextField>['initialHelperText'] };

function PrimerForm({
  primer = { name: '', sequence: '', id: null }, submitPrimer, cancelForm, onSavingChange, existingNames, sequenceHelpText = '',
}: Props) {
  const { t } = useTranslation('ui');
  const [errorStatus, setErrorStatus] = React.useState<Record<string, boolean>>(primer.id ? { name: false, sequence: false } : { name: true, sequence: true });
  const [touched, setTouched] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');
  const [submissionAttempted, setSubmissionAttempted] = React.useState(false);
  const [name, setName] = React.useState(primer.name);
  const [sequence, setSequence] = React.useState(primer.sequence);
  const sequenceInput = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    setName(primer.name);
    setSequence(primer.sequence);
  }, [primer.name, primer.sequence]);

  const updateValidationStatus = (fieldName: string, valid: boolean) => {
    setTouched(true);
    // Update the validation status for the given field (taken from the ref.id)
    setErrorStatus((prevErrorStatus) => ({
      ...prevErrorStatus,
      [fieldName]: valid,
    }));
  };
  const submissionAllowed = Object.values(errorStatus).every((error) => !error);

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmissionAttempted(true);
    if (!submissionAllowed || saving) return;
    setSaving(true);
    onSavingChange?.(true);
    try {
      await submitPrimer({ ...primer, name, sequence });
      cancelForm();
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setSaving(false); onSavingChange?.(false); }
  };

  const onSequenceChange: React.ComponentProps<typeof ValidatedTextField>['onInputChange'] = (event) => {
    // Remove all non-letter characters on paste
    if ('inputType' in event.nativeEvent && event.nativeEvent.inputType === 'insertFromPaste') {
      setSequence(event.target.value.replace(/[^a-zA-Z]/g, ''));
    } else {
      setSequence(event.target.value);
    }
  };

  const sequenceErrorChecker = (s: string) => (!dnaNonEmpty.test(s) ? { error: true, helperText: t('collab:business.PRIMER_SEQUENCE_REQUIRED') } : { error: false, helperText: '' });
  const nameErrorChecker = (s: string) => (existingNames.includes(s) ? { error: true, helperText: t('ui:name_exists') } : { error: false, helperText: '' });

  return (
    <Box component="form" onSubmit={onSubmit} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 1.5, width: '100%' }}>
      {error && <Alert severity="error" sx={{ width: '100%' }}>{error}</Alert>}
      <ValidatedTextField
        disabled={saving}
        id="name"
        autoFocus
        label={t('ui:name')}
        value={name}
        onInputChange={(e) => setName(e.target.value)}
        sx={{ flex: '1 1 14rem', minWidth: 0 }}
        submissionAttempted={submissionAttempted}
        required
        errorChecker={nameErrorChecker}
        updateValidationStatus={updateValidationStatus}
        floatingHelperText
      />
      <ValidatedTextField
        disabled={saving}
        id="sequence"
        inputRef={sequenceInput}
        label={t('ui:sequence')}
        value={sequence}
        onInputChange={onSequenceChange}
        sx={{ flex: '3 1 24rem', minWidth: 0 }}
        multiline
        minRows={2}
        maxRows={6}
        inputProps={{ spellCheck: false, style: { fontFamily: 'monospace' } }}
        submissionAttempted={submissionAttempted}
        required
        errorChecker={sequenceErrorChecker}
        updateValidationStatus={updateValidationStatus}
        floatingHelperText
        initialHelperText={sequenceHelpText}
      />
      <PrimerSequenceTools inputRef={sequenceInput} value={sequence} disabled={saving} />
      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ width: '100%', justifyContent: 'flex-end' }}>
        <Button variant="text" disabled={saving} onClick={cancelForm} type="button">{t('ui:cancel')}</Button>
        <Button variant="contained" type="submit" disabled={saving || !touched || !submissionAllowed}>{t('ui:save_changes')}</Button>
      </Stack>
    </Box>
  );
}

export default PrimerForm;
