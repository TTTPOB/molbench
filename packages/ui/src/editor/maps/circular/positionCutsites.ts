import type { CutsiteInput } from './cutsiteDisplay.ts';
import { boundaryAngle } from './getRangeAnglesSpecial.ts';

export function positionCutsites(site: CutsiteInput, length: number) {
  const start = site.top?.position ?? site.boundary?.position ?? site.recognitionSiteRange?.start;
  if (start === undefined) throw new Error('A cut site requires a boundary or a recognition interval.');
  return boundaryAngle(start, length);
}
