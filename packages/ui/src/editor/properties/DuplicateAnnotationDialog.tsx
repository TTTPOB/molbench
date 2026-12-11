import React, { useMemo, useState } from 'react';
import { Alert, Button, Checkbox, FormControlLabel, Stack, Typography } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import type { Annotation } from '@molbench/protocol/schema';
import WorkbenchDialog from '../../components/dialogs/WorkbenchDialog';
import PropertyTable, { type PropertyTableColumn, type PropertyTableProps } from './PropertyTable';
import { annotationPropertyId, annotationPropertyName, duplicateAnnotations, type DuplicateAnnotationOptions } from './annotationPropertyData';

interface DuplicateAnnotationDialogProps {
  records: readonly Annotation[];
  columns: readonly PropertyTableColumn<Annotation>[];
  onRemove: (chosen: readonly Annotation[]) => Promise<boolean>;
  onClose: () => void;
  busy: boolean;
  error: string;
  identity?: Parameters<typeof duplicateAnnotations>[2];
}

/** The table remains the only owner of the candidate selection; the original first annotation is retained. */
export default function DuplicateAnnotationDialog({ records, columns, onRemove, onClose, busy, error, identity }: DuplicateAnnotationDialogProps) {
  const { t } = useTranslation();
  const [options, setOptions] = useState<DuplicateAnnotationOptions>({ ignoreName: false, ignoreLocation: false, ignoreStrand: false });
  const duplicates = useMemo(() => duplicateAnnotations(records, options, identity), [records, options, identity]);
  const initialSelection = useMemo(() => {
    const selection: NonNullable<PropertyTableProps<Annotation>['initialSelection']> = {};
    for (const annotation of duplicates) selection[annotationPropertyId(annotation)] = true;
    return selection;
  }, [duplicates]);
  return <WorkbenchDialog title={t('ove:removeDuplicates')} onClose={onClose} closeDisabled={busy} maxWidth="lg"
    contentSx={{ height: 480, maxHeight: '65dvh', display: 'flex', flexDirection: 'column' }} actions={<Button disabled={busy} onClick={onClose}>{t('ui:cancel')}</Button>}>
    <Typography variant="body2">{t('ove:ignoreTheseFieldsWhileFindingDuplicates')}</Typography>
    <Stack direction="row" flexWrap="wrap">
      <FormControlLabel label={t('ove:name')} control={<Checkbox checked={options.ignoreName} disabled={busy} onChange={(_, ignoreName) => setOptions(value => ({ ...value, ignoreName }))} />} />
      <FormControlLabel label={t('ove:strand')} control={<Checkbox checked={options.ignoreStrand} disabled={busy} onChange={(_, ignoreStrand) => setOptions(value => ({ ...value, ignoreStrand }))} />} />
      <FormControlLabel label={t('ove:startAndEnd')} control={<Checkbox checked={options.ignoreLocation} disabled={busy} onChange={(_, ignoreLocation) => setOptions(value => ({ ...value, ignoreLocation }))} />} />
    </Stack>
    {error && <Alert severity="error">{error}</Alert>}
    {duplicates.length ? <PropertyTable key={JSON.stringify(options)} label={t('ove:removeDuplicates')} records={duplicates} columns={columns}
      getRowId={annotationPropertyId} rowLabel={annotationPropertyName} initialSelection={initialSelection}
      selectionActions={chosen => <Button variant="contained" color="error" disabled={busy || !chosen.length} onClick={async () => { if (await onRemove(chosen)) onClose(); }}>{t('ove:delete')}</Button>} />
      : <Typography sx={{ py: 2 }}>{t('ove:noDuplicatesFound')}</Typography>}
  </WorkbenchDialog>;
}
