/** Mature map/alignment scale intervals, shared by every renderer. */
export function massageTickSpacing(spacing: number): number {
  if (spacing < 15) return 10;
  for (const value of [20, 50, 100, 500, 1000, 2000, 5000, 10000, 50000, 100000, 1000000]) {
    if (spacing < value) return value;
  }
  return spacing;
}
