// One colour per enzyme drives both its row label and its cut mark. The label
// keeps the enzyme colour as a solid block and picks black or white text; the cut
// mark keeps the same hue but is boosted to a loud tone so it reads as a cut over
// the letters and the grey recognition band.
const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];
// OVE's default cut-site label colours are CSS names; resolve the ones it ships so
// contrast is computed instead of approximated.
const NAMED_COLORS: Record<string, number[]> = {
  salmon: [250, 128, 114],
  lightblue: [173, 216, 230],
  lightgrey: [211, 211, 211]
};
// Only reached for a colour the parser does not understand; slate-500 is visible on
// white and reads as a neutral cut mark instead of an invisible one.
const FALLBACK_COLOR = [100, 116, 139];
const WHITE_GRAPHIC_CONTRAST = 3;
const CUT_SATURATION = 0.8;
const CUT_LIGHTNESS = 0.45;
const cutColorCache = new Map<string | undefined, string>();

function clampChannel(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

export function parseColor(color: string | undefined) {
  if (typeof color !== "string") return null;
  const value = color.trim().toLowerCase();
  if (NAMED_COLORS[value]) return NAMED_COLORS[value];
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/);
  if (hex) {
    const digits = hex[1];
    if (digits.length === 3) return [...digits].map(digit => parseInt(digit, 16) * 17);
    return [0, 2, 4].map(index => parseInt(digits.slice(index, index + 2), 16));
  }
  const rgb = value.match(/^rgba?\(([^)]+)\)$/);
  if (rgb) {
    const channels = rgb[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3).map(Number);
    if (channels.length === 3 && channels.every(Number.isFinite)) return channels.map(clampChannel);
  }
  return null;
}

function hueToChannel(p: number, q: number, t: number) {
  let value = t;
  if (value < 0) value += 1;
  if (value > 1) value -= 1;
  if (value < 1 / 6) return p + (q - p) * 6 * value;
  if (value < 1 / 2) return q;
  if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
  return p;
}

function rgbToHsl([red, green, blue]: number[]) {
  const redUnit = red / 255, greenUnit = green / 255, blueUnit = blue / 255;
  const max = Math.max(redUnit, greenUnit, blueUnit);
  const min = Math.min(redUnit, greenUnit, blueUnit);
  const lightness = (max + min) / 2;
  if (max === min) return [0, 0, lightness];
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  const hue = max === redUnit
    ? ((greenUnit - blueUnit) / delta + (greenUnit < blueUnit ? 6 : 0)) / 6
    : max === greenUnit
      ? ((blueUnit - redUnit) / delta + 2) / 6
      : ((redUnit - greenUnit) / delta + 4) / 6;
  return [hue, saturation, lightness];
}

function hslToRgb(hue: number, saturation: number, lightness: number) {
  if (saturation === 0) return [lightness * 255, lightness * 255, lightness * 255].map(clampChannel);
  const q = lightness < 0.5 ? lightness * (1 + saturation) : lightness + saturation - lightness * saturation;
  const p = 2 * lightness - q;
  return [hue + 1 / 3, hue, hue - 1 / 3].map(value => clampChannel(hueToChannel(p, q, value) * 255));
}

export function luminance([red, green, blue]: number[]) {
  const channel = (value: number) => {
    const scaled = value / 255;
    return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

export function contrastRatio(first: number[], second: number[]) {
  const high = Math.max(luminance(first), luminance(second));
  const low = Math.min(luminance(first), luminance(second));
  return (high + 0.05) / (low + 0.05);
}

// Black or white, whichever reads better on the block; at least one of the two is
// always >= 4.5:1 because a tint cannot be half way to both.
export function labelTextColor(color: string | undefined) {
  const background = parseColor(color);
  if (!background) return "#000000";
  return contrastRatio(background, BLACK) >= contrastRatio(background, WHITE) ? "#000000" : "#ffffff";
}

// Same hue and saturation, darkened until it reads as text on white (WCAG AA body
// text); colours that already do are returned unchanged.
export function legibleOnWhite(color: string) {
  const base = parseColor(color);
  if (!base || contrastRatio(base, WHITE) >= 4.5) return color;
  const [hue, saturation, lightness] = rgbToHsl(base);
  let shade = base;
  for (let next = lightness; contrastRatio(shade, WHITE) < 4.5; next -= 0.01) shade = hslToRgb(hue, saturation, next);
  return '#' + shade.map(channel => channel.toString(16).padStart(2, '0')).join('');
}

// Keep the enzyme hue but make the mark loud: a light tint would otherwise fade into
// the white sequence and the grey recognition band.
export function cutLineColor(color: string | undefined) {
  const cached = cutColorCache.get(color);
  if (cached) return cached;
  const base = parseColor(color) || FALLBACK_COLOR;
  const [hue, saturation, lightness] = rgbToHsl(base);
  let shade = hslToRgb(hue, Math.max(saturation, CUT_SATURATION), Math.min(lightness, CUT_LIGHTNESS));
  let factor = 1;
  while (contrastRatio(shade, WHITE) < WHITE_GRAPHIC_CONTRAST && factor > 0.25) {
    factor -= 0.05;
    shade = shade.map(channel => clampChannel(channel * factor));
  }
  const result = 'rgb(' + shade.join(', ') + ')';
  cutColorCache.set(color, result);
  return result;
}
