import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { useEnzymeCatalog } from "../../providers/EnzymeCatalogContext";
import { primerRestrictionSiteTitle } from '@molbench/utils/primerRestrictionSites';
import LoadingState from '../LoadingState';
import usePrimerOligoSites from './usePrimerOligoSites';
import type { PrimerRestrictionSite } from './primerRestrictionTasks.ts';

interface Props { containerRef: React.RefObject<HTMLElement | SVGElement>; primer: string; restrictionEnzymes?: string[]; restrictionSites?: readonly PrimerRestrictionSite[]; primerStrand?: number; layoutKey?: unknown }
type Glyph = { left: number; right: number; top: number; bottom: number; width: number };
type Mark = { key: string; name: string; color: string };
type CutMark = Mark & { title: string; oligo: number; complement: number; d: string; rails?: { left: number; right: number; top: number } | null };
type Paint = {
  bases: (Mark & { index: number; x: number; y: number; width: number })[];
  steps: CutMark[];
  outside: (Mark & { title: string; x: number; y: number; atLeft: boolean; text: string })[];
};

const colors = ['#087E8B', '#B55B12', '#7755A2', '#227044', '#AA4266'];
export const primerRestrictionColor = (index: number) => colors[index % colors.length];
const noEnzymes: string[] = [];
const noSites: readonly PrimerRestrictionSite[] = [];

/** The native primer strip reserves 16px above its letters for these cut rails. */
export default function PrimerRestrictionOverlay({ containerRef, primer, restrictionEnzymes = noEnzymes, restrictionSites, primerStrand = 1, layoutKey }: Props) {
  const { t } = useTranslation('ui');
  const { catalog, phase } = useEnzymeCatalog();
  const fallback = usePrimerOligoSites(restrictionSites === undefined && phase === 'ready' ? primer : null, catalog, restrictionEnzymes);
  const sites = restrictionSites ?? (fallback.phase === 'ready' ? fallback.value.sites : noSites);
  const [paint, setPaint] = React.useState<Paint>({ bases: [], steps: [], outside: [] });
  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => {
      const parent = container.getBoundingClientRect();
      const glyphs = new Map<number, Glyph>([...container.querySelectorAll<HTMLElement | SVGElement>('[data-primer-index]')].map<[number, Glyph]>(glyph => {
        const rect = glyph.getBoundingClientRect();
        return [Number(glyph.dataset.primerIndex), { left: rect.left - parent.left + container.scrollLeft,
          right: rect.right - parent.left + container.scrollLeft, top: rect.top - parent.top + container.scrollTop,
          bottom: rect.bottom - parent.top + container.scrollTop, width: rect.width }];
      }));
      const edge = (rect: Glyph, after = false) => (primerStrand === 1) !== after ? rect.left : rect.right;
      const adjacent = (rect: Glyph | undefined, following: Glyph | undefined): following is Glyph => !!rect && !!following && Math.abs(following.top - rect.top) < 1
        && (edge(following) - edge(rect)) * primerStrand > 0
        && Math.abs(edge(following) - edge(rect)) <= Math.max(rect.width, following.width) * 2;
      const boundary = (index: number) => {
        const after = index === primer.length;
        const rect = glyphs.get(after ? index - 1 : index);
        return rect && { x: edge(rect, after), top: rect.top };
      };
      const next: Paint = { bases: [], steps: [], outside: [] };
      const colors = new Map(restrictionEnzymes.map((name, index) => [name.toLowerCase(), primerRestrictionColor(index)]));
      sites.forEach((site, siteIndex) => {
        const color = colors.get(site.name.toLowerCase());
        if (!color) return;
        const title = primerRestrictionSiteTitle(site);
        for (const part of site.location.parts) for (let index = part.span.start; index < part.span.end; index += 1) {
          const rect = glyphs.get(index);
          if (rect) next.bases.push({ key: `${siteIndex}:${index}`, name: site.name, index, color,
            x: rect.left, y: rect.bottom - 1, width: rect.width });
        }
        for (const side of ['downstream', 'upstream']) {
          const oligo = site.cuts.find(cut => cut.side === side && cut.strand === 'oligo');
          const complement = site.cuts.find(cut => cut.side === side && cut.strand === 'complement');
          if (!oligo || !complement) continue;
          const key = `${siteIndex}:${side}`;
          const cutTitle = title;
          if (!(oligo.offset >= 0 && oligo.offset <= primer.length) || !(complement.offset >= 0 && complement.offset <= primer.length)) {
            // No physical glyph exists outside the oligo. A short end note is
            // truthful; clamping the cut onto the recognition frame would not be.
            const atStart = Math.min(oligo.offset, complement.offset) < 0;
            const end = boundary(atStart ? 0 : primer.length);
            if (end) next.outside.push({ key, name: site.name, color, title: cutTitle,
              x: end.x, y: end.top - 6, atLeft: (primerStrand === 1) === atStart,
              text: t('ui:restriction_cuts_out_of_range', { enzyme: site.name, oligo: oligo.offset, complement: complement.offset }) });
            for (const cut of [oligo, complement]) if ((cut.offset >= 0 && cut.offset <= primer.length)) {
              const position = boundary(cut.offset);
              if (position) next.steps.push({ key: `${key}:${cut.strand}`, name: site.name, color, title: cutTitle,
                oligo: oligo.offset, complement: complement.offset,
                d: `M ${position.x} ${position.top - (cut.strand === 'oligo' ? 14 : 8)} V ${position.top - (cut.strand === 'oligo' ? 8 : 2)}` });
            }
            continue;
          }
          const a = boundary(oligo.offset), b = boundary(complement.offset);
          if (!a || !b) continue;
          const low = Math.min(oligo.offset, complement.offset), high = Math.max(oligo.offset, complement.offset);
          const span = Array.from({ length: high - low }, (_, i) => glyphs.get(low + i));
          const sameLine = Math.abs(a.top - b.top) < 1 && span.every((rect, index) => rect && Math.abs(rect.top - a.top) < 1
            && (!index || adjacent(span[index - 1], rect)));
          const paths = [];
          if (sameLine) paths.push(`M ${a.x} ${a.top - 14} V ${a.top - 8} H ${b.x} V ${b.top - 2}`);
          else {
            // Wraps and folded words are real breaks. Only connect each local
            // physical segment; never draw a diagonal across other primer text.
            paths.push(`M ${a.x} ${a.top - 14} V ${a.top - 8}`, `M ${b.x} ${b.top - 8} V ${b.top - 2}`);
            for (let index = low; index < high; index += 1) {
              const rect = glyphs.get(index), following = glyphs.get(index + 1);
              if (!rect) continue;
              const endX = adjacent(rect, following) ? edge(following) : edge(rect, true);
              paths.push(`M ${edge(rect)} ${rect.top - 8} H ${endX}`);
            }
          }
          next.steps.push({ key, name: site.name, color, title: cutTitle, oligo: oligo.offset, complement: complement.offset,
            d: paths.join(' '), rails: sameLine ? { left: Math.min(a.x, b.x) - 3, right: Math.max(a.x, b.x) + 3, top: a.top } : null });
        }
      });
      setPaint(next);
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(container);
    const mutation = new MutationObserver(records => {
      if (records.some(record => !(record.target instanceof Element && record.target.closest('[data-primer-restriction-layer]')))) measure();
    });
    mutation.observe(container, { subtree: true, childList: true, attributes: true, attributeFilter: ['x', 'y', 'transform', 'style'] });
    return () => { resize.disconnect(); mutation.disconnect(); };
  }, [containerRef, sites, primer, primerStrand, layoutKey, restrictionEnzymes, t]);
  if (restrictionSites === undefined && (fallback.phase === 'pending' || fallback.phase === 'error')) return <LoadingState variant="inline" layout="inline"
    error={fallback.phase === 'error' ? t('common:loadingState.calculationFailed') : undefined} onRetry={fallback.phase === 'error' ? fallback.retry : undefined} />;
  return <svg data-primer-restriction-layer data-primer-restriction-overlay aria-label={t('ui:primer_restriction_enzyme_recognition_and_reference_cuts_on_both_strands')}
    width="100%" height="100%" style={{ position: 'absolute', inset: 0, overflow: 'visible', pointerEvents: 'none' }}>
    {paint.bases.map(mark => <line key={mark.key} data-primer-restriction-mark="recognition" data-enzyme-name={mark.name} data-physical-index={mark.index}
      x1={mark.x} x2={mark.x + mark.width} y1={mark.y} y2={mark.y} stroke={mark.color} strokeWidth="2" />)}
    {paint.steps.map(mark => <g key={mark.key} data-enzyme-name={mark.name}>
      <title>{mark.title}</title>
      {mark.rails && <g stroke={mark.color} strokeOpacity=".4" strokeWidth="1">
        <line x1={mark.rails.left} x2={mark.rails.right} y1={mark.rails.top - 11} y2={mark.rails.top - 11} />
        <line x1={mark.rails.left} x2={mark.rails.right} y1={mark.rails.top - 5} y2={mark.rails.top - 5} strokeDasharray="2 2" />
      </g>}
      <path data-cut-step data-oligo-boundary={mark.oligo} data-complement-boundary={mark.complement}
        d={mark.d} stroke={mark.color} strokeWidth="1.8" fill="none" />
    </g>)}
    {paint.outside.map(mark => <text key={mark.key} data-outside-cut={mark.name} x={mark.x + (mark.atLeft ? -4 : 4)} y={mark.y}
      textAnchor={mark.atLeft ? 'end' : 'start'} fill={mark.color} fontSize="10"><title>{mark.title}</title>{mark.text}</text>)}
  </svg>;
}
