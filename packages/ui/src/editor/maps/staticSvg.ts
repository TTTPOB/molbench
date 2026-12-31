import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { create } from 'fontkit';
import { Resvg } from '@resvg/resvg-js';
import { SaxesParser } from 'saxes';
import subsetFont from 'subset-font';
import type { Metrics } from '@molbench/core/editor/types';
import type { StaticMapInput } from './staticMapTypes.ts';

const defaultFont = fileURLToPath(new URL('../fonts/NotoSansHans-Regular.otf', import.meta.resolve('@embedpdf/fonts-sc')));

/** Measure, embed and outline the same face; never consult the host's installed fonts. */
export function staticFont(file = defaultFont, fontFamily = 'MolBenchMap') {
  const bytes = readFileSync(file);
  const face = create(bytes);
  if (!('layout' in face)) throw new Error('Expected a single font face: ' + file);
  const widths = new Map<string, number>();
  const textWidth: Metrics['textWidth'] = (text, _family, size) => {
    let width = widths.get(text);
    if (width === undefined) {
      width = face.layout(text).advanceWidth / face.unitsPerEm;
      widths.set(text, width);
    }
    return width * size;
  };
  const fontSize = 14;
  const glyphWidth = Math.max(...Array.from('ACGT', base => textWidth(base, fontFamily, fontSize)));
  const glyphHeight = (face.ascent - face.descent) * fontSize / face.unitsPerEm;
  const metrics: Metrics = { fontFamily, fontSize, glyphWidth, glyphHeight, charWidth: 1, textWidth, version: 0 };
  return { metrics, face, file, bytes };
}

/** Subset only actually painted text, not tooltips, annotation attributes or hidden material. */
function paintedCharacters(svg: string) {
  const characters = new Set<string>();
  const parser = new SaxesParser();
  const stack: string[] = [];
  parser.on('opentag', tag => { stack.push(tag.name); });
  parser.on('closetag', () => { stack.pop(); });
  parser.on('text', text => {
    if (stack.at(-1) === 'text' || stack.at(-1) === 'tspan' || stack.at(-1) === 'textPath') {
      for (const character of text) characters.add(character);
    }
  });
  parser.write(svg).close();
  return [...characters].join('');
}

export async function standaloneSvg(svg: string, font: ReturnType<typeof staticFont>, mode: StaticMapInput['textMode'], metadata: string) {
  const characters = paintedCharacters(svg);
  for (const character of characters) {
    const code = character.codePointAt(0) as number;
    if (!/\s/u.test(character) && !font.face.hasGlyphForCodePoint(code)) {
      throw new Error(font.face.fullName + ' does not cover U+' + code.toString(16).toUpperCase());
    }
  }
  if (mode === 'paths') {
    const outlined = new Resvg(svg, { font: { loadSystemFonts: false, fontFiles: [font.file], defaultFontFamily: font.face.familyName } });
    return outlined.toString().replace(/<svg[^>]*>/, root => root + metadata);
  }
  const subset = await subsetFont(font.bytes, characters, { targetFormat: 'woff2', preserveNameIds: [0, 13, 14] });
  const style = '<style>@font-face{font-family:' + font.metrics.fontFamily + ';src:url(data:font/woff2;base64,'
    + subset.toString('base64') + ') format("woff2")}</style>';
  return svg.replace(/<svg[^>]*>/, root => root + metadata + style);
}
