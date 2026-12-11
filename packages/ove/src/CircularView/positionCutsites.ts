import type { PaintAnnotation } from './drawAnnotations';

export function positionCutsites(annotation: Pick<PaintAnnotation, 'topSnipPosition' | 'recognitionSiteRange' | 'upstreamTopSnip'>, upstream = false) {
  if (upstream && annotation.upstreamTopSnip != null) {
    return { start: annotation.upstreamTopSnip, end: annotation.upstreamTopSnip };
  }
  if (annotation.topSnipPosition === null) {
    if (!annotation.recognitionSiteRange) throw new Error('A recognition-only cut site requires its recognition interval.');
    return annotation.recognitionSiteRange;
  }
  if (annotation.topSnipPosition === undefined) throw new Error('A cut-site glyph requires its top-strand boundary.');
  return {
    start: annotation.topSnipPosition,
    end: annotation.topSnipPosition
  };
}
