import { t } from '@molbench/i18n/runtime';
import { toDisplay } from '@molbench/protocol/coordinates';
import type { Annotation, Span } from '@molbench/protocol/schema';
import { getAnnotationLabel } from './annotationTypes.ts';

type TitleInput = Pick<Annotation, 'name' | 'type' | 'annotationTypePlural'> & {
  span: Span;
  message?: string;
  overlapsSelf?: boolean;
  primerQuery?: boolean;
};

export default function getAnnotationNameAndStartStopString(annotation: TitleInput, length: number, isProtein = false) {
  const { name, type, annotationTypePlural, message, overlapsSelf, primerQuery } = annotation;
  const category = annotationTypePlural
    ? getAnnotationLabel(annotationTypePlural) + (annotationTypePlural === 'features' ? ` (${type})` : '') : '';
  const interactionInstructions = primerQuery ? '\n' + t('ove:temporaryQuery')
    : '\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' + t('ove:annotationInteractions') + '\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n'
      + t('ove:annotationEditInteractions');
  const { start, end } = toDisplay(annotation.span, { length, circular: true });
  const coordinates = `${t('ove:start')}: ${isProtein ? (start + 2) / 3 : start} ${t('ove:end')}: ${isProtein ? end / 3 : end}`;
  return ` ${category ? category + ' -' : ''} ${name || ''} - ${coordinates} ${overlapsSelf ? t('ove:annotationOverlapsSelf') : ''}${message ? '\n' + message : ''}${interactionInstructions}`;
}
