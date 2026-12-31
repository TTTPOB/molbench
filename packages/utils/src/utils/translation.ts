import { getAminoAcidDataForEachBaseOfDna as translateProtein, getAminoAcidFromSequenceTriplet } from '@teselagen/sequence-utils';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { getSequenceWithinRange } from '@molbench/utils/coordinates';
export { getMassOfAaString, getAminoAcidStringFromSequenceString, proteinAlphabet } from '@teselagen/sequence-utils';

import type { Annotation } from '@molbench/protocol/schema';
type InclusiveRange = ReturnType<typeof import('@molbench/protocol/coordinates').toOve>;
type TranslationRange = InclusiveRange & Pick<Annotation, 'notes'> & { locations?: InclusiveRange[] };
// Resolve an extracted qualifier once; explicit unparseable input is not a second default.
export function parseCodonStart(raw: unknown) {
  if (raw === undefined || raw === '1' || raw === 1) return 1;
  if (raw === '2' || raw === 2) return 2;
  if (raw === '3' || raw === 3) return 3;
  return null;
}
export function parseTranslationTable(raw: unknown) {
  if (raw === undefined) return 1;
  if (typeof raw === 'string' && /^[1-9]\d*$/.test(raw)) raw = Number(raw);
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0 ? raw : null;
}
type CdsQualifiers = Pick<Annotation, 'notes'> & { codon_start?: unknown; transl_table?: unknown };
const qualifier = (feature: CdsQualifiers, key: 'codon_start' | 'transl_table') => {
  const note = feature.notes?.[key];
  const value = note === undefined ? feature[key] : note;
  return Array.isArray(value) ? value[0] ?? null : value;
};

/** Shared report/row CDS policy; unsupported qualifiers never become a standard-code translation. */
export function cdsTranslationPolicy(feature: CdsQualifiers) {
  const rawStart = qualifier(feature, 'codon_start'), rawTable = qualifier(feature, 'transl_table');
  const codonStart = parseCodonStart(rawStart);
  const translationTable = parseTranslationTable(rawTable);
  const starts = translationTable === 11 ? ['TTG', 'CTG', 'ATT', 'ATC', 'ATA', 'ATG', 'GTG'] : ['TTG', 'CTG', 'ATG'];
  const supported = (translationTable === 1 || translationTable === 11) && codonStart !== null;
  return { rawStart, rawTable, codonStart, translationTable, starts, supported };
}
type CdsPolicy = ReturnType<typeof cdsTranslationPolicy>;

export function translatedCodon(triplet: string, first: boolean, cds?: CdsPolicy): NonNullable<TranslationBase['aminoAcid']> {
  return getAminoAcidFromSequenceTriplet(first && cds?.codonStart === 1 && cds.starts.includes(triplet.toUpperCase()) ? 'ATG' : triplet);
}

// Ephemeral per-base view facts produced below; never document or wire data.
export type TranslationBase = {
  positionInCodon: number | null;
  aminoAcidIndex: number | null;
  fullCodon: boolean | null;
  aminoAcid: ({ value: string } & Record<string, unknown>) | null;
  sequenceIndex: number;
  codonRange: InclusiveRange | null;
};
// Contiguous CDSs do not need per-base exon searches or cloned range objects.
// Keep the established protein implementation for that distinct input.
export function getAminoAcidDataForEachBaseOfDna(sequence: string, forward: boolean, range?: TranslationRange, isProtein = false, cds?: CdsPolicy): TranslationBase[] {
  if (isProtein) return translateProtein(sequence, forward, range, isProtein);
  if (range?.locations?.length) return translateOrderedLocations(sequence, forward, range, range.locations, cds);
  if (!sequence) return [];
  const start = range ? range.start : 0;
  const end = range ? range.end : sequence.length - 1;
  let codingSequence = range ? getSequenceWithinRange(range, sequence) : sequence;
  if (!forward) codingSequence = getReverseComplementSequenceString(codingSequence);
  const length = codingSequence.length;
  const result = new Array<TranslationBase>(length);
  const position = (index: number) => forward
    ? (start + index) % sequence.length
    : (end - index + sequence.length) % sequence.length;
  for (let index = 0; index < length; index += 3) {
    const count = Math.min(3, length - index);
    const aminoAcid = translatedCodon(count === 3 ? codingSequence.slice(index, index + 3) : "xxx", index === 0, cds);
    const first = position(index);
    const last = position(index + count - 1);
    const codonRange = forward ? { start: first, end: last } : { start: last, end: first };
    for (let offset = 0; offset < count; offset++) {
      result[forward ? index + offset : length - index - offset - 1] = {
        aminoAcid,
        positionInCodon: offset,
        aminoAcidIndex: index / 3,
        sequenceIndex: position(index + offset),
        codonRange,
        fullCodon: count === 3
      };
    }
  }
  return result;
}

// INSDC join order is coding order, not a genomic set of exon positions. Keep
// genomic-envelope slots for row rendering, while codons follow that order.
function translateOrderedLocations(sequence: string, forward: boolean, range: TranslationRange, locations: readonly InclusiveRange[], cds?: CdsPolicy): TranslationBase[] {
  if (!sequence) return [];
  const length = sequence.length;
  let positions = locations.flatMap(part => {
    const size = (part.end - part.start + length) % length + 1;
    return Array.from({ length: size }, (_, i) => (part.start + i) % length);
  });
  if (!forward) positions.reverse();
  const qualifier = range.notes?.codon_start;
  const rawStart: unknown = Array.isArray(qualifier) ? qualifier[0] : qualifier;
  const codonStart = cds ? cds.codonStart : parseCodonStart(rawStart);
  if (codonStart === null) return [];
  positions = positions.slice(codonStart - 1);
  const coding = positions.map(position => forward ? sequence[position]
    : getReverseComplementSequenceString(sequence[position])).join('');
  const bases = new Map<number, TranslationBase>();
  for (let index = 0; index < positions.length; index += 3) {
    // The loop guarantees a first base; the final codon uses only its available bases.
    const count = Math.min(3, positions.length - index);
    const codonPositions = positions.slice(index, index + count);
    const fullCodon = count === 3;
    const aminoAcid = translatedCodon(fullCodon ? coding.slice(index, index + 3) : 'xxx', index === 0, cds);
    const first = positions[index], last = positions[index + count - 1];
    const codonRange = forward ? { start: first, end: last } : { start: last, end: first };
    codonPositions.forEach((sequenceIndex, positionInCodon) => bases.set(sequenceIndex, {
      aminoAcid, positionInCodon, aminoAcidIndex: index / 3, sequenceIndex, codonRange, fullCodon,
    }));
  }
  const size = (range.end - range.start + length) % length + 1;
  return Array.from({ length: size }, (_, i) => {
    const sequenceIndex = (range.start + i) % length;
    return bases.get(sequenceIndex) || { aminoAcid: null, positionInCodon: null,
      aminoAcidIndex: null, sequenceIndex, codonRange: null, fullCodon: null };
  });
}
