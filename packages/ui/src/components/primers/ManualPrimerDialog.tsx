import { useTranslation } from '@molbench/i18n';
import React from 'react';
import WorkbenchDialog from '../dialogs/WorkbenchDialog';
import { ManualPrimerDialogContent } from './ManualPrimerDialogContent.tsx';

export { ManualPrimerDialogContent } from './ManualPrimerDialogContent.tsx';
export { default as PrimerBindingPreview } from './PrimerBindingPreview.tsx';

// The native editor wrapper supplies canonical template and oligo annotations.
export default function ManualPrimerDialog(props: Omit<React.ComponentProps<typeof ManualPrimerDialogContent>, 'onSavingChange'> & { dialogProps?: { title?: string } }) {
  const { t } = useTranslation('ui');
  const [saving, setSaving] = React.useState(false);
  const nativeTitle = props.dialogProps?.title || (props.initialValues?.id ? t('ui:edit_primer') : t('ui:new_primer'));
  const title = nativeTitle === 'New Primer' ? t('ui:new_primer') : nativeTitle === 'Edit Primer' ? t('ui:edit_primer_574') : nativeTitle;
  return <WorkbenchDialog title={title} maxWidth="md" onClose={props.hideModal} closeDisabled={saving} contentSx={{ p: 0, overflow: 'hidden' }} PaperProps={{ sx: { width: 900, maxHeight: 'calc(100dvh - 48px)' } }}>
      <ManualPrimerDialogContent {...props} onSavingChange={setSaving} />
  </WorkbenchDialog>;
}
