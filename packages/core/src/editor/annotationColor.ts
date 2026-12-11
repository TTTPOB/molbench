import { getFeatureToColorMap } from '@molbench/utils/annotatedSequence';
import type { Annotation } from '@molbench/protocol/schema';

const featureColors: Record<string, string> = getFeatureToColorMap({ includeHidden: true });

/** One default colour per annotation type for every view; an explicit annotation colour always wins. */
export function annotationColor(annotation: Pick<Annotation, 'color' | 'type'>): string {
  return annotation.color ?? featureColors[annotation.type ?? 'misc_feature'] ?? featureColors.misc_feature;
}
