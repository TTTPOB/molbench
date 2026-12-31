import React from 'react';
import { i18n } from '@molbench/i18n';
import { wrapMapText } from '@molbench/core/editor/rowMapLabels';
import { circularGroupLabel } from './circularProjection.ts';
import { type CircularMapInput, type DrawScene } from './circularScene.ts';

const inset = 10;

/** Use the same identities and coordinates as the interactive group menu. */
export function circularMapLegend({ layout, hitIndex }: Pick<DrawScene, 'layout' | 'hitIndex'>,
  molecule: CircularMapInput['molecule'], font: CircularMapInput['font'], language: string, fontSize: number) {
  const t = i18n.getFixedT(language, 'ove');
  const { width } = layout.frame;
  const available = width - 2 * inset;
  const metrics = { ...font, fontSize };
  const entries: string[][] = [];
  const append = (text: string) => entries.push(wrapMapText(text, available, metrics));
  const { center } = layout;
  if (center.outsideCaption) append([center.name, center.subtitle].filter(Boolean).join(' · '));
  else if (center.truncated) append(center.name);
  const describe = (id: string) => {
    const hit = hitIndex.get(id);
    if (!hit) throw new Error('Missing circular map label: ' + id);
    return circularGroupLabel(hit, molecule, language);
  };
  for (const row of layout.labels?.rows ?? []) {
    if (row.multipleLabels) {
      // Prefer a break between members, not in the middle of a coordinate pair.
      const lines: string[] = [];
      const separator = t('isoschizomerSeparator');
      for (const [i, id] of row.hits.entries()) {
        const member = describe(id);
        const entry = i ? member : t('annotationGroup.printLegendEntry', { name: row.text || row.fullText, members: member });
        const part = entry + (i + 1 < row.hits.length ? separator : '');
        const last = lines.length - 1;
        if (last >= 0 && font.textWidth(lines[last] + part, font.fontFamily, fontSize) <= available) lines[last] += part;
        else lines.push(...wrapMapText(part, available, metrics));
      }
      entries.push(lines);
    } else if (row.text !== row.fullText) append(describe(row.hits[0]));
  }
  for (const { layout: track } of layout.tracks) {
    if (track.annotationType === 'cutsite') continue;
    for (const glyph of track.glyphs) {
      if (glyph.truncated && glyph.annotation.drawingId) append(describe(glyph.annotation.drawingId));
    }
  }
  if (entries.length) entries.unshift(wrapMapText(t('annotationGroup.printLegendTitle'), available, metrics));
  const step = Math.ceil(fontSize * 1.5);
  let height = 0;
  const rows = entries.map((lines, index) => {
    const y = height;
    height += step * lines.length;
    return { lines, y, heading: index === 0 };
  });
  return { rows, width, height, step, fontFamily: font.fontFamily, fontSize };
}

export type CircularLegend = ReturnType<typeof circularMapLegend>;

/** Print one SVG line at a time so even a long group can cross a page break. */
export function CircularMapLegend({ legend, paged = false }: { legend: CircularLegend; paged?: boolean }) {
  const { rows, width, step, fontFamily, fontSize } = legend;
  return rows.map(({ y, lines, heading }) => {
    const content = lines.map((line, i) => <text key={i} x={inset} y={fontSize + (paged ? 0 : i * step)}
      fontWeight={heading ? 'bold' : undefined}>{line}</text>);
    return paged ? <div key={y} data-print-label-row={heading ? undefined : ''}>
      {content.map((line, i) => <svg key={i} width={width} height={step} style={{ display: 'block' }}
        fontFamily={fontFamily} fontSize={fontSize} fill="#172334">{line}</svg>)}
    </div> : <g key={y} transform={'translate(0 ' + y + ')'} fontFamily={fontFamily} fontSize={fontSize} fill="#172334">{content}</g>;
  });
}
