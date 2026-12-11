import { t } from '@molbench/i18n';

// File menus and document context menus share the same UI availability gate.
export function fileActionReason({ busy = false, hasDraft = false, noDocument = false }: { busy?: boolean; hasDraft?: boolean; noDocument?: boolean }) {
  return busy ? t('collab:workbenchContext.busy') : hasDraft ? t('collab:projectFiles.resolveDraft') : noDocument ? t('collab:documentSessions.noDocument') : '';
}
