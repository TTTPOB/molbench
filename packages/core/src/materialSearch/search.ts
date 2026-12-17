import { notesText } from '../notesText.ts';
import { normalizeRelPath } from '@molbench/protocol';
import type { LibraryHitSource, LibrarySearchParams } from '@molbench/protocol';
import { dnaNonEmpty, concreteDna } from '@molbench/utils/sequenceValidation';
import { splitSpan, validateSpan } from '@molbench/protocol/coordinates';
import { businessError } from '@molbench/protocol/errors';
import { t } from '@molbench/i18n/runtime';
import type { Molecule, MoleculeRecord, LocationPart } from '@molbench/protocol/schema';
import { findSequenceMatches } from '@teselagen/sequence-utils';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';

export const SEARCH_COORDINATES = 'canonical ordered Location; spans are 0-based half-open and unrolled';
type SearchMolecule = Pick<Molecule, 'sequence' | 'isProtein' | 'name' | 'circular' | 'features' | 'primers'> & Partial<Pick<Molecule, 'type'>>;
type SearchRecordInput = {
  data?: SearchMolecule | null;
  sequenceData?: SearchMolecule | null;
  key?: string;
  documentKey?: string;
  sequenceId?: MoleculeRecord['id'];
  projectSequenceId?: MoleculeRecord['id'];
  path?: string;
  fileName?: string;
  name?: string;
  recordIndex?: number;
  recordName?: Molecule['name'];
  origin?: string;
  text?: string;
};

const normalizeMotif = (query: string) => query.replace(/\s/g, '');

/** Auto detection is shared by the local scopes, library worker and viewport controls. */
export const autoSearchesSequence = (query: string) => {
  const motif = normalizeMotif(query);
  return motif.length >= 10 && dnaNonEmpty.test(motif);
};
export const searchesSequence = (mode: string, query: string) => mode === 'motif' || mode === 'auto' && autoSearchesSequence(query);

export function validateSearchQuery({ query, mode = 'motif', mismatches = 0, strands = 'both', ambiguous = false }: {
  query?: unknown;
  mode?: string;
  mismatches?: number;
  strands?: string;
  ambiguous?: boolean;
}, maxMismatches = 10) {
  const value = String(query || '').trim();
  if (!value) throw businessError('SEARCH_MISSING_QUERY');
  if (!['auto', 'motif', 'text'].includes(mode)) throw businessError('SEARCH_INVALID_TYPE');
  if (!['both', 'forward', 'reverse'].includes(strands)) throw businessError('SEARCH_INVALID_DIRECTION');
  const motif = normalizeMotif(value);
  if (searchesSequence(mode, value)) {
    if (!dnaNonEmpty.test(motif)) throw businessError('SEARCH_INVALID_MOTIF');
    if (!Number.isInteger(mismatches) || mismatches < 0 || mismatches > maxMismatches) throw businessError('SEARCH_INVALID_MISMATCHES');
    if (mismatches >= motif.length && mismatches > 0) throw businessError('SEARCH_EXCESSIVE_MISMATCHES');
    if (mismatches && (ambiguous || !concreteDna.test(motif))) throw businessError('SEARCH_IUPAC_MISMATCHES');
  }
  return { query: mode === 'motif' ? motif.toUpperCase() : value, mode, mismatches, strands, ambiguous };
}
/** Validate the library scope once before dispatching its database/sequence scan. */
export function validateLibrarySearchQuery(params: LibrarySearchParams, rootCount: number) {
  const request = validateSearchQuery({ ...params, mode: params.mode ?? 'auto' }, 3);
  if (params.folder !== undefined && rootCount !== 1) throw businessError('LIBRARY_FOLDER_REQUIRES_ONE_ROOT');
  const folder = params.folder === undefined ? undefined : normalizeRelPath(params.folder);
  const limit = params.limit ?? 200;
  if (!Number.isSafeInteger(limit) || limit < 1) throw businessError('LIBRARY_SEARCH_INVALID_LIMIT');
  const motif = searchesSequence(request.mode, request.query) ? { ...request, query: normalizeMotif(request.query).toUpperCase() } : null;
  return { ...request, folder, limit, motif, includeMap: params.includeMap };
}

export type ValidatedLibrarySearch = ReturnType<typeof validateLibrarySearchQuery>;

export function hitLocation(start: number, length: number, sequenceLength: number, strand: LocationPart['strand'] = 1) {
  return { operator: 'join' as const, parts: [{ span: validateSpan({ start, end: start + length }, { length: sequenceLength, circular: true }), strand }] };
}
export type MotifHit = {
  location: ReturnType<typeof hitLocation>;
  strand: 1 | -1;
  mismatches: number;
  mismatchPositions: number[];
};

/** Search plain DNA; the optional cap bounds returned hits, never the complete count. */
export function findMotifHits(sequence: string, circular: boolean, request: ReturnType<typeof validateSearchQuery>, maxHits = Infinity): { hits: MotifHit[]; total: number } {
  sequence = sequence.toUpperCase();
  const length = request.query.length;
  if (!sequence || !length || length > sequence.length) return { hits: [], total: 0 };
  const target = circular ? sequence + sequence.slice(0, length - 1) : sequence;
  const limit = circular ? sequence.length : sequence.length - length + 1;
  const cap = Math.max(0, Math.floor(maxHits));
  const hits: MotifHit[] = [];
  let total = 0;
  const orientations: Array<1 | -1> = request.strands === 'both' ? [1, -1] : [request.strands === 'reverse' ? -1 : 1];
  for (const strand of orientations) {
    const query = strand === 1 ? request.query : getReverseComplementSequenceString(request.query).toUpperCase();
    let retained = 0;
    const accept = (start: number, mismatchPositions: number[]) => {
      total++;
      // Each strand contributes at most cap hits to the globally sorted prefix.
      if (retained >= cap) return;
      retained++;
      hits.push({ location: hitLocation(start, length, sequence.length, strand), strand, mismatches: mismatchPositions.length,
        mismatchPositions: strand === 1 ? mismatchPositions : mismatchPositions.map(position => length - 1 - position).sort((a, b) => a - b) });
    };
    if (request.ambiguous) {
      const matches: Array<{ start: number }> = findSequenceMatches(sequence, query, { isCircular: circular, isAmbiguous: true, searchReverseStrand: false });
      for (const match of matches) accept(match.start, []);
    } else if (!request.mismatches) {
      for (let start = target.indexOf(query); start >= 0 && start < limit; start = target.indexOf(query, start + 1)) accept(start, []);
    } else {
      // With m substitutions, at least one of m+1 disjoint seeds is exact.
      const candidates = new Set<number>();
      const seedCount = request.mismatches + 1;
      for (let seedIndex = 0; seedIndex < seedCount; seedIndex++) {
        const offset = Math.floor(seedIndex * length / seedCount);
        const seed = query.slice(offset, Math.floor((seedIndex + 1) * length / seedCount));
        for (let found = target.indexOf(seed, offset); found >= 0 && found - offset < limit; found = target.indexOf(seed, found + 1)) candidates.add(found - offset);
      }
      for (const start of [...candidates].sort((a, b) => a - b)) {
        const mismatchPositions: number[] = [];
        for (let position = 0; position < length; position++) {
          if (query[position] !== target[start + position]) {
            mismatchPositions.push(position);
            if (mismatchPositions.length > request.mismatches) break;
          }
        }
        if (mismatchPositions.length <= request.mismatches) accept(start, mismatchPositions);
      }
    }
  }
  hits.sort((a, b) => a.location.parts[0].span.start - b.location.parts[0].span.start || b.strand - a.strand);
  return { hits: hits.slice(0, cap), total };
}

export function searchRecord(record: SearchRecordInput, options: Parameters<typeof validateSearchQuery>[0], maxMotifHits = Infinity) {
  const request = validateSearchQuery(options);
  const data = record.data || record.sequenceData;
  const origin = { key: record.key, documentKey: record.documentKey, sequenceId: record.sequenceId, projectSequenceId: record.projectSequenceId, path: record.path || record.fileName || record.name || '', fileName: record.fileName, recordIndex: record.recordIndex ?? 0, recordName: record.recordName || data?.name || record.name || '', origin: record.origin || 'opened' };
  const fields: { source: LibraryHitSource; field: string; text: string; annotationIndex?: number; annotationName?: string | null; notes?: unknown }[] = [
    { source: 'filePath', field: 'file', text: record.path || record.fileName || '' },
    { source: 'materialName', field: 'record', text: origin.recordName },
    { source: 'note', field: 'content', text: record.text || '' },
    ...[...Object.values(data?.features || {}), ...Object.values(data?.primers || {})].flatMap((annotation, annotationIndex) => [
      { source: annotation.type === 'primer_bind' ? 'primerName' as const : 'featureName' as const, field: 'annotation', annotationIndex, text: annotation.name || '' },
      { source: 'annotationType' as const, field: 'annotation', annotationIndex, annotationName: annotation.name, text: annotation.type || '' },
      { source: 'note' as const, field: 'annotation', annotationIndex, annotationName: annotation.name, notes: annotation.notes, text: JSON.stringify(annotation.notes || {}) },
    ]),
  ];
  const textHits = request.mode === 'motif' ? [] : fields.flatMap(field => {
    const textOffset = field.text.toLocaleLowerCase().indexOf(request.query.toLocaleLowerCase());
    if (textOffset < 0) return [];
    // Keep matching and offsets on the original field; format before clipping a note for display.
    const display = 'notes' in field ? notesText(field.notes) : field.text;
    const offset = display === field.text ? textOffset : display.toLocaleLowerCase().indexOf(request.query.toLocaleLowerCase());
    const start = Math.max(0, offset - 40);
    const excerpt = display.slice(start, start + 180);
    return [{ ...origin, kind: 'text' as const, source: field.source, field: field.field, textOffset,
      annotationIndex: field.annotationIndex, annotationName: field.annotationName && !excerpt.includes(field.annotationName) ? field.annotationName : undefined,
      line: field.field === 'content' ? field.text.slice(0, textOffset).split('\n').length : undefined,
      excerpt, noteSyntaxMatch: offset < 0 ? request.query : undefined }];
  });
  if (!searchesSequence(request.mode, request.query)) return textHits;
  if (data?.isProtein || data?.type === 'PROTEIN') {
    if (request.mode === 'auto') return textHits;
    throw businessError('SEARCH_PROTEIN_EXCLUDED');
  }
  const motif = validateSearchQuery({ ...request, mode: 'motif' });
  const sequence = String(data?.sequence || '').toUpperCase();
  const motifHits = findMotifHits(sequence, !!data?.circular, motif, maxMotifHits).hits.map(({ location, strand, mismatches, mismatchPositions }) => {
    const segments = splitSpan(location.parts[0].span, { length: sequence.length, circular: !!data?.circular });
    const bases = segments.map(segment => sequence.slice(segment.start, segment.end)).join('');
    return { ...origin, kind: 'motif' as const, source: 'sequence' as const, location, coordinateContext: { length: sequence.length, circular: !!data?.circular }, length: motif.query.length, mismatches, mismatchPositions, matchedSequence: strand === 1 ? bases : getReverseComplementSequenceString(bases).toUpperCase(), coordinateConvention: SEARCH_COORDINATES };
  });
  return [...motifHits, ...textHits];
}

export function searchRecords(records: readonly SearchRecordInput[], options: Parameters<typeof validateSearchQuery>[0], { scopeLabel = t('collab:search.defaultScope'), maxResults = 500 } = {}) {
  const request = validateSearchQuery(options);
  const hits: ReturnType<typeof searchRecord>[number][] = [];
  const errors: { path?: string; recordIndex?: number; message: string }[] = [];
  const result = { scopeLabel, request, hits, searchedRecords: 0, errors, truncated: false, coordinateConvention: SEARCH_COORDINATES, externalSubmission: false };
  for (const record of records) {
    try {
      // One extra hit distinguishes an exact fit from a truncated prefix.
      const remaining = Math.max(0, maxResults - result.hits.length);
      const hits = searchRecord(record, request, remaining + 1);
      result.searchedRecords++;
      if (hits.length > remaining) result.truncated = true;
      result.hits.push(...hits.slice(0, remaining));
    } catch (cause) { result.errors.push({ path: record.path || record.name, recordIndex: record.recordIndex ?? 0, message: cause instanceof Error ? cause.message : String(cause) }); }
  }
  return result;
}
export function searchSummary(result: ReturnType<typeof searchRecords> & { scannedFiles?: number; skipped?: readonly unknown[] }) {
  const coverage = t('collab:search.checkedRecords', { v1: result.scopeLabel, v2: result.searchedRecords, v3: result.scannedFiles !== undefined ? t('collab:search.fileCount', { v1: result.scannedFiles }) : '' });
  return t('collab:search.summary', { v1: coverage, v2: result.hits.length ? t('collab:search.hits', { v1: result.hits.length }) : t('collab:search.noHits'), v3: result.truncated ? t('collab:search.truncated') : '', v4: result.errors.length ? t('collab:search.failures', { v1: result.errors.length }) : '', v5: result.skipped?.length ? t('collab:search.uncheckedFiles', { v1: result.skipped.length }) : '' });
}
