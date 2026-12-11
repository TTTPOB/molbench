import type { IntervalSearch, PrimerLayer } from './types.ts';

export default function getYOffset(iTree: IntervalSearch<PrimerLayer>, start: number, end: number) {
  //get all potentially overlapping annotations

  const potentiallyOverlappingAnnotations = iTree.search(start, end);
  //we don't want to render the new annotation on top of any of these potentially overlapping annotations
  const potentialPositionsForNewAnnotation =
    potentiallyOverlappingAnnotations.map(() => true);
  potentiallyOverlappingAnnotations.forEach(function (otherAnnotation) {
    potentialPositionsForNewAnnotation[otherAnnotation.yOffset] = false;
  });
  //get first occurence of empty yOffset
  const yOffset = potentialPositionsForNewAnnotation.indexOf(true);
  //if there are no empty slots, make a new slot
  return yOffset > -1 ? yOffset : potentialPositionsForNewAnnotation.length;
}
