import React from 'react';
import sector from 'paths-js/sector';
import { toDisplay } from '@molbench/protocol/coordinates';
import type { Span } from '@molbench/protocol/schema';
import { formatSelectionRange } from '@molbench/utils/selectionPresentation';
import getRangeAngles from './getRangeAnglesSpecial.ts';
import Caret from './Caret.tsx';

type SelectionLayerProps = {
  span: Span;
  actor: 'human' | 'agent' | 'highlight';
  sequenceLength: number;
  circular: boolean;
  innerRadius: number;
  outerRadius: number;
  isProtein?: boolean;
  color?: string;
  className?: string;
  title?: string;
};

function SelectionLayer({ span, actor, sequenceLength, circular, innerRadius, outerRadius, isProtein, color, className, title }: SelectionLayerProps) {
  const { startAngle, totalAngle } = getRangeAngles(span, sequenceLength);
  const section = sector({ center: [0, 0], r: innerRadius, R: outerRadius, start: 0, end: totalAngle });
  const highlight = actor === 'highlight';
  const display = toDisplay(span, { length: sequenceLength, circular });
  const size = span.end - span.start;
  const message = formatSelectionRange({
    customTitle: title, isProtein,
    start: isProtein ? Math.floor((display.start - 1) / 3) + 1 : display.start,
    end: isProtein ? Math.floor(display.end / 3) : display.end,
    length: isProtein ? Math.floor(size / 3) : size,
  });
  return <g className={'veSelectionLayer ' + (className ?? '')} data-selection-actor={actor}>
    <title>{message}</title>
    <path data-testid={highlight ? 'sequence-highlight' : undefined}
      data-selected-start={actor === 'human' ? span.start : undefined} data-selected-end={actor === 'human' ? span.end : undefined}
      data-highlight-start={highlight ? span.start : undefined} data-highlight-end={highlight ? span.end : undefined}
      transform={'rotate(' + startAngle * 180 / Math.PI + ')'} className={'selectionLayer ' + (className ?? '')}
      style={{ opacity: highlight ? .22 : .3, pointerEvents: actor === 'human' ? undefined : 'none' }}
      d={section.path.print()} fill={color} />
    {actor === 'human' && (['start', 'end'] as const).map(handle => <Caret key={handle} handle={handle}
      boundary={{ position: span[handle] % sequenceLength }} title={message}
      sequenceLength={sequenceLength} innerRadius={innerRadius} outerRadius={outerRadius} />)}
  </g>;
}

export default React.memo(SelectionLayer);
