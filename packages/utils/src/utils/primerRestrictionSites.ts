import type { MatcherEnzyme } from './cutSequenceByRestrictionEnzyme.ts';
import { fromOve, toDisplay } from './coordinates.ts';
import { calculateEnzymeSites } from '@molbench/utils/enzymeCatalog';
import { t } from '@molbench/i18n/runtime';

/** Human-readable facts for the selectable enzyme chip and click-through paint. */
export function primerRestrictionSiteTitle(site: ReturnType<typeof getPrimerRestrictionSites>[number]) {
  const summary = t('ui:enzyme_site_summary', { name: site.name, start: toDisplay(site.location.parts[0].span, site.coordinateContext).start, end: toDisplay(site.location.parts[0].span, site.coordinateContext).end, direction: t(site.forward ? 'ui:enzyme_direction_forward' : 'ui:enzyme_direction_reverse') });
  if (!site.cuts.length) return summary + ' · ' + t('ui:enzyme_cut_unknown');
  const pairs = ['downstream', 'upstream'].flatMap(side => {
    const oligo = site.cuts.find(cut => cut.side === side && cut.strand === 'oligo');
    const complement = site.cuts.find(cut => cut.side === side && cut.strand === 'complement');
    if (!oligo || !complement) return [];
    const end = oligo.offset === complement.offset ? t('ui:enzyme_cut_blunt') : t('ui:enzyme_cut_sticky', { length: Math.abs(oligo.offset - complement.offset) });
    return [t('ui:enzyme_cut_pair', { top: oligo.offset, bottom: complement.offset, end, outside: oligo.offset < 0 || oligo.offset > site.coordinateContext.length || complement.offset < 0 || complement.offset > site.coordinateContext.length ? t('ui:enzyme_cut_outside') : '' })];
  });
  return t('ui:enzyme_cut_boundaries', { summary, pairs: pairs.join('; ') });
}

/**
 * Compute a display-only layer on the complete physical oligo (5′→3′).
 * Recognition is a canonical Location; cut offsets may extend beyond the physical oligo.
 * Enzyme names come from the existing selectable enzyme catalog, not all enzymes.
 * Matching, ambiguity support, orientation and cleavage reuse the OVE mature matcher.
 */
export function getPrimerRestrictionSites(sequence: string, enzymeNames: readonly string[] = [], enzymesByName: Readonly<Record<string, MatcherEnzyme>>) {
  if (!sequence || !enzymeNames.length) return [];
  const enzymes = [...new Set(enzymeNames)].map(name => {
    const enzyme = enzymesByName[name.toLowerCase()];
    if (!enzyme) throw Object.assign(new Error(t('ui:inputErrors.unknownEnzyme', { name })), { code: "UNKNOWN_RESTRICTION_ENZYME" });
    // Each selected canonical name remains its own enzyme, even for isoschizomers.
    return { ...enzyme, name };
  });
  // The mature digest matcher omits hits whose cuts do not fit a linear molecule.
  // Padding allows it to calculate those cuts without losing the recognition site.
  // Only recognition ranges fully inside the actual oligo are retained below.
  const padding = Math.max(...enzymes.flatMap(enzyme => [enzyme.site.length,
    Math.abs(enzyme.topSnipOffset ?? 0), Math.abs(enzyme.bottomSnipOffset ?? 0),
    Math.abs(enzyme.usForward || 0), Math.abs(enzyme.usReverse || 0)])) + 1;
  const flank = 'N'.repeat(padding);
  const hits = calculateEnzymeSites(flank + sequence + flank, false, enzymes);
  return Object.values(hits).flatMap(sites => sites.flatMap(site => {
    const start = site.recognitionSiteRange.start - padding;
    const end = site.recognitionSiteRange.end - padding;
    if (start < 0 || end >= sequence.length) return [];
    const cuts = ([
      ['oligo', 'downstream', site.topSnipPosition],
      ['complement', 'downstream', site.bottomSnipPosition],
      ['oligo', 'upstream', site.upstreamTopSnip],
      ['complement', 'upstream', site.upstreamBottomSnip],
    ] as const).flatMap(([strand, side, position]) => {
      if (typeof position !== 'number' || !Number.isInteger(position)) return [];
      return [{ strand, side, offset: position - padding }];
    });
    return [{ name: site.name, forward: site.forward, location: { operator: 'join', parts: [{ span: fromOve({ start, end }, { length: sequence.length, circular: false }), strand: site.forward ? 1 : -1 }] }, coordinateContext: { length: sequence.length, circular: false }, cuts }];
  }));
}
