import type { Annotation, Molecule, Source, SourceInput } from '@molbench/protocol/schema';

import { diff_match_patch } from '@dmsnell/diff-match-patch';
import { assemblyFragmentCoordinates } from '@molbench/utils/transformCoords';
import { fromInsdc, rangeLength, validateLocation } from '@molbench/utils/coordinates';

type SequencedMolecule = Molecule & { sequence: string };
type SourceCut = NonNullable<Source['left_edge']>;
type PositionedCut = SourceCut & { boundary: NonNullable<SourceCut['boundary']>; overhang: NonNullable<SourceCut['overhang']> };
type PositionalSource = Source & { input: NonNullable<Source['input']>; left_edge?: PositionedCut | null; right_edge?: PositionedCut | null };
type SequenceGeometry = Pick<SequencedMolecule, 'sequence' | 'circular'>;
type IdentityInput = { id: SourceInput['sequence']; before: SequenceGeometry; after: SequenceGeometry };
type PointMap = (point: number) => number;

const modulo = (value: number, length: number) => ((value % length) + length) % length;
const rotate = (dna: string, start: number) => dna.slice(start) + dna.slice(0, start);
const reverse = (dna: string) => [...dna].reverse().join('');
const differ = new diff_match_patch();
// A timed-out diff silently replaces the remainder; identity must not depend on CPU load.
differ.Diff_Timeout = 0;

function occurrences(dna: string, anchor: string, circular: Molecule['circular']) {
  const subject = circular ? dna + dna : dna, positions = [];
  let at = subject.indexOf(anchor);
  while (at !== -1 && at < dna.length) {
    positions.push(at);
    at = subject.indexOf(anchor, at + 1);
  }
  return positions;
}

// Align only this step's complete inputs. Circular inputs first share an unchanged
// anchor; all occurrences of that anchor remain alternatives, never an index tie-break.
export function inputMaps(before: SequenceGeometry, after: SequenceGeometry): PointMap[] {
  const oldDNA = before.sequence.toUpperCase(), newDNA = after.sequence.toUpperCase();
  if (!oldDNA.length || !newDNA.length || !!before.circular !== !!after.circular) return [];
  if (oldDNA === newDNA) return [(point: number) => point];
  let frames: Array<[number, number]> = [[0, 0]];
  if (before.circular) {
    const runs = differ.diff_main(oldDNA, newDNA + newDNA, false).filter(diff => diff[0] === 0);
    const longest = runs.reduce((length, diff) => Math.max(length, diff[1].length), 0);
    if (!longest) return [];
    const anchors = new Set(runs.filter(diff => diff[1].length === longest).map(diff => diff[1].slice(0, newDNA.length)));
    const uniqueFrames = new Map<string, [number, number]>();
    for (const anchor of anchors) for (const oldStart of occurrences(oldDNA, anchor, true)) {
      for (const newStart of occurrences(newDNA, anchor, true)) uniqueFrames.set(oldStart + ':' + newStart, [oldStart, newStart]);
    }
    frames = [...uniqueFrames.values()];
  }
  const maps: Array<{ cost: number; map: PointMap }> = [];
  for (const [oldStart, newStart] of frames) {
    const oldText = rotate(oldDNA, oldStart), newText = rotate(newDNA, newStart);
    // Opposite traversal exposes insertion/deletion placement ties in repeated DNA.
    for (const backward of [false, true]) {
      const delta = differ.diff_main(backward ? reverse(oldText) : oldText, backward ? reverse(newText) : newText, false);
      const cost = delta.reduce((total, diff) => total + (diff[0] === 0 ? 0 : diff[1].length), 0);
      maps.push({ cost, map: (point: number) => {
        let position = before.circular ? modulo(point - oldStart, oldDNA.length) : point;
        if (backward) position = oldDNA.length - position;
        let mapped = differ.diff_xIndex(delta, position);
        if (backward) mapped = newDNA.length - mapped;
        return after.circular ? modulo(mapped + newStart, newDNA.length) : mapped;
      } });
    }
  }
  const best = maps.reduce((cost, item) => Math.min(cost, item.cost), Infinity);
  return maps.filter(item => item.cost === best).map(item => item.map);
}

function mappedEdge(edge: PositionalSource['left_edge'], candidate: PositionalSource['left_edge'], map: PointMap, size: number, circular: Molecule['circular']) {
  if (!edge || !candidate) return !edge && !candidate;
  const expected = map(edge.boundary.position);
  const actual = circular ? modulo(candidate.boundary.position, size) : candidate.boundary.position;
  return expected === actual && edge.overhang === candidate.overhang
    && edge.enzyme === candidate.enzyme;
}

function locationPoints(value: NonNullable<SourceInput['left_location']>, size: number, circular: Molecule['circular']) {
  const location = fromInsdc(value, { length: size, circular: !!circular });
  const first = location.parts[0], last = location.parts[location.parts.length - 1];
  return [first.span ? first.span.start : first.boundary.position, last.span ? last.span.end : last.boundary.position];
}

function mappedLocation(before: SourceInput['left_location'], after: SourceInput['left_location'], map: PointMap, oldSize: number, newSize: number, circular: Molecule['circular']) {
  if (before == null || after == null) return before == null && after == null;
  const oldPoints = locationPoints(before, oldSize, circular), newPoints = locationPoints(after, newSize, circular);
  if (oldPoints.length !== 2 || newPoints.length !== 2) return false;
  return oldPoints.every((point, index) => map(point) === (circular ? modulo(newPoints[index], newSize) : newPoints[index]));
}

// A fragment's coordinates are in its oriented input. Consecutive fragments
// share the right/left overlap, so it contributes only once to product offsets.
function productFrames(source: PositionalSource, inputs: IdentityInput[], side: 'before' | 'after', output: SequencedMolecule) {
  const byId = new Map(inputs.map(input => [input.id, input[side]]));
  if (source.type === 'RestrictionEnzymeDigestionSource') {
    const ref = source.input[0], data = byId.get(ref.sequence);
    if (!data) return [];
    const start = source.left_edge ? source.left_edge.boundary.position - Math.max(0, source.left_edge.overhang) : 0;
    return [{ id: ref.sequence, start, offset: 0, span: output.sequence.length, reverse: false, data }];
  }
  let offset = 0;
  return source.input.flatMap(ref => {
    const data = byId.get(ref.sequence);
    if (!data) return [];
    const { location, advance } = assemblyFragmentCoordinates(ref, data.sequence.length, data.circular);
    const first = location.parts[0], start = first.span ? first.span.start : first.boundary.position;
    const span = rangeLength(location, { length: data.sequence.length, circular: !!data.circular });
    const frame = { id: ref.sequence, start, offset, span,
      reverse: !!ref.reverse_complemented, data };
    offset += advance;
    return [frame];
  });
}

// Project an annotation through this step's recorded input fragments, using the
// exact same input diff/origin mappings as product identity. Never diff the old
// and new products to guess a shift through PCR/assembly. Primer tails participate
// as unchanged physical inputs, so PCR product offsets include them too.
export function productAnnotationPositions({ original, source, inputs, before, after, annotation, coordinateMaps }: {
  original: PositionalSource; source: PositionalSource; inputs: IdentityInput[]; before: SequencedMolecule; after: SequencedMolecule;
  annotation: Pick<Annotation, 'location'>; coordinateMaps?: Map<IdentityInput['id'], PointMap[]>;
}) {
  const location = validateLocation(annotation.location, { length: before.sequence.length, circular: !!before.circular });
  const parts = location.parts;
  const oldFrames = productFrames(original, inputs, 'before', before);
  const newFrames = productFrames(source, inputs, 'after', after);
  const mapped = [];
  for (const frame of oldFrames) {
    const next = newFrames.find(candidate => candidate.id === frame.id && candidate.reverse === frame.reverse);
    const input = inputs.find(input => input.id === frame.id);
    if (!next || !input) continue;
    const orientedPoint = (point: number) => {
      let local = point - frame.offset;
      if (before.circular && (local < 0 || local > frame.span)) local = modulo(local, before.sequence.length);
      return local >= 0 && local <= frame.span ? frame.start + local : null;
    };
    const points = parts.map(part => part.span ? [orientedPoint(part.span.start), orientedPoint(part.span.end)] : [orientedPoint(part.boundary.position)]);
    if (!points.every((pair): pair is number[] => pair.every(point => point !== null))) continue;
    for (const map of coordinateMaps?.get(input.id) ?? inputMaps(input.before, input.after)) {
      const project = (point: number) => {
        const canonical = frame.reverse ? frame.data.sequence.length - point : point;
        const updated = map(frame.data.circular ? modulo(canonical, frame.data.sequence.length) : canonical);
        let local = (next.reverse ? next.data.sequence.length - updated : updated) - next.start;
        if (next.data.circular) {
          // An opened circular input can include the same coordinates twice.
          // Preserve the occurrence within that fragment instead of wrapping the
          // terminal copy back to the first turn of the product.
          const turn = Math.floor((point - frame.start) / frame.data.sequence.length);
          local = modulo(local, next.data.sequence.length) + turn * next.data.sequence.length;
        }
        if (local < 0 || local > next.span) return null;
        const result = next.offset + local;
        return after.circular ? modulo(result, after.sequence.length) : result;
      };
      const projected = points.map(pair => pair.map(project));
      if (!projected.every((pair): pair is number[] => pair.every(point => point !== null))) continue;
      mapped.push({ location: { operator: location.operator, parts: projected.map(([start, end], i) => {
        const part = parts[i];
        if (part.boundary) return { boundary: { position: start }, strand: part.strand };
        if (after.circular && (end < start || (end === start && part.span.end > part.span.start))) end += after.sequence.length;
        return { span: { start, end }, strand: part.strand };
      }) } });
    }
  }
  // With unchanged DNA, annotation locations are already in the same product
  // frame, including annotations spanning several assembly inputs. No alignment
  // (or arbitrary repeat placement) is needed for that identity mapping.
  if (before.sequence.toUpperCase() === after.sequence.toUpperCase() && !!before.circular === !!after.circular) {
    return [{ location: structuredClone(location) }];
  }
  return [...new Map(mapped.map(position => [JSON.stringify(position), position])).values()];
}

// Return null only when the source has no positional identity contract. A present
// contract is checked even for one remaining candidate: a lost site must not silently
// select another product just because all alternatives disappeared.
export function locateProduct<Candidate extends { source: PositionalSource }>({ original, candidates, products, inputs }: {
  original: PositionalSource; candidates: Candidate[]; products: { source: PositionalSource }[]; inputs: IdentityInput[];
}) {
  const restriction = original.type === 'RestrictionEnzymeDigestionSource';
  const pcr = original.type === 'PCRSource';
  const positioned = inputs.filter(({ id }) => original.input.some(ref => ref.sequence === id
    && (ref.left_location != null || ref.right_location != null)));
  if (!restriction && (!positioned.length || (!pcr && candidates.length < 2))) return null;
  if (restriction && ![original.left_edge, original.right_edge].some(edge => Number.isInteger(edge?.boundary.position))) return null;
  const used = restriction ? inputs.slice(0, 1) : positioned;
  if (!used.length) return { matches: [], reason: 'INPUT_COORDINATES_UNAVAILABLE' };
  if (restriction && [original.left_edge, original.right_edge].some(edge => edge && (edge.boundary.position < 0 || edge.boundary.position > used[0].before.sequence.length)))
    return { matches: [], reason: 'INPUT_COORDINATES_UNAVAILABLE' };
  let matches = candidates;
  for (const { id, before, after } of used) {
    const maps = inputMaps(before, after);
    if (!maps.length) return { matches: [], reason: 'INPUT_COORDINATES_UNAVAILABLE' };
    const alternatives = maps.map(map => candidates.filter(candidate => {
      if (restriction) return (['left_edge', 'right_edge'] as const).every(side => mappedEdge(original[side], candidate.source[side], map, after.sequence.length, after.circular));
      const expected = original.input.filter(ref => ref.sequence === id);
      const actual = candidate.source.input.filter(ref => ref.sequence === id);
      return expected.length === actual.length && expected.every((ref, index) => {
        const oriented = ref.reverse_complemented ? (point: number) => {
          const mapped = after.sequence.length - map(before.sequence.length - point);
          return after.circular ? modulo(mapped, after.sequence.length) : mapped;
        } : map;
        return (['left_location', 'right_location'] as const).every(side => mappedLocation(ref[side], actual[index][side], oriented, before.sequence.length, after.sequence.length, after.circular));
      });
    }));
    const union = new Set(alternatives.flat());
    // If equally good mappings disagree, no arbitrary alignment may decide identity.
    if (alternatives.some(entries => entries.length !== union.size)) return { matches: [...union], reason: 'INPUT_ALIGNMENT_AMBIGUOUS' };
    matches = matches.filter(candidate => union.has(candidate));
    if (!matches.length && restriction) {
      const survivingSides = (['left_edge', 'right_edge'] as const).every(side => maps.every(map =>
        products.some(candidate => (['left_edge', 'right_edge'] as const).some(actualSide => mappedEdge(original[side], candidate.source[actualSide], map, after.sequence.length, after.circular)))));
      return { matches: [], reason: survivingSides ? 'FRAGMENT_SPLIT_BY_NEW_CUT' : 'CUT_SITE_CHANGED' };
    }
    if (!matches.length && pcr) return { matches: [], reason: 'PRIMER_BINDING_CHANGED' };
  }
  return { matches, reason: matches.length > 1 ? 'MULTIPLE_POSITIONAL_PRODUCTS' : 'NO_POSITIONAL_PRODUCT' };
}
