import { t } from '@molbench/i18n/runtime';
import { enzymeDisplayPresets } from '@molbench/utils/enzymeDisplayFilter';
import type { CanonicalCutsite } from './cutsites.ts';

export type CutsiteLabelGroup = { site: CanonicalCutsite; members: readonly CanonicalCutsite[] };

/** Display-only grouping, scoped to one molecule after enzyme visibility filtering. */
export function mergeCutsiteLabels(sites: readonly CanonicalCutsite[], preferredEnzymes: readonly string[] = []): CutsiteLabelGroup[] {
  const groups: CanonicalCutsite[][] = [], byGeometry = new Map<string, CanonicalCutsite[]>();
  for (const site of sites) {
    // Unknown cleavage is not evidence of identical cleavage.
    const key = site.enzyme.cutKnown === false || !site.top || !site.bottom ? null : JSON.stringify([
      [site.recognition.parts[0].span.start, site.recognition.parts[0].span.end, site.recognition.parts[0].strand],
      site.top.position, site.bottom.position, site.upstreamTop?.position ?? null, site.upstreamBottom?.position ?? null,
      site.topBeforeBottom, site.upstreamTopBeforeBottom,
    ]);
    const group = key === null ? undefined : byGeometry.get(key);
    if (group) group.push(site);
    else { const members = [site]; groups.push(members); if (key !== null) byGeometry.set(key, members); }
  }
  return groups.map(members => {
    // Stable ties retain the existing display order. Preferences affect labels, never facts.
    const rank = (site: CanonicalCutsite, names: readonly string[]) => {
      const index = names.findIndex(name => name.toLowerCase() === site.enzyme.name.toLowerCase());
      return index < 0 ? Infinity : index;
    };
    const ordered = [...members].sort((a, b) => rank(a, preferredEnzymes) - rank(b, preferredEnzymes)
      || rank(a, enzymeDisplayPresets.goldenGate.names) - rank(b, enzymeDisplayPresets.goldenGate.names)
      || (b.enzyme.supplierCount ?? 0) - (a.enzyme.supplierCount ?? 0));
    const first = ordered[0];
    const names = [...new Set([first, ...members].map(member => member.enzyme.name))];
    const site = names.length === 1 ? first : { ...first, memberEnzymeNames: names, annotation: { ...first.annotation,
      name: t('ove:isoschizomerLabel', { name: names[0], others: names.slice(1).join(t('ove:isoschizomerSeparator')) }),
    } };
    return { site, members };
  });
}

type DisplayCutsite={recognition?:{start:number;end:number}|null;top?:number|null;bottom?:number|null};
function boundaryPair({top,bottom}:DisplayCutsite){
  if(top==null||!Number.isInteger(top))return null;
  const other=bottom!=null&&Number.isInteger(bottom)?bottom:top;
  return top<=other?{low:top,high:other}:{low:other,high:top};
}
/** Base intervals arrive in human display coordinates; cuts remain inter-base boundaries. */
export function formatRecognitionInterval({recognition}:DisplayCutsite){
  return recognition?t('ove:recognitionInterval',recognition):null;
}
export function formatCutBoundaries(site:DisplayCutsite){
  const pair=boundaryPair(site);
  return !pair?t('ove:cutUnknown'):pair.low===pair.high?t('ove:cutBoundary',{position:pair.low}):t('ove:cutBoundaries',{top:pair.low,bottom:pair.high});
}
export function formatCutsiteCoordinates(site:DisplayCutsite){
  return [formatRecognitionInterval(site),formatCutBoundaries(site)].filter(Boolean).join(' · ');
}
export function formatCutsiteListPosition(site:DisplayCutsite){
  const pair=boundaryPair(site);
  return pair?pair.low===pair.high?String(pair.low):pair.low+' - '+pair.high:formatRecognitionInterval(site)??t('ove:cutUnknown');
}
