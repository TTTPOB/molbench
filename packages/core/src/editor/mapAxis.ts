import { massageTickSpacing } from './tickSpacing.ts';

/**
 * Backbone and scale geometry shared by the linear and circular maps, in screen pixels.
 * The circular map divides these by its drawing-to-screen scale.
 */
export const mapBackbone = { color: '#202b33', strokeWidth: 1, gap: 4 } as const;

/** Ticks sit on the side of the backbone facing away from annotations; numbers sit beyond them. */
export const mapTicks = { color: '#607080', strokeWidth: 1, length: 4, numberGap: 3, numberFontSize: 11 } as const;

/** Distance from the tick base to the centre of its number. */
export const mapTickNumberOffset = mapTicks.length + mapTicks.numberGap + mapTicks.numberFontSize / 2;

/** Rounded base interval that keeps ticks at least 120 px apart with numbers and 40 px apart without. */
export function mapTickSpacing(pixelsPerBase: number, numbered: boolean): number {
  return massageTickSpacing(Math.ceil((numbered ? 120 : 40) / pixelsPerBase));
}

