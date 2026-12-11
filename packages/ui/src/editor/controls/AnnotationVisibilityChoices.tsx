import { Autocomplete, Button, Stack, TextField, Typography } from '@mui/material';
import CheckedIcon from '@mui/icons-material/CheckBox';
import CheckBoxOutlineBlank from '@mui/icons-material/CheckBoxOutlineBlank';
import { useTranslation } from '@molbench/i18n';
import type { Annotation } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import { annotationPropertyId, annotationPropertyLocation } from '../properties/annotationPropertyData';

interface Props {
  entries: readonly Annotation[];
  hiddenIds: readonly string[];
  label: string;
  disabled: boolean;
  context?: CoordinateContext;
  onChange: (hiddenIds: readonly string[]) => void;
}

/** Controlled choices only; the host decides whether hiding is a view setting or a document transaction. */
export default function AnnotationVisibilityChoices({ entries, hiddenIds, label, disabled, context, onChange }: Props) {
  const { t } = useTranslation('editorControls');
  const options = entries.filter(annotation => annotation.id != null);
  const ids = options.map(annotationPropertyId);
  const name = (annotation: Annotation) => {
    const value = annotation.name || t('unnamedAnnotation', { id: annotation.id });
    return context && annotation.location ? value + ' (' + annotationPropertyLocation(annotation, context) + ')' : value;
  };
  return <Stack spacing={.5}>
    <Autocomplete multiple disableCloseOnSelect size="small" disabled={disabled || !options.length} options={options}
      value={options.filter(annotation => hiddenIds.includes(annotationPropertyId(annotation)))} getOptionLabel={name}
      getOptionKey={annotationPropertyId} isOptionEqualToValue={(left, right) => annotationPropertyId(left) === annotationPropertyId(right)}
      onChange={(_, selected) => onChange([...hiddenIds.filter(id => !ids.includes(id)), ...selected.map(annotationPropertyId)])}
      clearText={t('showAll')} openText={t('openChoices')} closeText={t('closeChoices')} noOptionsText={t('noMatches')}
      renderTags={selected => <Typography variant="caption" sx={{ pl: .5 }}>{t('hiddenCount', { count: selected.length })}</Typography>}
      renderOption={(props, option, { selected }) => <li {...props} key={annotationPropertyId(option)}>{selected ? <CheckedIcon fontSize="small" color="primary" sx={{ mr: .5 }} /> : <CheckBoxOutlineBlank fontSize="small" sx={{ mr: .5 }} />}{name(option)}</li>}
      renderInput={params => <TextField {...params} label={label} />} />
    <Stack direction="row" spacing={.5}>
      <Button size="small" disabled={disabled || !options.length} onClick={() => onChange([...new Set([...hiddenIds, ...ids])])}>{t('hideAll')}</Button>
      <Button size="small" disabled={disabled || !hiddenIds.length} onClick={() => onChange([])}>{t('showAll')}</Button>
    </Stack>
  </Stack>;
}
