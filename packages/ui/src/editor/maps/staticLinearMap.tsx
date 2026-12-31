import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { i18n } from '@molbench/i18n';
import { layoutRows, rowViewEdgePadding } from '@molbench/core/editor/rowLayout';
import { wrapMapText } from '@molbench/core/editor/rowMapLabels';
import { RowScene } from '../row/RowScene.tsx';
import { CutsiteMarks } from '../row/RowOverlay.tsx';
import { fitsBaseGlyph, linearMapBaseSpacing } from './linearMapSizing.ts';
import { standaloneSvg, staticFont } from './staticSvg.ts';
import type { RenderMapSvg } from './staticMapTypes.ts';

/** One complete, unwindowed row. No viewport, analysis requests or interaction state. */
export const renderLinearMapSvg: RenderMapSvg = async input => {
  const { analysis, display, width, sourceColors, language } = input;
  const { molecule, length } = analysis.content;
  if (!length) throw new RangeError('An empty material has no linear map');
  if (!Number.isFinite(width) || width < 160) throw new RangeError('Linear map width must be at least 160 px');
  const font = staticFont(input.fontFile);
  const metrics = font.metrics;
  const padding = 12, inner = width - 2 * padding;
  const spacing = (settings: typeof display) => linearMapBaseSpacing(inner, length, rowViewEdgePadding(molecule, settings, metrics));
  const overview = display.sequence === false || !fitsBaseGlyph(spacing(display), metrics.glyphWidth);
  const settings = {
    ...display, mapPrimerLegend: true,
    cutsitesInSequence: !!display.cutsites && display.cutsitesInSequence !== false,
    ...(overview ? { mapFeatures: {}, sequence: false, reverseSequence: false, translations: false } : {}),
  };
  const index = layoutRows(analysis, { ...metrics, charWidth: spacing(settings) }, length, settings, undefined, 0, 'linear');
  const t = i18n.getFixedT(language);
  const size = t(molecule.isProtein ? 'ui:readonlyLinearMap.proteinLength' : 'ui:readonlyLinearMap.dnaLength', { length });
  const title = [molecule.name, size].filter(Boolean).join(' · ');
  const lines = wrapMapText(title, inner, metrics);
  const step = Math.ceil(metrics.fontSize * 1.5);
  const top = padding + lines.length * step + 8;
  const canvasWidth = Math.max(width, index.width + 2 * padding);
  const height = top + index.height + padding;
  const svg = renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg" width={width} height={Math.ceil(width * height / canvasWidth)}
    viewBox={'0 0 ' + canvasWidth + ' ' + height} fontFamily={metrics.fontFamily} fontSize={metrics.fontSize}>
    <rect width={canvasWidth} height={height} fill="white"/>
    {lines.map((line, i) => <text key={i} x={padding} y={padding + metrics.fontSize + i * step}>{line}</text>)}
    <g transform={'translate(' + (canvasWidth - index.width) / 2 + ',' + top + ')'}>
      {index.rows.map(row => <RowScene key={row.number} standalone row={row} index={index} sourceColors={sourceColors}
        viewKind="linear" legendTitle={t('ove:annotationGroup.list')}/>)}
      <CutsiteMarks standalone index={index} rows={index.rows}/>
    </g>
  </svg>);
  const metadata = renderToStaticMarkup(<><title>{title}</title>
    <metadata data-sequence-id={input.sequenceId} data-content-version={input.contentVersion}/></>);
  return standaloneSvg(svg, font, input.textMode, metadata);
};
