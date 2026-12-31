import { randomUUID } from 'node:crypto';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { visibleMapAnalysis } from './mapAnalysis.ts';
import { createCircularScene } from './circularScene.ts';
import { CircularMapLegend, circularMapLegend } from './CircularMapLegend.tsx';
import { standaloneSvg, staticFont } from './staticSvg.ts';
import type { RenderMapSvg } from './staticMapTypes.ts';

/** Draw a full ring independently of the live camera and extend the paper below it. */
export const renderCircularMapSvg: RenderMapSvg = async input => {
  const { analysis, display, width, sourceColors, sequenceId } = input;
  const { molecule, length } = analysis.content;
  if (!length) throw new RangeError('An empty material has no circular map');
  if (!Number.isFinite(width) || width < 160) throw new RangeError('Circular map width must be at least 160 px');
  const namespace = 'map-' + randomUUID();
  const font = staticFont(input.fontFile, namespace);
  const { axis, axisNumbers = true, features, primers, parts = true, orfs = false, cutsites = false,
    sequence = true, reverseSequence, sequenceColors = false, sequenceCase, preferredEnzymes, annotationLabelVisibility } = display;
  const scene = createCircularScene()({ molecule, sequenceId, analysis: visibleMapAnalysis(analysis, display),
    width, height: width, standalone: true, language: input.language, fitToContent: true, font: font.metrics, sourceColors,
    display: { preferredEnzymes, annotationLabelVisibility, showCicularViewInternalLabels: input.internalLabels ?? true,
      uppercaseSequenceMapFont: sequenceCase === 'upper' ? 'uppercase' : sequenceCase === 'lower' ? 'lowercase' : undefined,
      annotationVisibility: { axis, axisNumbers, features, primers, parts, orfs, cutsites, sequence, reverseSequence, dnaColors: sequenceColors } },
  });
  const legend = circularMapLegend(scene, molecule, font.metrics, input.language, font.metrics.fontSize);
  const height = width + (legend.height ? legend.height + 20 : 0);
  const svg = renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg" xmlnsXlink="http://www.w3.org/1999/xlink"
    width={width} height={height} viewBox={'0 0 ' + width + ' ' + height} fontFamily={font.metrics.fontFamily}>
    <rect width={width} height={height} fill="white"/>
    {scene.paint}
    <g transform={'translate(0 ' + (width + 10) + ')'}><CircularMapLegend legend={legend} /></g>
  </svg>, { identifierPrefix: namespace + '-' });
  const metadata = renderToStaticMarkup(<><title>{[molecule.name, scene.layout.center.subtitle].filter(Boolean).join(' · ')}</title>
    <metadata data-sequence-id={sequenceId} data-content-version={input.contentVersion}/></>);
  return standaloneSvg(svg, font, input.textMode, metadata);
};
