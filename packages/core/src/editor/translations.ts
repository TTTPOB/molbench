import type { Annotation } from '@molbench/protocol/schema';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { normalizeLocation } from '@molbench/protocol/coordinates';
import { translateSequenceWindow } from '@molbench/utils/readOnlySequenceProjection';
import { annotations, type ClassifiedTranslation } from './types.ts';
import { createOrfAnalysis, type OrfSettings } from './orfs.ts';

export type TranslationSettings = OrfSettings & { frames: readonly number[] };
const findOrfs = createOrfAnalysis();

export function translationSettings(orfs?: OrfSettings, frames: readonly number[] = []): TranslationSettings {
  return { minimumSize: orfs?.minimumSize ?? Number.MAX_SAFE_INTEGER,
    additionalStartCodons: orfs?.additionalStartCodons ?? false, frames };
}

/** Cache biological facts independently of whether any of their tracks are currently painted. */
export function createTranslationAnalysis() {
  let key = '', result: readonly ClassifiedTranslation[] = [];
  let primary: { key: string; translations: ReturnType<typeof translateSequenceWindow>['translations'] } | undefined;
  return (molecule: SequencedMolecule, settings: TranslationSettings = translationSettings()): readonly ClassifiedTranslation[] => {
    const sequence = molecule.sequence, circular = !!molecule.circular;
    const coding = (a: Annotation) => [a.id, a.location, a.notes?.codon_start, a.notes?.transl_table];
    const codingFeatures = annotations(molecule.features).filter(a => a.type?.toUpperCase() === 'CDS');
    const primaryKey = JSON.stringify([sequence, circular, codingFeatures.map(coding), annotations(molecule.translations).map(coding)]);
    const next = JSON.stringify([primaryKey, settings]);
    if (key === next) return result;
    const features = new Set(codingFeatures.map(a => a.id));
    if (!primary || primary.key !== primaryKey) {
      primary = { key: primaryKey, translations: sequence.length ? translateSequenceWindow(molecule, { start: 0, end: sequence.length }).translations : [] };
    }
    const tracks: ClassifiedTranslation[] = primary.translations.map(annotation => ({ annotation, slivers: annotation.aminoAcids, kind: features.has(annotation.id) ? 'CDS Feature' : 'User Created' }));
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
    key = next;
    // Restore the molecule topology after projecting the full window.
    result = tracks.map(track => ({ ...track, annotation: { ...track.annotation, location: track.annotation.location ? normalizeLocation(track.annotation.location, { length: sequence.length, circular }) : track.annotation.location } }));
    return result;
  };
}
