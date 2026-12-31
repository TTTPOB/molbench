/** One fitted line of the circular-map centre name. */
export type CenterNameLine = { readonly text: string; readonly fontSize: number };

/** Measures one rendered width in CSS pixels, e.g. through Canvas 2D. */
export type MeasureText = (text: string, fontSize: number) => number;

export const CENTER_NAME_MAX_FONT_SIZE = 14;
export const CENTER_NAME_MIN_FONT_SIZE = 9;
export const CENTER_NAME_MAX_LINES = 3;
/** The centre box stacks the name over the length subtitle; both share one line-height grid. */
export const CENTER_NAME_LINE_HEIGHT = 1.25;

/** Usable half-width of the centre disk: the chord an inscribed square may cover. */
export function centerNameMidWidth(innerRadius: number): number {
  return innerRadius > 0 ? Math.SQRT1_2 * innerRadius : 0;
}

/**
 * Split the name into fragments with the connector each fragment needs: a word after
 * whitespace joins with a space, a fragment after a common separator (- . _ / :) joins
 * with nothing, and a fragment may start a new line at any separator. Every character of
 * the original stays in order and no fragment rewrites its own characters.
 */
export function centerNamePieces(value: string): { readonly text: string; readonly connector: string }[] {
  const pieces: { text: string; connector: string }[] = [];
  let token = '';
  let pendingConnector = '';
  const flushToken = () => {
    if (!token) return;
    const parts = token.split(/(?<=[-_.:/])/).filter(Boolean);
    parts.forEach((part, index) => pieces.push({ text: part, connector: index === 0 ? pendingConnector : '' }));
    token = '';
    pendingConnector = '';
  };
  for (const character of value) {
    if (/\s/.test(character)) { flushToken(); pendingConnector = ' '; continue; }
    token += character;
  }
  flushToken();
  return pieces;
}

export function ellipsize(value: string, available: number, measure: (text: string) => number): string {
  const ellipsis = '…';
  if (measure(value) <= available) return value;
  if (measure(ellipsis) > available) return '';
  let low = 0;
  const characters = Array.from(value);
  let high = characters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (measure(characters.slice(0, middle).join('') + ellipsis) <= available) low = middle;
    else high = middle - 1;
  }
  return characters.slice(0, low).join('') + ellipsis;
}

/**
 * Fit one name into the ring's inner box, already reduced by the subtitle it shares the
 * box with. Try a single line first, then wrap at fragment boundaries while every line —
 * including the last — stays inside the width and the height, then shrink toward the
 * readable floor, and only then ellipsise. The caller keeps the full name in its title.
 */
export function fitCenterName(value: string, availableWidth: number, availableHeight: number,
  measure: MeasureText, maxFontSize: number, maxLines: number): CenterNameLine[] {
  const fontSizeStart = Math.min(maxFontSize, CENTER_NAME_MAX_FONT_SIZE);
  const pieces = centerNamePieces(value);
  for (let fontSize = fontSizeStart; fontSize >= CENTER_NAME_MIN_FONT_SIZE; fontSize -= 1) {
    const lineHeight = fontSize * CENTER_NAME_LINE_HEIGHT;
    if (availableWidth < fontSize || lineHeight > availableHeight) continue;
    // Preferred: the whole name on one line when it fits.
    if (measure(value, fontSize) <= availableWidth) return [{ text: value, fontSize }];
    const lines: CenterNameLine[] = [];
    let line = '';
    let overflowed = false;
    for (const piece of pieces) {
      const candidate = line ? line + piece.connector + piece.text : piece.text;
      if (line && measure(candidate, fontSize) > availableWidth) {
        if (lines.length + 1 >= maxLines || lineHeight * (lines.length + 1) > availableHeight) { overflowed = true; break; }
        lines.push({ text: line, fontSize });
        line = piece.text;
      } else line = candidate;
    }
    // The final line counts against the height too; a clipped last line is never acceptable.
    if (!overflowed && line) {
      if (lineHeight * (lines.length + 1) > availableHeight) overflowed = true;
      else lines.push({ text: line, fontSize });
    }
    if (!overflowed && lines.every(entry => measure(entry.text, fontSize) <= availableWidth)) return lines;
  }
  const fontSize = CENTER_NAME_MIN_FONT_SIZE;
  return [{ text: ellipsize(value, availableWidth, text => measure(text, fontSize)), fontSize }];
}
