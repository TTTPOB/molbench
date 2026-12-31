import { t } from '@molbench/i18n';
import type { EditorSource } from '@molbench/core/editor/viewTypes';
import type { EditorAccess } from '../components/WorkbenchViewContext';
import type { EditorAnnotationTarget } from './annotationHit';

export function annotationCreationReason(collection: 'features' | 'primers', source: EditorSource, access: EditorAccess, hasPrimerEdit: boolean): string | false {
  if (access.annotationBlock) return t(access.annotationBlock);
  if (collection === 'primers') {
    if (source.molecule.isProtein) return t('collab:sequenceToolCommands.dnaRequired');
    if (!hasPrimerEdit) return t('ove:sequenceReadOnly');
  }
  return false;
}

/** Menus, double clicks and table actions must address the same stored object. */
export function annotationEditKind(source: EditorSource, hit: EditorAnnotationTarget, hasPrimerEdit: boolean) {
  if (!hit.stored || hit.molecule !== source.molecule || hit.ref.sequenceId !== source.sequenceId || hit.ref.id !== hit.annotation.id) return null;
  if (hit.ref.collection === 'features') return 'feature';
  if (hit.ref.collection === 'primers' && hasPrimerEdit) return 'primer';
  return null;
}
