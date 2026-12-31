import React from 'react';
import { t } from '@molbench/i18n';
import type { Boundary } from '@molbench/protocol/schema';
import { boundaryAngle } from './getRangeAnglesSpecial.ts';
import { caretColor, handleWidth, selectionInk } from '../../SelectionMarks.tsx';

type CaretProps = {
  boundary: Boundary;
  sequenceLength: number;
  innerRadius: number;
  outerRadius: number;
  isProtein?: boolean;
  title?: string;
  className?: string;
  peerColor?: string;
  handle?: 'start' | 'end';
};

function Caret({ boundary: { position }, sequenceLength, innerRadius, outerRadius, isProtein, title, className, peerColor, handle }: CaretProps) {
  const before = position || sequenceLength;
  const after = position % sequenceLength + 1;
  return <g data-drawing-handle={handle} transform={'rotate(' + boundaryAngle(position, sequenceLength) * 180 / Math.PI + ')'}
    className={'veCaret' + (handle ? ' selectionLayerCaret' : '') + (className ? ' ' + className : '')}
    style={{ stroke: peerColor ?? (handle ? selectionInk : caretColor), cursor: handle ? 'ew-resize' : undefined, pointerEvents: peerColor !== undefined ? 'none' : undefined }}
    onClick={handle ? event => { event.preventDefault(); event.stopPropagation(); } : undefined}>
    <title>{title ?? t('ove:caretBetween', {
      unit: isProtein ? t('ove:translationUnitAAs') : t('ove:bases'),
      start: isProtein ? Math.floor(before / 3) : before,
      end: isProtein ? Math.ceil(after / 3) : after,
    })}</title>
    <line strokeWidth="1.5px" x1={0} y1={-innerRadius} x2={0} y2={-outerRadius} />
    {handle && <rect x={-handleWidth / 2} y={-Math.max(innerRadius, outerRadius)} width={handleWidth} height={Math.abs(outerRadius - innerRadius)}
      fill="transparent" stroke="none" style={{ pointerEvents: 'all', cursor: 'ew-resize' }} />}
  </g>;
}

export default React.memo(Caret);
