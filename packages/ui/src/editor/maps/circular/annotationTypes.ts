import { t } from '@molbench/i18n/runtime';

export type AnnotationType = 'feature' | 'part' | 'primer' | 'orf' | 'warning' | 'assemblyPiece' | 'lineageAnnotation' | 'cutsite';


export function getAnnotationLabel(plural: string) {
  return t(`ove:annotationTypes.${plural.slice(0, -1)}`);
}
