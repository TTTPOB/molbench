// One colour per restriction enzyme. Enzymes whose cuts can visually crowd each
// other get different palette colours; enzymes far apart may reuse one. This is
// analysis-layer data: it depends only on the sequence and the displayed enzymes,
// never on zoom, view size, hover or selection, so it runs once per cut-site
// analysis instead of once per render.
//
// Palette: 16 colours chosen by greedy max-min separation in CIEDE2000, scored on
// both the label colour and the cut-mark colour derived from it (row view). Every
// colour reaches at least 4.5:1 with black or white text, and the minimum pairwise
// CIEDE2000 distance is 14 (a just-noticeable difference is about 2.3).
export const ENZYME_COLOR_PALETTE = [
  "#d41111",
  "#00b200",
  "#0099e6",
  "#5900b2",
  "#e6ac00",
  "#ff1ab2",
  "#34b2a7",
  "#1b5998",
  "#8a2849",
  "#e67300",
  "#a4b200",
  "#8a5928",
  "#bf00e6",
  "#1b8398",
  "#981b83",
  "#e6004c"
];

// Two enzymes conflict when any of their site label anchors are within this many
// bases. An enzyme-name chip spans roughly 5-10 bases in the sequence row at the
// default 9 px/base and several chips share one visual cluster when their cuts
// are tens of bases apart; 50 bp is that order of magnitude, and it stays a fixed
// constant because analysis must not depend on the current zoom. On typical
// plasmids it also matches circular-map label spacing (~5 degrees on a 3.5 kb
// circle), so clustered labels get different colours.
export const ENZYME_COLOR_CONFLICT_DISTANCE = 50;

// A site is represented by the coordinate its enzyme name is drawn at: the
// downstream Watson cut boundary for known cuts (row labels and circular labels
// both use it), otherwise its recognition start.
type ColorSite = { topSnipPosition: number | null; recognitionSiteRange: { start: number }; restrictionEnzyme?: { cutKnown?: boolean } };
const siteAnchor = (site: ColorSite): number => typeof site.topSnipPosition === 'number' && Number.isInteger(site.topSnipPosition)
  ? site.topSnipPosition
  : site.recognitionSiteRange.start;

/**
 * Greedy conflict-graph colouring with a deterministic order: enzymes by their
 * first cut boundary, then by name. When every palette colour is taken by a
 * neighbour the next colour in palette order is reused, so dense inputs keep a
 * stable cycle instead of failing.
 *
 * Markers are numeric in this hot path (hundreds of enzymes x thousands of cut
 * boundaries on a real plasmid): neighbours are plain index arrays and the greedy
 * step uses a 16-bit "used colours" mask instead of string sets.
 */
export function assignEnzymeColors(sitesByName: Record<string, ColorSite[]>, sequenceLength: number, circular: boolean): Record<string, string> {
  const entries = Object.entries(sitesByName)
    .filter(([, sites]) =>
      sites && sites.length && sites[0].restrictionEnzyme?.cutKnown !== false)
    .map(([name, sites]) => {
      const anchors = sites.map(siteAnchor);
      return { name, anchors, first: Math.min(...anchors) };
    })
    .sort((a, b) => a.first - b.first || a.name.localeCompare(b.name));
  const count = entries.length;
  if (!count) return {};
  const adjacency = new Uint8Array(count * count);
  const markers: {index:number;position:number}[] = [];
  entries.forEach(({ anchors }, index) => {
    for (const position of anchors) markers.push({ index, position });
  });
  markers.sort((a, b) => a.position - b.position);
  // Circular molecules also compare across the origin: the second copy of every
  // marker makes each wrapped pair one ordinary window scan.
  const ordered = circular
    ? markers.concat(markers.map(({ index, position }) => ({ index, position: position + sequenceLength })))
    : markers;
  const total = markers.length;
  for (let i = 0; i < total; i++) {
    const first = markers[i].index;
    for (let j = i + 1; j < ordered.length; j++) {
      if (ordered[j].position - ordered[i].position > ENZYME_COLOR_CONFLICT_DISTANCE) break;
      const second = ordered[j].index;
      if (second === first) continue;
      adjacency[first * count + second] = 1;
      adjacency[second * count + first] = 1;
    }
  }
  const paletteSize = ENZYME_COLOR_PALETTE.length;
  const colors = new Array(count).fill(-1);
  const result: Record<string, string> = {};
  for (let index = 0; index < count; index++) {
    let used = 0;
    const row = index * count;
    for (let neighbour = 0; neighbour < count; neighbour++) {
      if (adjacency[row + neighbour]) {
        const color = colors[neighbour];
        if (color >= 0) used |= 1 << color;
      }
    }
    let free = 0;
    while (free < paletteSize && (used & (1 << free))) free++;
    colors[index] = free < paletteSize ? free : index % paletteSize;
    result[entries[index].name] = ENZYME_COLOR_PALETTE[colors[index]];
  }
  return result;
}
