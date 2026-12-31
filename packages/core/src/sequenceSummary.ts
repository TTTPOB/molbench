import { businessError } from '@molbench/protocol/errors';
import { contentValue, omittedContent, type FetchContent } from '@molbench/protocol/content';
import { splitSpan } from '@molbench/protocol/coordinates';
import type { Annotation, Molecule, MoleculeRecord, Span } from '@molbench/protocol/schema';
import { normalizeSequenceData } from './document/sequenceData.ts';
import { normalizeEndChemistry } from './endState.ts';
import { extractRange } from './biologicalChecks.ts';
import { extractSequenceData, nativeCoordinateConvention, fragmentFeaturePolicy } from './sequenceOperations.ts';

export function sequenceSummary(sequence: Pick<MoleculeRecord, 'id'>, nativeData: Molecule) {
  // Native parsers use undefined for absent feature decorations. Normalize that DTO
  // before retaining its summary in preview/history, without rewriting backend pairs.
  const data = normalizeSequenceData(nativeData);
  const ends = {
    ...(data.overhang_crick_3prime !== undefined ? { crick3prime: data.overhang_crick_3prime } : {}),
    ...(data.overhang_watson_3prime !== undefined ? { watson3prime: data.overhang_watson_3prime } : {}),
  };
  return { id: sequence.id, name: data.name || `DNA ${sequence.id}`, length: data.sequence.length,
    topology: data.circular ? 'circular' : 'linear', features: data.features || [],
    featureCoordinateConvention: nativeCoordinateConvention, ends, endChemistry: normalizeEndChemistry(data.endChemistry),
    ...(data.ligation ? { ligation: structuredClone(data.ligation) } : {}) };
}

function inspectionAnnotations(collection: Annotation[] | undefined) {
  return (collection || []).map(annotation => {
    const { molbench_hidden, ...descriptor } = annotation;
    return { ...descriptor, hidden: molbench_hidden === true };
  });
}

/** Template annotations keep their coordinates; the full DTO is a local projection. */
export function inspectSequence({ sequence, nativeData, span = null, strand = 1, content, annotationIds, documentKey }: {
  sequence: Pick<MoleculeRecord, 'id'>; nativeData: Molecule; span?: Span | null; strand?: number; content?: string;
  annotationIds?: readonly string[]; documentKey?: string;
}) {
  const mode = contentValue(content, ['meta', 'annotations', 'bases', 'full'], 'annotations');
  const data = normalizeSequenceData(nativeData), context = { length: data.sequence.length, circular: !!data.circular };
  if (![1, -1].includes(strand)) throw businessError('INVALID_STRAND');
  if (annotationIds && (mode === 'meta' || mode === 'bases')) throw businessError('INVALID_REQUEST', {}, { path: 'annotationIds', content: mode });
  const collections = ['features', 'parts', 'primers'] as const;
  const known = new Set(collections.flatMap(key => data[key] || []).map(item => String(item.id)));
  const unknown = annotationIds?.filter(id => !known.has(id));
  if (unknown?.length) throw businessError('INVALID_REQUEST', {}, { path: 'annotationIds', unknown });
  const requested = span ? splitSpan(span, context) : null;
  const overlaps = (annotation: Annotation) => !requested || annotation.location?.parts.some(part => {
    if (part.boundary) {
      const position = context.circular ? part.boundary.position % context.length : part.boundary.position;
      return requested.some(piece => piece.start <= position && position < piece.end);
    }
    return part.span && splitSpan(part.span, context).some(piece => requested.some(range => piece.start < range.end && range.start < piece.end));
  });
  const selected = (key: typeof collections[number]) => (data[key] || []).filter(annotation => (!annotationIds || annotationIds.includes(String(annotation.id))) && overlaps(annotation));
  const annotations = { features: inspectionAnnotations(selected('features')), parts: inspectionAnnotations(selected('parts')), primers: inspectionAnnotations(selected('primers')) };
  const bases = span || strand === -1 ? (data.sequence.length ? extractRange(data, span || { start: 0, end: data.sequence.length }, strand) : '') : data.sequence;
  const dtoData = annotationIds ? { ...data, ...Object.fromEntries(collections.map(key => [key, (data[key] || []).filter(annotation => annotationIds.includes(String(annotation.id)))])) } : data;
  const sequenceData = extractSequenceData(dtoData, { span, strand });
  const fetch = (nextContent: string): FetchContent => ({ operation: 'inspectSequence', params: {
    sequenceId: sequence.id, ...(documentKey ? { documentKey } : {}), ...(span ? { span } : {}), strand,
    ...(annotationIds ? { annotationIds } : {}), content: nextContent,
  } });
  const omitted = [];
  const withAnnotations = mode === 'annotations' || mode === 'full', withBases = mode === 'bases' || mode === 'full';
  if (!withAnnotations) for (const key of collections) omitted.push(omittedContent(key, annotations[key], fetch('annotations')));
  if (!withBases) omitted.push(omittedContent('bases', bases, fetch(annotationIds ? 'full' : 'bases')));
  if (mode !== 'full') omitted.push(omittedContent('sequenceData', sequenceData, fetch('full')));
  const { features: _features, ...meta } = sequenceSummary(sequence, data);
  return { ...meta, ...(withAnnotations ? annotations : {}), ...(withBases ? { bases, basesLength: bases.length } : {}), requestedSpan: structuredClone(span), strand,
    coordinateConvention: '0-based half-open', requestedSpanCoordinateConvention: '0-based-half-open',
    ...(mode === 'full' ? { sequenceData, sequenceDataCoordinateConvention: nativeCoordinateConvention,
      sequenceDataProjection: { sourceSpan: structuredClone(span), strand, featurePolicy: span ? fragmentFeaturePolicy : 'Retain full-template annotations; reverse-complement coordinates and direction when requested.' } } : {}),
    ...(omitted.length ? { omitted } : {}) };
}
