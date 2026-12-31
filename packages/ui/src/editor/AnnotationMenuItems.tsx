import { MenuItem } from '@mui/material';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import type { EditorAnnotationTarget } from './annotationHit';
import type { Snapshot, useAnnotationEditor } from './useAnnotationEditor';
import { AnnotationCopyItems } from './AnnotationCopyItems';

interface Props {
  target: EditorAnnotationTarget;
  source: Snapshot;
  editor: ReturnType<typeof useAnnotationEditor>;
  close: () => void;
  reportError: (message: string) => void;
  onSelect?: () => void;
}

export function ReadonlyAnnotationMenuItems({ target, close, reportError, onSelect }: Omit<Props, 'editor' | 'source'>) {
  const { t } = useTranslation();
  return <>
    <AnnotationCopyItems target={target} close={close} reportError={reportError} />
    {onSelect && target.location && <MenuItem onClick={() => { close(); onSelect(); }}>{t('ui:objectMenu.selectRegion')}</MenuItem>}
  </>;
}

/** The same object actions precede any table-specific cell and column actions. */
export function AnnotationMenuItems({ target, source, editor, close, reportError, onSelect }: Props) {
  const { t } = useTranslation();
  const kind = editor.editKind(source, target);
  const run = (action: () => void | Promise<unknown>) => async () => {
    close();
    try { await action(); }
    catch (cause) { reportError(errorDisplayMessage(cause)); }
  };
  return <>
    <ReadonlyAnnotationMenuItems target={target} close={close} reportError={reportError}
      onSelect={onSelect ?? (source.owner ? () => editor.selectAnnotation(source, target, reportError) : undefined)} />
    {kind && <MenuItem onClick={run(() => editor.editAnnotation(target, source))}>{t('ui:edit')}</MenuItem>}
    {kind === 'feature' && <MenuItem onClick={run(() => editor.duplicate(source, target))}>{t('ui:objectMenu.duplicateFeature')}</MenuItem>}
    {editor.canRemove(source, target) && <MenuItem sx={{ color: 'error.main' }} onClick={run(() => editor.removeAnnotations([target], source))}>
      {target.ref.collection === 'primers' ? t('ui:objectMenu.removeBinding') : t('ui:delete')}
    </MenuItem>}
  </>;
}
