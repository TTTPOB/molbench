import { t } from '@molbench/i18n/runtime';
import type { Boundary, Span } from '@molbench/protocol/schema';

export interface CutsiteInput {
  recognitionSiteRange?: Span;
  top?: Boundary | null;
  bottom?: Boundary | null;
  boundary?: Boundary;
}

export function cutsiteLabel(name: string | undefined, site: Pick<CutsiteInput, 'top' | 'boundary'>) {
  const top = site.top ?? site.boundary;
  return top ? t('ove:mapCutsiteLabel', { name, position: top.position }) : name;
}
