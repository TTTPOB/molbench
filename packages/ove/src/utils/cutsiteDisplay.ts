import { formatRecognitionInterval, formatCutBoundaries, formatCutsiteCoordinates, formatCutsiteListPosition } from '@molbench/core/editor/cutsiteDisplay';

import type { AnnotationTitleInput } from './getAnnotationNameAndStartStopString';
type CutsiteInput = Pick<AnnotationTitleInput, 'recognitionSiteRange' | 'topSnipPosition' | 'bottomSnipPosition'>;

// The native painter's inclusive base range is adapted only at this boundary.
const displaySite=(site?: CutsiteInput)=>({recognition:site?.recognitionSiteRange?{start:site.recognitionSiteRange.start+1,end:site.recognitionSiteRange.end+1}:undefined,top:site?.topSnipPosition,bottom:site?.bottomSnipPosition});
export const cutsiteRecognitionText=(site?: CutsiteInput)=>formatRecognitionInterval(displaySite(site));
export const cutsiteCutText=(site?: CutsiteInput)=>formatCutBoundaries(displaySite(site));
export const cutsiteCoordinates=(site?: CutsiteInput)=>formatCutsiteCoordinates(displaySite(site));
export const cutsiteListPosition=(site?: CutsiteInput)=>formatCutsiteListPosition(displaySite(site));
