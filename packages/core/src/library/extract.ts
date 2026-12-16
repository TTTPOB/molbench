import { notesText } from '../notesText.ts';
import { businessErrorData } from '@molbench/protocol/errors';
import type { Location, Molecule } from '@molbench/protocol/schema';
import { parseProjectArchive, isNativeArchiveName } from '../document/projectArchive.ts';
import { CoreError } from '../document/shared.ts';
import { annotationList } from '../document/sequenceDataAnnotations.ts';
import { projectSequenceData } from '../sequenceProjection.ts';
import { referenceSnapshot } from '../document/referenceSnapshot.ts';
import { materialFingerprint, MATERIAL_FINGERPRINT_VERSION } from '../document/materialFingerprint.ts';

// Increment whenever the indexed representation changes.
export const LIBRARY_EXTRACTOR_VERSION = 3 + MATERIAL_FINGERPRINT_VERSION;

export type LibraryExtract = {
  kind: 'molecule' | 'project';
  description: string;
  digestVersion: number;
  fingerprints: { digest: string; reference: boolean }[];
  records: {
    recordIndex: number;
    name: string;
    length: number;
    circular: boolean;
    sequence: string;
    isProtein: boolean;
    annotations: {
      kind: 'feature' | 'part' | 'primer';
      name: string;
      type: string;
      notes: string;
      location: Location;
    }[];
  }[];
  oligos: { name: string; sequence: string }[];
};

// Qualifiers containing biological sequences must never enter the text index.
const SEQUENCE_QUALIFIERS = new Set([
  'translation', 'sequence', 'protein_sequence', 'proteinsequence',
  'dna_sequence', 'rna_sequence', 'nucleotide_sequence', 'bases',
]);

/** Recorded annotation geometry shared by the library index and document overviews. */
export function* mapAnnotations(data: Pick<Molecule, 'features' | 'parts' | 'primers'>, { includeHidden = true } = {}) {
  for (const [collection, kind] of [['features', 'feature'], ['parts', 'part'], ['primers', 'primer']] as const) {
    for (const annotation of annotationList(data[collection] ?? [])) {
      // Native annotations without geometry cannot be shown as map/search hits.
      if (annotation.location && (includeHidden || !annotation.molbench_hidden)) yield { kind, name: annotation.name ?? '', type: annotation.type ?? '', location: annotation.location, notes: annotation.notes };
    }
  }
}

/** Extract only the current native state; deferred archive history stays packed. */
export async function extractLibraryEntry(bytes: Uint8Array, fileName: string): Promise<LibraryExtract> {
  if (!isNativeArchiveName(fileName)) throw new CoreError('INVALID_ARCHIVE_INPUT', undefined);
  const kind = /\.mbmol$/i.test(fileName) ? 'molecule' : 'project';
  const archive = await parseProjectArchive(bytes, { kind, lazy: true });
  const { project, document } = archive;
  const rootMoleculeId = document?.kind === 'molecule' ? document.rootMoleculeId : undefined;
  let reference;
  try { reference = await referenceSnapshot(archive, kind === 'molecule' ? 'MOLECULE_ROOT' : 'PROJECT_TARGET'); }
  catch (error) {
    // A native file may be searchable without a complete, self-contained reference target.
    if (!businessErrorData(error).code.startsWith('REFERENCE_')) throw error;
  }
  const fingerprints = new Map<string, boolean>();
  if (reference) fingerprints.set(reference.digest, true);
  for (const record of project.strategy.sequences) {
    if (!record.molecular_content || record.id === reference?.targetId) continue;
    try {
      const digest = await materialFingerprint({ ...record, molecular_content: record.molecular_content }, project.strategy.primers);
      if (!fingerprints.has(digest)) fingerprints.set(digest, false);
    } catch (error) {
      // A material with a missing primer cannot produce a deep-link digest.
      if (businessErrorData(error).code !== 'REFERENCE_MISSING_PRIMER') throw error;
    }
  }
  return {
    kind, digestVersion: MATERIAL_FINGERPRINT_VERSION, fingerprints: [...fingerprints].map(([digest, reference]) => ({ digest, reference })),
    description: project.strategy.description ?? '',
    records: project.strategy.sequences.flatMap((record, recordIndex) => {
      // Keep the archive ordinal, but lineage-only molecules cannot be opened as search targets.
      if (kind === 'molecule' && record.id !== rootMoleculeId) return [];
      const data = projectSequenceData(project, record.id);
      const isProtein = !!data.isProtein;
      const sequence = data.sequence ?? '';
      const annotations = Array.from(mapAnnotations(data), annotation => ({ ...annotation, notes: notesText(annotation.notes, key => !SEQUENCE_QUALIFIERS.has(key.replace(/^\//, '').toLowerCase())) }));
      return [{ recordIndex, name: data.name ?? '', length: sequence.length, circular: !!data.circular,
        sequence: isProtein ? '' : sequence.toUpperCase(), isProtein, annotations }];
    }),
    oligos: project.strategy.primers.map(primer => ({ name: primer.name ?? '', sequence: primer.sequence.toUpperCase() })),
  };
}
