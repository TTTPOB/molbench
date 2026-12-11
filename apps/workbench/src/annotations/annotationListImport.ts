import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { metadataLossNotices } from '@molbench/utils/metadataLosses';
import Papa from 'papaparse';
import { fromOve, sequenceDataToOve } from '@molbench/utils/coordinates';
import { readMaterialFile } from '../files/readMaterialFile.ts';
import { transformAnnotationLocation } from '@molbench/utils/canonicalSequenceEdits';
import { autoAnnotate } from '@teselagen/sequence-utils';
import { convertApELikeRegexToRegex, getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { getFeatureTypes } from '@molbench/utils/annotatedSequence';
import { getSequenceWithinRange } from '@molbench/utils/coordinates';

import type { Annotation, Molecule } from '@molbench/protocol/schema';
import { validateSpanShape, validateLocation } from '@molbench/protocol/coordinates';

type ListSource = { fileName: string; line?: number; recordIndex?: number; recordName?: Molecule['name']; featureIndex?: number; featureName?: Annotation['name'] };
type RawEntry = Pick<Annotation, 'name' | 'type' | 'notes' | 'color' | 'location'> & { sequence?: Molecule['sequence'] };
type ListEntry = RawEntry & { sequence: string; name: string; type: string; source: ListSource; key: string };
type ListIssue = Partial<ReturnType<typeof metadataLossNotices>[number]> & { kind?: string; source?: ListSource; message?: string; column?: string; type?: Annotation['type']; count?: number };
type ParsedList = { entries: ListEntry[]; errors: ListIssue[]; warnings: ListIssue[]; mode: string };
type NativeMatch = Parameters<typeof fromOve>[0] & { id: string; strand: 1 | -1 };
type MatchTemplate = Pick<Molecule, 'circular' | 'features'> & { sequence: string };

const list = <Item,>(value: Item[] | Record<string, Item> | null | undefined): Item[] => Array.isArray(value) ? value : Object.values(value || {});
const featureTypes = getFeatureTypes();
const normalizeType = (value: unknown) => featureTypes.find(type => type.toLowerCase() === String(value || 'misc_feature').toLowerCase());
// GenBank qualifiers retain a language-neutral file/record reference, not UI copy.
const sourceReference = (source: ListSource) => source.line !== undefined ? source.fileName + ':' + source.line
  : [source.fileName, source.recordName || 'record-' + source.recordIndex,
    ...(source.featureIndex === undefined ? [] : [source.featureName || 'annotation-' + source.featureIndex])].join(' / ');

// File adapters supply motifs and provenance facts; the UI formats diagnostics.
export async function parseAnnotationList(text: string, { fileName, genbankMode = 'features' }: { fileName?: string; genbankMode?: string } = {}): Promise<ParsedList> {
  const entries: ListEntry[] = [], errors: ListIssue[] = [], warnings: ListIssue[] = [];
  const add = (entry: RawEntry, source: ListSource) => {
    const sequence = String(entry.sequence || '').trim().toUpperCase();
    const type = normalizeType(entry.type);
    if (!entry.name?.trim()) { errors.push({ kind: 'missingName', source }); return; }
    if (!sequence || !dnaNonEmpty.test(sequence)) { errors.push({ kind: 'invalidSequence', source }); return; }
    if (!type) { errors.push({ kind: 'unknownType', source, type: entry.type }); return; }
    entries.push({ ...entry, sequence, type, name: entry.name.trim(), source, key: `list-${entries.length}` });
  };
  if (fileName && /\.(csv|tsv)$/i.test(fileName)) {
    const parsed = Papa.parse<Record<string, string | undefined>>(text, { header: true, skipEmptyLines: 'greedy', transformHeader: header => header.replace(/^\uFEFF/, '').trim().toLowerCase(), ...(fileName.toLowerCase().endsWith('.tsv') ? { delimiter: '\t' } : {}) });
    for (const column of ['name', 'sequence']) if (!parsed.meta.fields?.includes(column)) errors.push({ kind: 'missingColumn', column });
    parsed.errors.forEach(error => errors.push({ source: { fileName, ...(error.row === undefined ? {} : { line: error.row + 2 }) }, message: error.message }));
    if (errors.length) return { entries, errors, warnings, mode: 'csv' };
    parsed.data.forEach((row, i) => {
      const source = { fileName, line: i + 2 };
      if (row.isregex && !/^(false|0)$/i.test(row.isregex.trim())) { errors.push({ kind: 'regexUnsupported', source }); return; }
      if (row.matchtype && row.matchtype.toLowerCase() !== 'dna') { errors.push({ kind: 'matchType', source }); return; }
      add({ name: row.name, sequence: row.sequence, type: row.type || 'misc_feature', notes: row.description ? { note: [row.description] } : {} }, source);
    });
    return { entries, errors, warnings, mode: 'csv' };
  }
  if (!fileName || !/\.(gb|gbk|genbank)$/i.test(fileName)) return { entries, errors: [{ kind: 'chooseFile' }], warnings, mode: genbankMode };
  if (!['features', 'records'].includes(genbankMode)) return { entries, errors: [{ kind: 'chooseMode' }], warnings, mode: genbankMode };
  const result = await readMaterialFile(new File([text], fileName));
  warnings.push(...metadataLossNotices(result.metadataLosses));
  result.sequences.forEach((record, index) => {
    const data = record;
    const source = { fileName, recordIndex: index + 1, recordName: data.name };
    if (result.warning) warnings.push({ source, message: result.warning });
    const recordName = data.name || 'record-' + (index + 1);
    if (genbankMode === 'records') { add({ name: recordName, sequence: data.sequence, type: 'misc_feature', notes: {} }, source); return; }
    const features = list(data.features).filter(feature => feature.type !== 'source');
    if (!features.length) warnings.push({ kind: 'noFeatures', source });
    features.forEach((feature, i) => {
      const featureSource = { ...source, featureIndex: i + 1, featureName: feature.name };
      const context = { length: data.sequence.length, circular: !!data.circular };
      const originalLocation = validateLocation(feature.location, context);
      const spans = originalLocation.parts.filter(part => part.span);
      // A boundary has no motif bases; its source record supplies placement evidence.
      let footprint = { start: 0, end: context.length };
      let sequence = data.sequence;
      if (spans.length) {
        // The mature footprint reader consumes an OVE range only at this boundary.
        const native = list(sequenceDataToOve({ ...data, features: [{ ...feature, location: { ...originalLocation, parts: spans } }] }).features)[0];
        // The one-feature OVE projection owns this range; fromOve validates its bounds.
        footprint = validateSpanShape(fromOve(native as Parameters<typeof fromOve>[0], context));
        sequence = getSequenceWithinRange(native, data.sequence);
      }
      let location = transformAnnotationLocation(originalLocation, { kind: 'extract', span: footprint }, context);
      if (originalLocation.parts.every(part => part.strand === -1)) {
        location = transformAnnotationLocation(location, { kind: 'reverseComplement' }, { length: sequence.length, circular: false });
        sequence = getReverseComplementSequenceString(sequence);
      }
      add({ name: feature.name || recordName + '_annotation-' + (i + 1), sequence, location,
        type: feature.type, notes: structuredClone(feature.notes || {}), color: feature.color }, featureSource);
    });
  });
  return { entries, errors, warnings, mode: genbankMode };
}

export function matchAnnotationList(entries: readonly ListEntry[], sequenceData: MatchTemplate) {
  const targetId = 'annotation-list-target';
  const byId = Object.fromEntries(entries.map(entry => [entry.key, { id: entry.key, sequence: convertApELikeRegexToRegex(entry.sequence) }]));
  // autoAnnotate keys hits by the supplied target id; fromOve validates each inclusive range below.
  const nativeHits = autoAnnotate({ seqsToAnnotateById: { [targetId]: { sequence: sequenceData.sequence, circular: !!sequenceData.circular } }, annotationsToCheckById: byId, compareName: undefined, warnIfMoreThan: undefined }) as Record<string, NativeMatch[]>;
  const hits = nativeHits[targetId] || [];
  const byKey = Object.fromEntries(entries.map(entry => [entry.key, entry]));
  const warnings: ListIssue[] = [];
  const boundaryKeys = new Set(entries.filter(entry => entry.location?.parts.some(part => part.boundary)).map(entry => entry.key));
  const unplaced = new Set<string>();
  for (const key of boundaryKeys) {
    const count = hits.filter(hit => hit.id === key).length;
    if (count !== 1) {
      unplaced.add(key);
      warnings.push({ kind: count === 0 ? 'boundaryNotPlacedNoMatch' : 'boundaryNotPlacedAmbiguous', source: byKey[key].source, count });
    }
  }
  const placed = hits.filter(hit => !unplaced.has(hit.id)).map((hit, index) => {
    const entry = byKey[hit.id];
    const length = sequenceData.sequence.length;
    const context = { length, circular: !!sequenceData.circular };
    const hitSpan = validateSpanShape(fromOve(hit, context));
    const oriented = entry.location?.parts && (hit.strand === -1
      ? validateLocation(transformAnnotationLocation(entry.location, { kind: 'reverseComplement' }, { length: entry.sequence.length, circular: false }), { length: entry.sequence.length, circular: false }).parts
      : entry.location.parts);
    const parts = oriented?.map(part => {
      if (part.boundary) {
        const position = hitSpan.start + part.boundary.position;
        return { boundary: { position: position > length ? position % length : position }, strand: part.strand };
      }
      const span = validateSpanShape(part.span);
      const start = (hitSpan.start + span.start) % length;
      return { span: { start, end: start + span.end - span.start }, strand: part.strand };
    }) ?? [{ span: hitSpan, strand: hit.strand }];
    const notes: NonNullable<Annotation['notes']> = { ...structuredClone(entry.notes || {}), annotation_source: [sourceReference(entry.source)] };
    return { key: `${hit.id}:${index}`, source: entry.source, feature: { name: entry.name, type: entry.type, notes, ...(entry.color ? { color: entry.color } : {}), location: { operator: entry.location?.operator ?? 'join', parts } } };
  });
  return { hits: placed, warnings };
}

export function annotationHitDuplicate(hit: ReturnType<typeof matchAnnotationList>['hits'][number], sequenceData: Pick<Molecule, 'features'>) {
  return list(sequenceData.features).some(feature => feature.name === hit.feature.name && feature.type === hit.feature.type
    && JSON.stringify(feature.location) === JSON.stringify(hit.feature.location));
}
