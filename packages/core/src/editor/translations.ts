import type { Annotation } from '@molbench/protocol/schema';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { normalizeLocation } from '@molbench/protocol/coordinates';
import { translateSequenceWindow } from '@molbench/utils/readOnlySequenceProjection';
import { annotations, type FrozenTranslations, type TranslationTrack } from './types.ts';
import { createOrfAnalysis, type OrfSettings } from './orfs.ts';

export type TranslationKind = 'CDS Feature' | 'User Created' | 'ORF' | 'Frame' | 'AA Search Match';
export type ClassifiedTranslation = TranslationTrack & { kind: TranslationKind };
export type TranslationSettings = OrfSettings & { frames: readonly number[] };
const findOrfs = createOrfAnalysis();

/** Cache biological facts independently of whether any of their tracks are currently painted. */
export function createTranslationAnalysis() {
  let key = '', supplied: FrozenTranslations | undefined, result: readonly ClassifiedTranslation[] = [];
  let primary: { key:string; supplied:FrozenTranslations|undefined; value:FrozenTranslations }|undefined;
  return (molecule: SequencedMolecule, settings: TranslationSettings, frozen?: FrozenTranslations): readonly ClassifiedTranslation[] => {
    const sequence = molecule.sequence, circular = !!molecule.circular;
    const coding = (a: Annotation) => [a.id, a.location, a.notes?.codon_start, a.notes?.transl_table];
    const primaryKey = JSON.stringify([sequence, circular, annotations(molecule.features).filter(a => a.type?.toUpperCase() === 'CDS').map(coding), annotations(molecule.translations).map(coding)]);
    const next = JSON.stringify([primaryKey, settings]);
    if (key === next && supplied === frozen) return result;
    const features = new Set(annotations(molecule.features).filter(a => a.type?.toUpperCase() === 'CDS').map(a => a.id));
    if (!primary || primary.key !== primaryKey || primary.supplied !== frozen) {
      primary = { key:primaryKey, supplied:frozen, value:frozen ?? (sequence.length ? translateSequenceWindow(molecule, { start: 0, end: sequence.length }) : { translations: [] }) };
    }
    const tracks: ClassifiedTranslation[] = primary.value.translations.map((annotation: FrozenTranslations['translations'][number]) => ({ annotation, slivers: annotation.aminoAcids, kind: features.has(annotation.id) ? 'CDS Feature' : 'User Created' }));
    const derived: Annotation[] = settings.minimumSize > sequence.length ? [] : findOrfs(molecule, settings).map(orf => ({ ...orf.annotation, translationType: 'ORF' }));
    if (sequence.length) for (const frame of settings.frames) {
      const offset = frame > 0 ? frame - 1 : frame + 1;
      const start = circular ? (offset + sequence.length) % sequence.length : frame > 0 ? offset : 0;
      const end = circular ? start + sequence.length : frame > 0 ? sequence.length : sequence.length + offset;
      if (end > start) derived.push({ id: 'frame:' + frame, translationType: 'Frame', location: { operator: 'join', parts: [{ span: { start, end }, strand: frame > 0 ? 1 : -1 }] } });
    }
    if (sequence.length && derived.length) {
      const translated = translateSequenceWindow({ ...molecule, features: [], translations: derived }, { start: 0, end: sequence.length });
      const kinds = new Map(derived.map(a => [a.id, a.translationType]));
      for (const annotation of translated.translations) tracks.push({ annotation, slivers: annotation.aminoAcids, kind: kinds.get(annotation.id) === 'Frame' ? 'Frame' : 'ORF' });
    }
    key = next; supplied = frozen;
    // A full-template analysis keeps the molecule topology, unlike a clipped reference window.
    result = tracks.map(track => ({ ...track, annotation: { ...track.annotation, location: track.annotation.location ? normalizeLocation(track.annotation.location, { length: sequence.length, circular }) : track.annotation.location } }));
    return result;
  };
}
