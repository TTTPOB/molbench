import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { Box } from '@mui/material';
import RowView from '../../editor/row/RowView.tsx';
import useSettledSize from '../../hooks/useSettledSize';
import LayoutSkeleton from '../LayoutSkeleton';

import type { RowViewProps } from '../../editor/row/RowView.tsx';
import type { PrimerRestrictionSite } from './primerRestrictionTasks.ts';
type Props = Omit<RowViewProps, 'molecule' | 'ariaLabel' | 'columns' | 'full'> & { sequenceData: RowViewProps['molecule']; bpsPerRow?: number; primerCaret?: number | null; primerLength?: number; primerStrand?: number; onPrimerCaretChange?: (position: number) => void; primer?: string; restrictionEnzymes?: string[]; restrictionSites?: readonly PrimerRestrictionSite[]; formatAxisLabel?: (position: number) => number | string };
import PrimerRestrictionOverlay from './PrimerRestrictionOverlay';

const primerCharWidth = 12;
const primerBpsPerRow = 50;
export default function PrimerBindingWindow(props: Props) {
  const { t } = useTranslation('ui');
  const viewport = React.useRef<HTMLDivElement>(null);
  const size = useSettledSize(viewport, 'width');
  // The budget includes side gutters and native paint clearance.
  const columns = size.width > 32 ? Math.max(1, Math.floor((size.width - 32) / primerCharWidth)) : primerBpsPerRow;
  const { primerCaret = null, primerLength = 0, primerStrand = 1, onPrimerCaretChange } = props;
  const [caretMark, setCaretMark] = React.useState<{ left: number; top: number; height: number } | null>(null);
  const layoutKey = React.useMemo(() => [props.sequenceData, props.windowRanges, props.bpsPerRow, columns], [props.sequenceData, props.windowRanges, props.bpsPerRow, columns]);
  React.useLayoutEffect(() => {
    const element = viewport.current;
    // Locate only a real physical glyph in this candidate, including unpaired
    // inserts. Template-only gaps never acquire a fabricated oligo coordinate.
    if (!element || primerCaret === null) { setCaretMark(null); return; }
    const baseIndex = primerCaret === primerLength ? primerCaret - 1 : primerCaret;
    const glyph = Number.isInteger(primerCaret) && primerCaret >= 0 && primerCaret <= primerLength
      ? element.querySelector(`[data-primer-index="${baseIndex}"]`) : null;
    if (!glyph) { setCaretMark(null); return; }
    glyph.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const measure = () => {
      const rect = glyph.getBoundingClientRect(), parent = element.getBoundingClientRect();
      // Boundaries 0..N: before base i, except N is after the last base.
      // A reverse oligo runs right-to-left, so its before edge is on the right.
      const atLeft = (primerStrand === 1) === (primerCaret !== primerLength);
      setCaretMark({ left: (atLeft ? rect.left : rect.right) - parent.left, top: rect.top - parent.top, height: rect.height });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [primerCaret, primerLength, primerStrand, props.sequenceData, props.windowRanges, props.bpsPerRow, columns]);
  const physicalGlyph = (event: React.SyntheticEvent) => onPrimerCaretChange && event.target instanceof Element ? event.target.closest<SVGElement>('[data-primer-index]') : null;
  const locate = (event: React.MouseEvent) => {
    const glyph = physicalGlyph(event);
    if (!glyph) return;
    event.preventDefault(); event.stopPropagation();
    const rect = glyph.getBoundingClientRect();
    const rightHalf = event.clientX >= rect.left + rect.width / 2;
    onPrimerCaretChange?.(Number(glyph.dataset.primerIndex) + ((primerStrand === 1 ? rightHalf : !rightHalf) ? 1 : 0));
  };
  return <Box ref={viewport} onPointerDownCapture={event => { if (physicalGlyph(event)) { event.preventDefault(); event.stopPropagation(); } }} onClickCapture={locate}
    sx={{ minWidth: 0, flexShrink: 0, marginBlock: props.centerWindow ? 'auto' : undefined, position: 'relative', ...(onPrimerCaretChange && { '& [data-primer-index]': { pointerEvents: 'all', cursor: 'text' } }) }}>
    <RowView molecule={props.sequenceData} analysis={props.analysis} full ariaLabel={t('ui:ove_primer_and_template_at_shared_coordinates')}
      primerDisplayProjection={props.primerDisplayProjection} windowRanges={props.windowRanges} centerWindow={props.centerWindow} columns={props.bpsPerRow || columns}
      fragment={props.fragment} selection={props.selection} axisLabel={props.formatAxisLabel} restrictionSiteHeight={props.restrictionEnzymes?.length ? 16 : 0} />
    {(props.restrictionEnzymes?.length ?? 0) > 0 && props.primer !== undefined && <PrimerRestrictionOverlay containerRef={viewport} primer={props.primer} restrictionEnzymes={props.restrictionEnzymes} restrictionSites={props.restrictionSites} primerStrand={primerStrand} layoutKey={layoutKey} />}
    <LayoutSkeleton shape="rows" visible={size.pending} />
    {caretMark && <Box aria-hidden="true" data-primer-caret={primerCaret} sx={{ position: 'absolute', pointerEvents: 'none', zIndex: 1,
      left: caretMark.left, top: caretMark.top, height: caretMark.height, borderLeft: '2px solid #1769AA', transform: 'translateX(-1px)' }} />}
  </Box>;
}
