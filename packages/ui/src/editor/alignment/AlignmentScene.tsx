import React, { useMemo, useRef, useState } from 'react';
import { SelectionEdge, SelectionCaret, selectionFill, selectionOpacity, selectionInk, plainVertical } from '../SelectionMarks';
import useLatestCallback from '../../hooks/useLatestCallback';
import AnnotationLabelGroup from '../annotations/AnnotationLabelGroup.tsx';
import FloatingTooltip from '../annotations/FloatingTooltip.tsx';
import { Paper } from '@mui/material';
import { MapAnnotationTooltip } from '../maps/CircularMapCanvas.tsx';
import { getComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { labelTextColor } from '@molbench/core/editor/cutsitePaint';
import { annotationColor } from '@molbench/core/editor/annotationColor';
import aminoAcidFillColor from '@molbench/core/editor/aminoAcidFillColor';
import type { Annotation } from '@molbench/protocol/schema';
import { useTranslation } from '@molbench/i18n';
import { fitPrimerText, layoutPrimerLabelHorizontal } from '@molbench/core/editor/primerGeometry/primerLayout';
import { massageTickSpacing } from '@molbench/core/editor/tickSpacing';
import type { AlignmentColumnMap, ColumnRange } from '@molbench/core/alignmentColumns';
import { alignmentAxisFontSize, alignmentSourceOrdinal, type AlignmentAnnotationGlyph, type AlignmentPart, type AlignmentRowIndex } from '@molbench/core/editor/alignmentLayout';
import type { AlignmentDisplay } from '@molbench/core/editor/types';
import type { AlignmentDifference } from '@molbench/core/editor/alignmentDifferences';
import { AnnotationSegment, SequenceText } from '../row/RowPrimitives.tsx';

function AnnotationHover({ name, children }: { name: string; children: React.ReactNode }) {
  const target = useRef<SVGGElement>(null), [open, setOpen] = useState(false);
  return <g ref={target} onPointerEnter={() => setOpen(true)} onPointerLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}>
    {children}<FloatingTooltip open={open} targetRef={target}><Paper sx={{ p: 1, maxWidth: 360, pointerEvents: 'none' }}><MapAnnotationTooltip hit={{ label: name }} /></Paper></FloatingTooltip>
  </g>;
}

export interface AlignmentSceneProps {
  dots?: boolean;
  pinned?: boolean;
  differenceSelected?: boolean;
  index: AlignmentRowIndex; visible: ColumnRange; viewportColumns: ColumnRange; selection: ColumnRange | null; caretColumn: number | null;
  differences: readonly AlignmentDifference[]; differenceFilter?: 'all' | AlignmentDifference['type']; matches: readonly ColumnRange[]; activeMatch: ColumnRange | null;
  searchMismatchColumns: readonly number[]; activeTrackId: string;
  onAnnotationSelect: (trackId: string, glyph: AlignmentAnnotationGlyph) => void;
  display: AlignmentDisplay; vertical: { top: number; bottom: number };
  onTranslationSelect: (trackId: string, annotation: Annotation, parts: readonly AlignmentPart[]) => void;
}

/** Each occupied run uses the original column edges, including at subpixel zoom. */
function occupiedColumnPath(map: AlignmentColumnMap, visible: ColumnRange, charWidth: number) {
  const segments: string[] = [];
  let start = visible.startColumn;
  for (let column = start; column < visible.endColumn; column++) {
    if (map.columns[column].ordinal !== null) continue;
    if (start < column) segments.push('M' + start * charWidth + ' 0 H' + column * charWidth);
    start = column + 1;
  }
  if (start < visible.endColumn) segments.push('M' + start * charWidth + ' 0 H' + visible.endColumn * charWidth);
  return segments.join(' ');
}

function OccupiedColumns({ path, y }: { path: string; y: number }) {
  return <path d={path} transform={'translate(0 ' + y + ')'} fill="none" stroke="#7891a6" strokeWidth={4} pointerEvents="none" aria-hidden="true" data-testid="alignment-occupied-columns" />;
}

/** Paint only display columns. Biological locations were projected once by the Core row index. */
const AlignmentStaticLayer = React.memo(function AlignmentStaticLayer({ index, dots, visible, viewportColumns, differences, differenceFilter, onAnnotationSelect, onTranslationSelect, display, vertical }: StaticLayerProps) {
  const { t } = useTranslation(), { charWidth, glyphWidth, fontFamily, fontSize } = index.metrics;
  // Letter size stays fixed during horizontal zoom, so stop painting it before adjacent cells collide.
  const showLetters = charWidth >= glyphWidth;
  const visibleWidth = Math.max(charWidth, (visible.endColumn - visible.startColumn) * charWidth);
  const intersects = (range: ColumnRange) => range.startColumn < visible.endColumn && visible.startColumn < range.endColumn;
  const spacing = massageTickSpacing(Math.ceil(120 / charWidth));
  return <g>
    {index.rows.map((row, trackIndex) => {
      if (!(row.top < vertical.bottom && row.top + row.height > vertical.top)) return null;
      const occupied = !showLetters && (display.sequence || row.reverseY !== null) ? occupiedColumnPath(row.track.map, visible, charWidth) : '';
      return <g key={row.track.id} data-alignment-track={row.track.id} transform={'translate(0 ' + row.top + ')'}>
      <rect x={visible.startColumn * charWidth} y={0} width={visibleWidth} height={row.height} fill="#fff" />
      <line x1={visible.startColumn * charWidth} x2={visible.endColumn * charWidth} y1={row.height - .5} y2={row.height - .5} stroke="#d8dee5" />
      {trackIndex !== 0 && (row.track.differences ?? differences).filter(difference => !differenceFilter || differenceFilter === 'all' || difference.type === differenceFilter).map((difference, i) => intersects(difference) ? <g key={i}><rect
        data-alignment-difference={difference.type} data-start-column={difference.startColumn} data-end-column={difference.endColumn}
        x={difference.startColumn * charWidth} y={row.sequenceY - 12} width={(difference.endColumn - difference.startColumn) * charWidth} height={24}
        fill="#fff0c9" pointerEvents="none" />
        <line x1={difference.startColumn * charWidth} x2={difference.endColumn * charWidth} y1={row.sequenceY + 11} y2={row.sequenceY + 11} stroke="#ca8423" strokeWidth={2} />
      </g> : null)}
      {display.axis && row.track.map.columns.slice(visible.startColumn, visible.endColumn).filter(column => column.ordinal !== null && column.ordinal % spacing === 0).map(column =>
        <text key={column.displayColumn} data-testid="alignment-base-coordinate" data-ordinal={column.ordinal} data-column={column.displayColumn}
          x={(column.displayColumn + .5) * charWidth} y={row.axisY} textAnchor="middle" dominantBaseline="central" fontSize={alignmentAxisFontSize} fill="#52606d">{column.ordinal === null ? '' : alignmentSourceOrdinal(row.track, column.ordinal) + 1}</text>)}
      {display.sequence && (showLetters ? <SequenceText data-testid={'alignment-sequence-' + row.track.id} data-start-column={visible.startColumn}
        bases={dots && trackIndex > 0 ? Array.from(row.track.map.aligned.slice(visible.startColumn, visible.endColumn), (base, offset) =>
          base !== '-' && base === index.rows[0].track.map.aligned[visible.startColumn + offset] ? '·' : base).join('') : row.track.map.aligned.slice(visible.startColumn, visible.endColumn)} x={visible.startColumn * charWidth} charWidth={charWidth} y={row.sequenceY} colors={display.dnaColors} /> : <OccupiedColumns path={occupied} y={row.sequenceY} />)}
      {row.reverseY !== null && (showLetters ? <SequenceText data-sequence-strand="reverse" data-start-column={visible.startColumn}
        bases={getComplementSequenceString(row.track.map.aligned.slice(visible.startColumn, visible.endColumn), false)}
        x={visible.startColumn * charWidth} charWidth={charWidth} y={row.reverseY} colors={display.dnaColors} /> : <OccupiedColumns path={occupied} y={row.reverseY} />)}
      {row.annotations.filter(glyph => glyph.parts.some(intersects) || glyph.label && glyph.xStart + glyph.label.x >= visible.startColumn * charWidth && glyph.xStart + glyph.label.x < visible.endColumn * charWidth).map(glyph => {
        const activate = () => onAnnotationSelect(row.track.id, glyph);
        const visibleParts = glyph.parts.map(part => ({ startColumn: Math.max(part.startColumn, viewportColumns.startColumn), endColumn: Math.min(part.endColumn, viewportColumns.endColumn) }))
          .filter(part => part.startColumn < part.endColumn);
        const largest = visibleParts.reduce<ColumnRange | null>((best, part) => !best || part.endColumn - part.startColumn > best.endColumn - best.startColumn ? part : best, null);
        // An inside name may follow its own visible body: that complete body already owns this packed lane.
        // Outside labels retain their reserved geometry rather than moving into another annotation's paint.
        const inViewLabel = glyph.label?.inside && largest ? layoutPrimerLabelHorizontal({ leftEdge: largest.startColumn * charWidth, rightEdge: largest.endColumn * charWidth,
          minX: largest.startColumn, maxX: largest.endColumn, charWidth,
          fitLabel: available => ({ ...fitPrimerText(glyph.annotation.name ?? '', Math.max(0, available - 6), fontFamily, fontSize, index.metrics.textWidth), height: fontSize }) }) : null;
        const labelColumn=((inViewLabel?.x ?? glyph.xStart+(glyph.label?.x ?? 0))+(inViewLabel?.width ?? 0)/2)/charWidth;
        const labelPart=glyph.parts.find(part=>labelColumn>=part.startColumn&&labelColumn<part.endColumn);
        const labelBackground=labelPart?glyph.annotation.location?.parts[labelPart.partIndex]?.color??annotationColor(glyph.annotation):annotationColor(glyph.annotation);
        return <AnnotationHover key={glyph.collection + ':' + glyph.annotation.id} name={glyph.annotation.name ?? ''}><g data-testid="alignment-annotation" data-annotation-id={glyph.annotation.id}
          style={{ cursor: 'pointer' }} role="button" tabIndex={0} aria-label={glyph.annotation.name || t('ove:annotation')}
          onPointerDown={event => event.stopPropagation()} onClick={activate} onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); activate(); }
          }}>

          {glyph.parts.filter(intersects).map((part, i) => <AnnotationSegment key={i} data-part-index={part.partIndex} data-start-column={part.startColumn} data-end-column={part.endColumn}
            data-arrow-direction={part.arrowDirection} x={part.startColumn * charWidth} y={glyph.y} width={(part.endColumn - part.startColumn) * charWidth}
            height={20} arrowDirection={part.arrowDirection} fill={glyph.annotation.location?.parts[part.partIndex]?.color ?? annotationColor(glyph.annotation)} />)}
          {glyph.label && <text x={inViewLabel?.x ?? glyph.xStart + glyph.label.x} y={glyph.y + glyph.label.y} fontSize={fontSize} fill={glyph.label.inside?labelTextColor(labelBackground):undefined} dominantBaseline="central">{inViewLabel?.text ?? glyph.label.text}</text>}
        </g></AnnotationHover>;
      })}
      {row.labelGroups?.filter(group => group.left < visible.endColumn * charWidth && group.left + group.width > visible.startColumn * charWidth).map((group, groupIndex) => <foreignObject key={groupIndex}
        x={group.left} y={group.top} width={group.width} height={group.height + 4}>
        <AnnotationLabelGroup items={group.items} renderLabel={glyph => ({ id: glyph.collection + ':' + glyph.annotation.id, name: glyph.annotation.name,
          title: glyph.annotation.name ?? undefined, onSelect: () => onAnnotationSelect(row.track.id, glyph) })} primaryText={group.items[0]?.annotation.name}
          style={{ fontFamily, fontSize, lineHeight: 1.3 }} />
      </foreignObject>)}
      {row.translations.map(glyph => glyph.residues.filter(residue => residue.parts.some(intersects)).map(residue => {
        const aa = residue.sliver.aminoAcid;
        if (!aa) return null;
        const largest = residue.parts.reduce((best, part) => part.endColumn - part.startColumn > best.endColumn - best.startColumn ? part : best);
        const activate = () => onTranslationSelect(row.track.id, glyph.annotation, residue.parts);
        const sourceParts = glyph.annotation.location?.parts, first = sourceParts?.find(part => part.span)?.span, last = sourceParts?.findLast(part => part.span)?.span;
        return <g key={String(glyph.annotation.id) + ':' + residue.index} data-alignment-amino-acid={aa.value} data-amino-acid-index={residue.index}
          style={{ cursor: 'pointer' }} role="button" tabIndex={0} aria-label={aa.name ?? aa.value} onPointerDown={event => event.stopPropagation()} onClick={activate}
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); activate(); } }}>
          <title>{t('ove:translationTooltip', { name: aa.name ?? aa.value, index: residue.index + 1, hydrophobicity: aa.hydrophobicity ?? '–', mass: aa.mass ?? '–',
            type: t(glyph.kind === 'CDS Feature' ? 'ove:translationKindCds' : 'ove:translationKindUserCreated'), start: first ? first.start + 1 : '–', end: last?.end ?? '–',
            count: glyph.residues.length, unit: t('ove:translationUnitAAs') })}</title>
          {residue.parts.filter(intersects).map((part, i) => <rect key={i} data-start-column={part.startColumn} data-end-column={part.endColumn}
            x={part.startColumn * charWidth} y={glyph.y} width={(part.endColumn - part.startColumn) * charWidth} height={20}
            fill={aminoAcidFillColor(aa.value, 'byHydrophobicity', aa.color) ?? '#eee'} stroke="#fff" strokeWidth={.5} />)}
          {(largest.endColumn - largest.startColumn) * charWidth >= glyphWidth && <text x={(largest.startColumn + largest.endColumn) / 2 * charWidth} y={glyph.y + 10} textAnchor="middle" dominantBaseline="central">{aa.value}</text>}
        </g>;
      }))}
    </g>;
    })}
  </g>;
});
type StaticLayerProps = Omit<AlignmentSceneProps, 'selection' | 'caretColumn' | 'matches' | 'activeMatch' | 'searchMismatchColumns' | 'activeTrackId'>;

/** Keep viewport-dependent label measurement out of selection/caret updates. */
export default function AlignmentScene(props: AlignmentSceneProps) {
  const { index, visible, viewportColumns, selection, activeTrackId, caretColumn, differences, differenceFilter, matches, activeMatch, searchMismatchColumns, display, vertical } = props;
  const onAnnotationSelect = useLatestCallback(props.onAnnotationSelect);
  const onTranslationSelect = useLatestCallback(props.onTranslationSelect);
  const staticVisible = useMemo(() => ({ startColumn: visible.startColumn, endColumn: visible.endColumn }), [visible.startColumn, visible.endColumn]);
  const staticViewport = useMemo(() => ({ startColumn: viewportColumns.startColumn, endColumn: viewportColumns.endColumn }), [viewportColumns.startColumn, viewportColumns.endColumn]);
  const staticVertical = useMemo(() => ({ top: vertical.top, bottom: vertical.bottom }), [vertical.top, vertical.bottom]);
  const { charWidth, fontFamily, fontSize } = index.metrics;
  const visibleWidth = Math.max(charWidth, (visible.endColumn - visible.startColumn) * charWidth);
  return <svg data-testid={props.pinned ? 'alignment-reference-scene' : 'alignment-row-scene'} width={visibleWidth} height={index.height}
    viewBox={visible.startColumn * charWidth + ' 0 ' + visibleWidth + ' ' + index.height}
    style={{ display: 'block', overflow: 'hidden', touchAction: 'none', userSelect: 'none' }} fontFamily={fontFamily} fontSize={fontSize}>
    <AlignmentStaticLayer dots={props.dots} index={index} visible={staticVisible} viewportColumns={staticViewport} differences={differences} differenceFilter={differenceFilter}
      onAnnotationSelect={onAnnotationSelect} onTranslationSelect={onTranslationSelect} display={display} vertical={staticVertical} />
    <AlignmentOverlay index={index} visible={visible} vertical={vertical} selection={selection} activeTrackId={activeTrackId} caretColumn={caretColumn}
      matches={matches} activeMatch={activeMatch} searchMismatchColumns={searchMismatchColumns} differenceSelected={props.differenceSelected} />
  </svg>;
}

function AlignmentOverlay({ index, visible, vertical, selection, activeTrackId, caretColumn, matches, activeMatch, searchMismatchColumns, differenceSelected }: Pick<AlignmentSceneProps,
  'index' | 'visible' | 'vertical' | 'selection' | 'activeTrackId' | 'caretColumn' | 'matches' | 'activeMatch' | 'searchMismatchColumns' | 'differenceSelected'>) {
  const { charWidth } = index.metrics;
  const intersects = (range: ColumnRange) => range.startColumn < visible.endColumn && visible.startColumn < range.endColumn;
  const band = (range: ColumnRange, fill: string, opacity: number, height: number, y: number, key: string | number) => intersects(range)
    ? <rect key={key} x={range.startColumn * charWidth} y={y} width={(range.endColumn - range.startColumn) * charWidth} height={height} fill={fill} fillOpacity={opacity} pointerEvents="none" /> : null;
  return <g pointerEvents="none">{index.rows.map((row, trackIndex) => row.top < vertical.bottom && row.top + row.height > vertical.top
    ? <g key={row.track.id} transform={'translate(0 ' + row.top + ')'}>
      {trackIndex === 0 && matches.map((match, i) => band(match, '#e8b923', .35, 24, row.sequenceY - 12, 'match:' + i))}
      {trackIndex === 0 && activeMatch && band(activeMatch, '#2e7d32', .3, 24, row.sequenceY - 12, 'active')}
      {trackIndex === 0 && searchMismatchColumns.map((column, i) => band({ startColumn: column, endColumn: column + 1 }, '#d32f2f', .4, 24, row.sequenceY - 12, 'mismatch:' + i))}
      {selection && <g data-alignment-selection-track={row.track.id} data-selection-primary={row.track.id === activeTrackId}>
        {band(selection, selectionFill, row.track.id === activeTrackId && !differenceSelected ? selectionOpacity : .08, row.height, 0, 'selection')}
        {row.track.id === activeTrackId && (['start', 'end'] as const).map(side => {
          const x = (side === 'start' ? selection.startColumn : selection.endColumn) * charWidth;
          // Only the character band owns the grab target; named glyphs remain clickable.
          return <SelectionEdge key={side} side={side} color={selectionInk} path={plainVertical(x, 0, row.height)}
            pairedWidth={(selection.endColumn - selection.startColumn) * charWidth}
            grab={plainVertical(x, row.sequenceY - 12, row.sequenceY + 12)} />;
        })}
      </g>}
      {!selection && row.track.id === activeTrackId && caretColumn !== null && caretColumn >= visible.startColumn && caretColumn <= visible.endColumn &&
        <SelectionCaret data-testid="alignment-caret" x={caretColumn * charWidth} y={row.sequenceY} pointerEvents="none" />}
    </g> : null)}</g>;
}
