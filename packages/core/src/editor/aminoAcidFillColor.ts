// One default fill palette for the translation row. Hues are the upstream
// byHydrophobicity hues (red = most hydrophobic, violet = most hydrophilic),
// so residue order and per-residue identity still read the same; only
// saturation and lightness change, from `hsl(h, 100%, 69%)` to a pale tint
// that lifts the dark AA letters from ~7:1 to 12:1+ contrast instead of
// glaring. No theme, palette switch or setting is added here. The stop codon is
// the one deliberate exception: it keeps a vivid red, because a stop must be
// unmistakable among pale residues.
const PALE_SATURATION = 58;
const PALE_LIGHTNESS = 84;

// Upstream proteinAlphabet[letter].color hues for the standard residues and
// the ambiguity codes that stand for a residue group (B=ND, J=IL, Z=QE).
const RESIDUE_HUE: Record<string, number> = {
  A: 327.3, R: 258.1, N: 268.9, D: 268.9, C: 335.1, E: 268.9, Q: 268.9,
  G: 303.1, H: 272.2, I: 356.9, L: 349.4, K: 264.7, O: 264.7, M: 328.5,
  F: 338.4, P: 289.9, S: 298.6, T: 299.8, U: 0, W: 297.6, Y: 293.2,
  V: 353.6, B: 268.9, J: 352, Z: 268.9,
};

// Stop, deletion and unknown codons keep their meaning: a stop stays the one
// vivid red (black letters on it still read at ~7:1), a gap reads as no
// residue, and X reads as neutral.
const SPECIAL_FILL: Record<string, string> = {
  "*": "hsl(0, 85%, 68%)",
  ".": "hsl(0, 10%, 90%)",
  "-": "hsl(0, 10%, 90%)",
  X: "hsl(60, 30%, 86%)",
};

const residueFill = (value: string) => {
  const hue = RESIDUE_HUE[value];
  return hue == null
    ? null
    : `hsl(${hue}, ${PALE_SATURATION}%, ${PALE_LIGHTNESS}%)`;
};

// The two ends of the ramp, so the menu legend shows this palette, not a copy.
export const HYDROPHOBICITY_LEGEND = {
  hydrophilic: residueFill("R"),
  hydrophobic: residueFill("I")
};

export default function aminoAcidFillColor(value: string, colorType: string, fallbackColor?: string) {
  // "Color by family" is an existing upstream option with its own pastels.
  if (colorType !== "byHydrophobicity") return fallbackColor;
  if (SPECIAL_FILL[value]) return SPECIAL_FILL[value];
  return residueFill(value) || fallbackColor;
}
