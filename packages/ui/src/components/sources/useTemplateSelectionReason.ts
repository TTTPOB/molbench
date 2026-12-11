import { useTranslation } from '@molbench/i18n';
import { useEditorSelection } from '../../editor/useEditorSelection';

/**
 * Why the current editor selection cannot be taken as a range of this template, or undefined when it can.
 * `singleRange` additionally requires exactly one contiguous range.
 */
export function useTemplateSelectionReason(sequenceId: number, singleRange: boolean, allowBoundary = false): string | undefined {
  const { t } = useTranslation('ui');
  const state = useEditorSelection(selection => {
    const hasSelection = Boolean(selection?.location?.parts.length || (allowBoundary && selection?.boundary != null));
    if (!hasSelection) return 'none';
    if (selection?.sequenceId !== sequenceId) return 'otherMaterial';
    if (singleRange && selection.location && selection.location.parts.length !== 1) return 'notSingleRange';
    return 'ready';
  });
  return state === 'ready' ? undefined : t('ui:templateSelection.' + state);
}
