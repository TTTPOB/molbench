import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { InjectedFormProps, WrappedFieldProps } from 'redux-form';
import type { TextFieldProps } from '@mui/material';
import type { WorkbenchDialogProps } from '../dialogs/WorkbenchDialog.tsx';
import type { FeatureEditorValues, FeatureSubmitProps, FeatureCoordinateEdge, FeatureFormRange } from './featureEditorLogic.ts';
import { CoordinateError } from '@molbench/protocol/coordinates';

import { useSelector } from 'react-redux';
import { Field, getFormValues, reduxForm, SubmissionError } from 'redux-form';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { fromDisplay, toDisplay } from '@molbench/utils/coordinates';
import { getFeatureToColorMap, getFeatureTypes } from '@molbench/utils/annotatedSequence';
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Autocomplete, Box, Button,
  Checkbox, Divider, FormControlLabel, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import WorkbenchDialog from '../dialogs/WorkbenchDialog.tsx';
import {
  FEATURE_FORM, featureInitialValues, featureLength, featureSequenceLength,
  formatFeatureCoordinate, parseFeatureCoordinate, setFirstQualifier, submitFeature, validateFeature,
} from './featureEditorLogic.ts';

type FeatureLabels = Record<string, string>;
type FeatureValidationError = string | Array<{ start?: string; end?: string }>;
export type FeatureEditorDialogProps = FeatureSubmitProps & {
  open?: boolean; advancedDefaultOpen?: boolean;
  dialogProps?: Partial<WorkbenchDialogProps> & {
    isOpen?: boolean; width?: unknown; height?: unknown; isDraggable?: boolean;
    canOutsideClickClose?: boolean; canEscapeKeyClose?: boolean; isCloseButtonShown?: boolean;
  };
  annotationTypePlural?: 'features'; upsertAnnotation?: FeatureSubmitProps['upsertFeature']; renderLocations?: boolean;
};
type FeatureFieldProps = FeatureEditorDialogProps & InjectedFormProps<FeatureEditorValues, FeatureEditorDialogProps, FeatureValidationError>;
type JsonEditorProps = {
  label: string; value: unknown; onChange: (value: Record<string, unknown>) => void | boolean;
  disabled?: boolean; onError: (invalid: boolean) => void; errorMessage: string; helperText?: string;
};

const managed = new Set(['id', 'name', 'type', 'color', 'forward', 'strand', 'arrowheadType', 'start', 'end', 'locations', 'notes', 'overlapsSelf', 'location', 'locationOperator']);
const extraFields = (values: FeatureEditorValues) => Object.fromEntries(Object.entries(values).filter(([key]) => !managed.has(key)));
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

function MuiField({ input, meta, errorText, ...props }: WrappedFieldProps & TextFieldProps & { errorText: FeatureLabels }) {
  const error = meta.touched && meta.error;
  return <TextField {...input} {...props} value={input.value ?? ''} error={!!error} helperText={error ? errorText[error] || error : props.helperText} />;
}

function JsonEditor({ label, value, onChange, disabled, onError, errorMessage, helperText }: JsonEditorProps) {
  const [text, setText] = useState(() => JSON.stringify(value ?? {}, null, 2));
  const [invalid, setInvalid] = useState(false);
  const serialized = JSON.stringify(value ?? {});
  const lastValue = useRef(serialized);
  useEffect(() => {
    if (lastValue.current !== serialized) {
      lastValue.current = serialized;
      setText(JSON.stringify(value ?? {}, null, 2));
      setInvalid(false);
      onError(false);
    }
  }, [serialized, value, onError]);
  return <TextField label={label} value={text} disabled={disabled} multiline minRows={3} maxRows={12} fullWidth
    error={invalid} helperText={invalid ? errorMessage : helperText}
    onChange={event => {
      const nextText = event.target.value;
      setText(nextText);
      let parsed: unknown;
      try { parsed = JSON.parse(nextText); } catch { setInvalid(true); onError(true); return; }
      if (!isObject(parsed)) { setInvalid(true); onError(true); return; }
      const accepted = onChange(parsed) !== false;
      if (accepted) lastValue.current = JSON.stringify(parsed);
      setInvalid(!accepted); onError(!accepted);
    }} />;
}

function NotesEditor({ notes, change, disabled, labels, onJsonError }: { notes: FeatureEditorValues['notes']; change: FeatureFieldProps['change']; disabled: boolean; labels: FeatureLabels; onJsonError: (invalid: boolean) => void }) {
  const stringNotes = (value: unknown): value is Record<string, string[]> => isObject(value) && Object.values(value).every(values => Array.isArray(values) && values.every(item => typeof item === 'string'));
  const raw = !stringNotes(notes);
  if (raw) return <JsonEditor label={labels.rawNotes} value={notes} onChange={next => change('notes', next)}
    disabled={disabled} onError={onJsonError} errorMessage={labels.invalidJson} />;
  return <Stack spacing={1.5}>
    {Object.entries(notes).map(([key, values], keyIndex) => <Box key={key} sx={{ borderLeft: 2, borderColor: 'divider', pl: 1.5 }}>
      <Stack direction="row" spacing={1} alignItems="flex-start">
        <TextField label={`${labels.key} ${keyIndex + 1}`} defaultValue={key} disabled={disabled} size="small" fullWidth
          onBlur={event => {
            const newKey = event.target.value.replace(/ /g, '_').replace(/\n/g, '') || 'note';
            if (newKey === key) return;
            const next = { ...notes }; delete next[key];
            next[newKey] = [...(next[newKey] || []), ...values]; change('notes', next);
          }} />
        <Button disabled={disabled} sx={{ flexShrink: 0, whiteSpace: 'nowrap' }} aria-label={`${labels.remove} ${labels.key} ${keyIndex + 1}`} onClick={() => {
          const next = { ...notes }; delete next[key]; change('notes', next);
        }}>{labels.remove}</Button>
      </Stack>
      {values.map((value, index) => <Stack key={index} direction="row" spacing={1} sx={{ mt: 1 }}>
        <TextField label={`${key} ${labels.value} ${index + 1}`} value={value} disabled={disabled} multiline fullWidth size="small"
          onChange={event => change('notes', { ...notes, [key]: values.map((old, i) => i === index ? event.target.value : old) })} />
        <Button disabled={disabled} sx={{ flexShrink: 0, whiteSpace: 'nowrap' }} aria-label={`${labels.remove} ${key} ${labels.value} ${index + 1}`}
          onClick={() => change('notes', { ...notes, [key]: values.filter((_, i) => i !== index) })}>{labels.remove}</Button>
      </Stack>)}
      <Button disabled={disabled} size="small" onClick={() => change('notes', { ...notes, [key]: [...values, ''] })}>{labels.addValue}</Button>
    </Box>)}
    <Button disabled={disabled} sx={{ alignSelf: 'flex-start' }} onClick={() => change('notes', { ...notes, note: [...(notes.note || []), ''] })}>{labels.addNote}</Button>
  </Stack>;
}

export function FeatureEditorFields(props: FeatureFieldProps) {
  const { t } = useTranslation('ui');
  const labels = t<string, { returnObjects: true }, FeatureLabels>('ui:featureEditor', { returnObjects: true });
  const {
    initialValues, sequenceData = {}, readOnly, change, handleSubmit, submitting, error,
    allowMultipleFeatureDirections, hideModal, dialogProps = {}, open = true,
  } = props;
  const values: FeatureEditorValues = useSelector(getFormValues(FEATURE_FORM)) || initialValues;
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [jsonErrors, setJsonErrors] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const strandIntent = useRef<-1 | 1 | undefined>(undefined);
  const disabled = !!readOnly || saving || submitting;
  const notes = values.notes ?? {};
  const locations = values.locations || [];
  const joined = locations.length > 0;
  const isProtein = !!sequenceData.isProtein;
  const length = featureLength(values, sequenceData);
  const colors: Record<string, string> = getFeatureToColorMap({ includeHidden: true });
  const extras = useMemo(() => extraFields(values), [values]);
  const close = () => { if (!savingRef.current) hideModal?.(); };
  const hasJsonErrors = Object.values(jsonErrors).some(Boolean);
  const save = handleSubmit(async data => {
    if (savingRef.current || readOnly || hasJsonErrors) return;
    savingRef.current = true; setSaving(true); setSaveMessage(null);
    try {
      const result = await submitFeature(data, { ...props, upsertFeature: annotation => strandIntent.current === undefined
        ? props.upsertFeature(annotation) : props.upsertFeature(annotation, { strandIntent: strandIntent.current }) });
      if (!result.saved) setSaveMessage(labels.veto);
    } catch (cause) {
      // Keep the dialog and inputs available when a real callback fails.
      throw new SubmissionError({ _error: errorDisplayMessage(cause) || labels.failed });
    } finally { savingRef.current = false; setSaving(false); }
  });
  const coord = (name: string, label: string, edge: FeatureCoordinateEdge) => <Field name={name} component={MuiField} label={label} type="number"
    errorText={labels} disabled={disabled} size="small" sx={{ width: '14ch', maxWidth: '100%' }}
    format={(value: number | '' | null | undefined) => formatFeatureCoordinate(value, edge, isProtein)}
    parse={(value: string) => parseFeatureCoordinate(value, edge, isProtein)}
    inputProps={{ style: { textAlign: 'right' }, min: 1, max: isProtein ? Math.ceil(featureSequenceLength(sequenceData) / 3) : featureSequenceLength(sequenceData), step: 1 }} />;
  const firstQualifier = (key: string) => {
    const qualifier: unknown = notes[key];
    const first: unknown = typeof qualifier === 'string' ? qualifier[0]
      : Array.isArray(qualifier) ? qualifier[0] : isObject(qualifier) ? qualifier['0'] : undefined;
    return typeof first === 'string' ? first : '';
  };
  // Blueprint-only modal options are deliberately not forwarded to MUI Dialog.
  const { title, isOpen, onClose, width, height, isDraggable, canOutsideClickClose, canEscapeKeyClose,
    isCloseButtonShown, ...muiDialogProps } = dialogProps;
  return <WorkbenchDialog {...muiDialogProps} open={isOpen ?? open}
    title={title || (initialValues.id != null ? labels.titleEdit : labels.titleNew)}
    onClose={close} closeDisabled={saving} hideCloseButton={isCloseButtonShown === false}
    disableEscapeKeyDown={saving || canEscapeKeyClose === false} maxWidth={muiDialogProps.maxWidth || 'md'}
    actions={<>
      {!readOnly && <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>{labels.draft}</Typography>}
      <Button onClick={close} disabled={saving}>{readOnly ? labels.close : labels.cancel}</Button>
      {!readOnly && <Button variant="contained" disabled={disabled || hasJsonErrors} onClick={save}>{labels.save}</Button>}
    </>}>
    <Box component="form" onSubmit={save} noValidate>
      <Stack spacing={2.25}>
        {typeof readOnly === 'string' && <Alert severity="info">{readOnly}</Alert>}
        {(error || saveMessage) && <Alert severity="error">{String(error || saveMessage)}</Alert>}
        <Field name="name" component={MuiField} errorText={labels} label={labels.name} disabled={disabled} fullWidth autoFocus size="small" />
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
          <Autocomplete freeSolo options={getFeatureTypes()} value={values.type || ''} disabled={disabled} sx={{ flex: 1 }}
            onInputChange={(_, type, reason) => { if (reason === 'input' || reason === 'clear') change('type', type); }}
            onChange={(_, type) => change('type', type || '')}
            renderInput={params => <TextField {...params} label={labels.type} size="small" error={props.submitFailed && !values.type} helperText={props.submitFailed && !values.type ? labels.required : undefined} />}
            renderOption={({ key, ...optionProps }, option) => <Box component="li" key={key} {...optionProps}><Box sx={{ width: 14, height: 14, bgcolor: colors[option], mr: 1 }} />{option}</Box>} />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1 }}>
            <Box aria-hidden sx={{ flexShrink: 0, width: 24, height: 24, bgcolor: values.color || colors[values.type || ''], border: 1, borderColor: 'divider' }} />
            <Field name="color" component={MuiField} errorText={labels} label={labels.color} disabled={disabled} size="small" fullWidth helperText={colors[values.type || ''] || ' '}/>
          </Box>
        </Stack>
        {!isProtein && <TextField select label={labels.direction} value={values.strand === 0 ? 'UNSTRANDED' : allowMultipleFeatureDirections || initialValues.arrowheadType === 'NONE' ? values.arrowheadType : values.forward ? 'TOP' : 'BOTTOM'}
          disabled={disabled} size="small" onChange={event => {
            const direction = event.target.value;
            strandIntent.current = direction === 'UNSTRANDED' ? undefined : direction === 'BOTTOM' ? -1 : 1;
            change('strand', direction === 'UNSTRANDED' ? 0 : direction === 'BOTTOM' ? -1 : 1);
            change('arrowheadType', direction === 'UNSTRANDED' ? 'NONE' : direction);
            change('forward', direction === 'UNSTRANDED' ? undefined : direction !== 'BOTTOM');
            if (locations.length) change('locations', locations.map(part => ({ ...part, strand: direction === 'UNSTRANDED' ? 0 : direction === 'BOTTOM' ? -1 : 1 })));
          }}>
          <MenuItem value="TOP">{labels.positive}</MenuItem><MenuItem value="BOTTOM">{labels.negative}</MenuItem>
          <MenuItem value="UNSTRANDED">{labels.unstranded}</MenuItem>
          {(allowMultipleFeatureDirections || initialValues.arrowheadType === 'NONE') && <MenuItem value="NONE">{labels.none}</MenuItem>}
        </TextField>}
        <Divider />
        <Typography variant="subtitle2">{labels.positions}</Typography>
        <Typography variant="body2" color="text.secondary">{isProtein ? labels.proteinCoordinates : labels.coordinates}</Typography>
        {!joined && <Stack direction="row" spacing={1.5} useFlexGap flexWrap="wrap">{coord('start', labels.start, 'start')}{coord('end', labels.end, 'end')}</Stack>}
        {locations.length > 0 && <Stack spacing={1} aria-label={labels.spans}>
          {locations.map((location, index) => <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" key={index} alignItems="flex-start">
            {location.boundary || location.position !== undefined ? coord(`locations[${index}].position`, `${labels.start} ${index + 1}`, 'position') : <>
              {coord(`locations[${index}].start`, `${labels.start} ${index + 1}`, 'start')}
              {coord(`locations[${index}].end`, `${labels.end} ${index + 1}`, 'end')}
            </>}
            <Button disabled={disabled} sx={{ flexShrink: 0, whiteSpace: 'nowrap' }} aria-label={`${labels.remove} ${labels.spans} ${index + 1}`} onClick={() => {
              const remaining = locations.filter((_, i) => i !== index);
              if (remaining.length === 1) { change('start', remaining[0].start); change('end', remaining[0].end); }
              change('locations', remaining);
            }}>{labels.remove}</Button>
          </Stack>)}
        </Stack>}
        {!isProtein && <Button disabled={disabled} sx={{ alignSelf: 'flex-start' }} onClick={() => {
          // Keep real locations intact; newly added coordinates remain explicit and validated.
          const current: FeatureFormRange[] = locations.length ? locations : [{ start: values.start, end: values.end }];
          const context = { length: featureSequenceLength(sequenceData), circular: !!sequenceData.circular };
          const last = current[current.length - 1];
          const end = last.position ?? fromDisplay({ start: last.start, end: last.end }, context).end;
          const nextSpan = { start: Number(end) % context.length, end: Number(end) % context.length + 1 };
          const nextStart = toDisplay(nextSpan, context).start;
          change('locations', [...current, { start: nextStart, end: nextStart }]);
        }}>{labels.addSpan}</Button>}
        <Typography variant="body2" color="text.secondary">{labels.length}: {length ?? '—'} {isProtein ? 'nt' : 'bp'}</Typography>
        <Divider />
        <Typography variant="subtitle2">{labels.notes}</Typography>
        <NotesEditor notes={notes} change={change} disabled={disabled} labels={labels}
          onJsonError={invalid => setJsonErrors(old => old.notes === invalid ? old : { ...old, notes: invalid })} />
        <Accordion disableGutters defaultExpanded={initialValues.type === 'CDS'} elevation={0} sx={{ border: 1, borderColor: 'divider', '&:before': { display: 'none' } }}>
          <AccordionSummary expandIcon={<ExpandMoreIcon />}><Typography variant="subtitle2">{labels.translation}</Typography></AccordionSummary>
          <AccordionDetails><Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">{labels.translationHint}</Typography>
            {['codon_start', 'transl_table', 'translation'].map((key, index) => <TextField key={key}
              label={[labels.codon, labels.table, labels.translationValue][index]} value={firstQualifier(key)}
              disabled={disabled || !isObject(notes)} multiline={key === 'translation'} size="small"
              sx={key === 'translation' ? { width: '100%' } : { width: '22ch', maxWidth: '100%' }}
              inputProps={{ style: { textAlign: key === 'translation' ? 'left' : 'right' } }}
              onChange={event => change('notes', setFirstQualifier(notes, key, event.target.value))} />)}
          </Stack></AccordionDetails>
        </Accordion>
        <Accordion disableGutters defaultExpanded={!!props.advancedDefaultOpen} elevation={0} sx={{ border: 1, borderColor: 'divider', '&:before': { display: 'none' } }}>
          <AccordionSummary expandIcon={<ExpandMoreIcon />}><Typography variant="subtitle2">{labels.advanced}</Typography></AccordionSummary>
          <AccordionDetails><Stack spacing={1.5}>
            <FormControlLabel label={labels.overlaps} control={<Checkbox checked={!!values.overlapsSelf} disabled={disabled}
              onChange={event => change('overlapsSelf', event.target.checked)} />} />
            <JsonEditor label={labels.extra} value={extras} disabled={disabled} helperText={labels.extraHint} errorMessage={labels.invalidJson}
              onError={invalid => setJsonErrors(old => old.extra === invalid ? old : { ...old, extra: invalid })}
              onChange={next => {
                if (Object.keys(next).some(key => managed.has(key))) return false;
                for (const key of new Set([...Object.keys(extras), ...Object.keys(next)])) change(key, next[key]);
              }} />
          </Stack></AccordionDetails>
        </Accordion>
      </Stack>
    </Box>
  </WorkbenchDialog>;
}

export const FeatureEditorReduxForm = reduxForm<FeatureEditorValues, FeatureEditorDialogProps, FeatureValidationError>({ form: FEATURE_FORM, validate: validateFeature })(FeatureEditorFields);

export function FeatureEditorDialogContent(props: FeatureEditorDialogProps) {
  const { t } = useTranslation('ui');
  const initial = useMemo(() => {
    try { return { values: featureInitialValues(props.initialValues, props.sequenceData) }; }
    catch (error) { if (error instanceof CoordinateError && error.code.startsWith('COORDINATE_')) return { error }; throw error; }
  }, [props.initialValues, props.sequenceData]);
  if (initial.error) return <WorkbenchDialog title={t('ui:featureEditor.positions')} onClose={props.hideModal}
    actions={<Button onClick={props.hideModal}>{t('ui:featureEditor.cancel')}</Button>}>
    <Alert severity="error">{errorDisplayMessage(initial.error)}</Alert>
  </WorkbenchDialog>;
  return <FeatureEditorReduxForm {...props} initialValues={initial.values}
    annotationTypePlural="features" upsertAnnotation={props.upsertFeature} renderLocations={!props.sequenceData?.isProtein} />;
}
