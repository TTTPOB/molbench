import { getNextUniqueId } from '../document/projectGraph.ts';
import type { Source } from '@molbench/protocol/schema';
import type { AlgorithmRequest } from '@molbench/utils/sequenceFiles';
import { readDto } from '@molbench/protocol/messageCodec';
import { validateSourceCuts, type ValidatedProject } from '../document/projectModel.ts';
import { readAlgorithmResponse } from '../runtime/api.ts';
import { readAlgorithmError } from '@molbench/utils/error2String';
import { molecule, project as buildProject } from '../builders/index.ts';
import { createTimeline } from '../document/timeline.ts';
import { moleculeRecord, recordMolecule } from '@molbench/utils/sequenceRecord';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { metadataLossNotices } from '@molbench/utils/metadataLosses';
import { businessError, algorithmPolicyError } from '@molbench/protocol/errors';
import { decodeBase64 } from '@molbench/protocol/bytes';
import { assertSequenceFile } from '@molbench/utils/sequenceFileSelection';
import repositoryMetadata from '@molbench/utils/repositoryMetadata';
import { classNameToEndPointMap } from '@molbench/utils/sourceFunctions';
import { fromDisplay, toInsdc, validateSpanShape } from '@molbench/utils/coordinates';

const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
type MaterialForms = Record<string, unknown>;
export type MaterialSourceInput = Record<string, unknown> & Pick<Source, 'id' | 'type' | 'output_name'> & Partial<Pick<Source, 'input' | 'restriction_enzymes' | 'assembly' | 'recombinases' | 'options'>>;
// Starting-material forms own an unassigned source fragment until the preview commits.
export type NewSourceDraft = Pick<Source, 'type' | 'output_name' | 'file_name' | 'forward_primer' | 'reverse_primer' | 'add_primer_features'> & { reaction_type?: unknown } & { input: ValidatedProject['strategy']['sources'][number]['input']; id?: undefined };
type MaterialInput = { method: string; targetSourceId?: number; source?: Record<string, unknown>; formValues?: MaterialForms; file?: File | Record<string, unknown> };
export function fileDescriptor(file: Pick<File, 'name' | 'size' | 'type'> & Partial<Pick<File, 'lastModified'>>) {
  return { name: file.name, size: file.size, type: file.type, ...(file.lastModified !== undefined ? { lastModified: file.lastModified } : {}) };
}

export function buildMaterialFileRequest(file: unknown, formValues?: MaterialForms) {
  if (object(file) && file.contentBase64 !== undefined) {
    if (typeof file.contentBase64 !== 'string') throw businessError('INVALID_REQUEST', {}, { field: 'file.contentBase64' });
    if (typeof file.name !== 'string') throw businessError('INVALID_REQUEST', {}, { field: 'file.name' });
    if (file.type != null && typeof file.type !== 'string') throw businessError('INVALID_REQUEST', {}, { field: 'file.type' });
    if (file.lastModified != null && typeof file.lastModified !== 'number') throw businessError('INVALID_REQUEST', {}, { field: 'file.lastModified' });
    file = new File([decodeBase64(file.contentBase64)], file.name, { type: file.type || 'application/octet-stream', lastModified: file.lastModified ?? 0 });
  }
  if (!(file instanceof Blob) || !('name' in file) || typeof file.name !== 'string' || !file.name) throw businessError('MATERIAL_FILE_REQUIRED');
  assertSequenceFile({ name: file.name });
  const requestData = new FormData();
  requestData.append('file', file);
  const hasStart = formValues?.start != null && formValues.start !== '', hasEnd = formValues?.end != null && formValues.end !== '';
  if (hasStart !== hasEnd) throw businessError('INVALID_REQUEST', {}, { field: hasStart ? 'formValues.end' : 'formValues.start' });
  const span = formValues?.span ?? (hasStart && hasEnd ? { start: Number(formValues?.start) - 1, end: Number(formValues?.end) } : null);
  if (span) requestData.append('span', JSON.stringify(validateSpanShape(span)));
  if (formValues?.circularize !== undefined && typeof formValues.circularize !== 'boolean') throw businessError('INVALID_REQUEST', {}, { field: 'formValues.circularize' });
  if (formValues?.fileFormat !== undefined && typeof formValues.fileFormat !== 'string') throw businessError('INVALID_REQUEST', {}, { field: 'formValues.fileFormat' });
  const lastModified = 'lastModified' in file ? file.lastModified : undefined;
  if (lastModified !== undefined && typeof lastModified !== 'number') throw businessError('INVALID_REQUEST', {}, { field: 'file.lastModified' });
  return { method: 'read_from_file' as const, requestData, origin: fileDescriptor({ name: file.name, size: file.size, type: file.type, ...(lastModified !== undefined ? { lastModified } : {}) }),
    params: formValues ? { circularize: formValues.circularize ?? false, sequence_file_format: formValues.fileFormat || null } : {} };
}

// Preserve the mature Source payloads; React supplies fields, never HTTP requests.
export function buildMaterialRequest(project: ValidatedProject, { method, targetSourceId, source: supplied = {}, formValues: f = {}, file }: MaterialInput) {
  if (!object(supplied)) throw businessError('INVALID_REQUEST', {}, { field: 'source' });
  if (!object(f)) throw businessError('INVALID_REQUEST', {}, { field: 'formValues' });
  const currentSource = targetSourceId === undefined ? supplied : project.strategy.sources.find(s => s.id === targetSourceId);
  if (!currentSource) throw businessError('STEP_NOT_FOUND', { v0: targetSourceId ?? '?' });
  const retainedSource = readDto('Source', { input: [], restriction_enzymes: [], assembly: [], recombinases: [], options: [], ...currentSource, ...(supplied.output_name !== undefined ? { output_name: supplied.output_name } : {}) }, 'source');
  const sourceId = targetSourceId ?? getNextUniqueId(project.strategy);
  const params: Record<string, unknown> = {};
  const finish = <Endpoint extends string, Data, Descriptor>(endpoint: Endpoint, requestData: Data, descriptor: Descriptor, requestParams = params, origin?: ReturnType<typeof fileDescriptor>) => ({
    method: endpoint, requestData, params: requestParams, retainedSource, sourceId, targetSourceId, family: method,
    ...(origin ? { origin } : {}), requestDescriptor: { method: endpoint, requestData: descriptor, params: requestParams },
  });
  if (method === 'file') {
    const built = buildMaterialFileRequest(file, f);
    return finish(built.method, built.requestData, { multipart: [{ field: 'file', ...built.origin }] }, built.params, built.origin);
  } else if (method === 'manual') {
    if (typeof retainedSource.output_name !== 'string' || !retainedSource.output_name.trim()) throw businessError('MATERIAL_NAME_REQUIRED', { field: 'source.output_name' });
    if (f.circular !== undefined && typeof f.circular !== 'boolean') throw businessError('INVALID_REQUEST', {}, { field: 'formValues.circular' });
    const data = recordMolecule(molecule({ id: sourceId, name: retainedSource.output_name, bases: f.sequence, topology: f.circular ? 'circular' : 'linear',
      ends: { overhangCrick3prime: Number(f.overhangCrick3prime ?? 0), overhangWatson3prime: Number(f.overhangWatson3prime ?? 0) } }));
    const requestData = { source: { id: sourceId }, sequence: data };
    return finish('manually_typed', requestData, requestData);
  } else if (method === 'repository') {
    const type = f.repositoryType ?? retainedSource.type, value = f.inputValue;
    const repository = Object.entries(repositoryMetadata).find(([key]) => key === type)?.[1];
    if (!repository || !value) throw businessError('REPOSITORY_IDENTIFIER_REQUIRED');
    if (typeof value !== 'string' && typeof value !== 'number' && !object(value)) throw businessError('INVALID_REQUEST', {}, { field: 'formValues.inputValue' });
    const extra: Record<string, unknown> = { repository_id: value };
    if (type === 'BenchlingUrlSource') {
      if (typeof value !== 'string') throw businessError('REPOSITORY_IDENTIFIER_REQUIRED');
      extra.repository_id = value.replace(/\/edit$/, '.gb');
    }
    if (type === 'SnapGenePlasmidSource') {
      if (!object(value)) throw businessError('REPOSITORY_IDENTIFIER_REQUIRED');
      extra.repository_id = value.path;
    }
    if (type === 'IGEMSource') {
      if (!object(value)) throw businessError('REPOSITORY_IDENTIFIER_REQUIRED');
      extra.repository_id = `${value.part_name}-${value.backbone}`; extra.sequence_file_url = value.url;
    }
    if (type === 'SEVASource') {
      if (!object(value)) throw businessError('REPOSITORY_IDENTIFIER_REQUIRED');
      extra.repository_id = value.plasmid_name;
    }
    if (type === 'OpenDNACollectionsSource') {
      if (!object(value) || typeof value.url !== 'string') throw businessError('REPOSITORY_IDENTIFIER_REQUIRED');
      extra.repository_id = value.collection + '/' + value.plasmid_id; extra.sequence_file_url = encodeURI(value.url);
    }
    const endpoint = `repository_id/${repository.slug}` as const;
    const requestData = { id: sourceId, ...extra, type };
    return finish(endpoint, requestData, requestData);
  } else if (method === 'genome') {
    let requestData: Record<string, unknown>;
    if (f.gene) {
      if (!object(f.gene)) throw businessError('INVALID_REQUEST', {}, { field: 'formValues.gene' });
      if (!f.gene.annotation) throw businessError('INVALID_REPOSITORY_COORDINATES');
      if (!object(f.gene.annotation)) throw businessError('INVALID_REQUEST', {}, { field: 'formValues.gene.annotation' });
      const regions = f.gene.annotation.genomic_regions;
      if (!Array.isArray(regions) || !object(regions[0]) || !object(regions[0].gene_range)) throw businessError('INVALID_REQUEST', {}, { field: 'formValues.gene.annotation.genomic_regions' });
      const { accession_version: accession, range } = regions[0].gene_range;
      if (!Array.isArray(range) || !object(range[0])) throw businessError('INVALID_REQUEST', {}, { field: 'formValues.gene.annotation.genomic_regions' });
      const { begin, end, orientation } = range[0];
      if (typeof accession !== 'string' || (typeof begin !== 'number' && typeof begin !== 'string') || (typeof end !== 'number' && typeof end !== 'string') || typeof orientation !== 'string') throw businessError('INVALID_REQUEST', {}, { field: 'formValues.gene.annotation.genomic_regions' });
      const strand = orientation === 'plus' ? 1 : -1;
      const display = { start: Number(begin) - Number(strand === 1 ? f.upstream : f.downstream), end: Number(end) + Number(strand === 1 ? f.downstream : f.upstream) };
      const context = { length: Math.max(display.start, display.end), circular: false };
      requestData = { repository_id: accession, assembly_accession: f.assemblyId,
        locus_tag: f.gene.annotation.locus_tag || null, gene_id: f.gene.annotation.gene_id || null,
        coordinates: toInsdc({ operator: 'join', parts: [{ span: fromDisplay(display, context), strand }] }, context) };
    } else if (f.coords) {
      if (!object(f.coords)) throw businessError('INVALID_REQUEST', {}, { field: 'formValues.coords' });
      if ((typeof f.coords.start !== 'string' && typeof f.coords.start !== 'number') || (typeof f.coords.end !== 'string' && typeof f.coords.end !== 'number') || typeof f.coords.strand !== 'string') throw businessError('INVALID_REQUEST', {}, { field: 'formValues.coords' });
      if (!(Number(f.coords.start) >= 1 && Number(f.coords.end) > Number(f.coords.start)) || (f.coords.strand !== 'plus' && f.coords.strand !== 'minus')) throw businessError('INVALID_REPOSITORY_COORDINATES');
      const context = { length: Math.max(Number(f.coords.start), Number(f.coords.end)), circular: false };
      requestData = { repository_id: f.sequenceAccession, assembly_accession: f.assemblyId || null,
        coordinates: toInsdc({ operator: 'join', parts: [{ span: fromDisplay({ start: Number(f.coords.start), end: Number(f.coords.end) }, context), strand: f.coords.strand === 'plus' ? 1 : -1 }] }, context) };
    } else requestData = { ...retainedSource, type: 'GenomeCoordinatesSource' };
    requestData.id = sourceId;
    return finish('genome_coordinates', requestData, requestData);
  } else if (method === 'collection') {
    const selected = retainedSource.options.find(option => option.optionId === f.optionId)?.source;
    if (!selected) throw businessError('COLLECTION_MATERIAL_REQUIRED');
    if (selected.type === 'AddgeneIdSource') {
      const requestData = { id: sourceId, ...selected };
      return finish(classNameToEndPointMap.AddgeneIdSource, requestData, requestData);
    }
    else if (selected.type === 'OligoHybridizationSource') {
      if (!selected.input) throw businessError('COLLECTION_PRIMER_NOT_FOUND');
      const primers = selected.input.map(ref => project.strategy.primers.find(primer => primer.id === ref.sequence));
      if (!primers.every((primer): primer is NonNullable<typeof primer> => Boolean(primer))) throw businessError('COLLECTION_PRIMER_NOT_FOUND');
      const requestData = { source: { id: sourceId, ...selected }, primers };
      return finish(classNameToEndPointMap.OligoHybridizationSource, requestData, requestData);
    } else throw businessError('UNSUPPORTED_COLLECTION_MATERIAL', { v0: selected.type ?? '?' });
  } else throw businessError('UNKNOWN_MATERIAL_METHOD', { v0: method });
}

export function materialSource(built: ReturnType<typeof buildMaterialRequest>, received: Source) {
  const source: Source = { ...built.retainedSource, ...received };
  if (built.family === 'file' && received.sequence_file_dialect === undefined) delete source.sequence_file_dialect;
  if (built.retainedSource.output_name) source.output_name = built.retainedSource.output_name;
  if (built.family === 'collection') source.options = [];
  validateSourceCuts(source);
  return source;
}

export async function requestMaterial(built: ReturnType<typeof buildMaterialRequest> | ReturnType<typeof buildMaterialFileRequest>, { request = fetch }: { request?: AlgorithmRequest } = {}) {
  const query = new URLSearchParams();
  Object.entries(built.params).forEach(([key, value]) => { if (value != null) query.append(key, String(value)); });
  const requestData = built.requestData;
  const multipart = requestData instanceof FormData;
  const response = await request(`/api/${built.method}${query.size ? `?${query}` : ''}`, { method: 'POST',
    ...(multipart ? {} : { headers: { 'Content-Type': 'application/json' } }), body: multipart ? requestData : JSON.stringify(requestData) })
    .catch(cause => {
      if (built.origin) throw businessError('SEQUENCE_READ_UNAVAILABLE', { name: built.origin.name }, { cause });
      throw cause;
    });
  const fileParams = built.origin ? { fileName: built.origin.name } : {};
  const details = { method: built.method, ...(built.origin ? { origin: built.origin } : {}) };
  if (!response.ok) {
    const { detail, body } = await readAlgorithmError(response, built.method);
    throw algorithmPolicyError(detail) || businessError('MATERIAL_REQUEST_FAILED', { v0: built.method, v1: JSON.stringify(detail || body), ...fileParams }, details);
  }
  const raw = await readAlgorithmResponse(response, built.method);
  const sources = raw.sources, sequences = raw.sequences;
  const parsed: Omit<typeof raw, 'sequences'> & { sequences: SequencedMolecule[] } = { ...raw, sources, sequences };
  return { raw: parsed, warning: response.headers?.get?.('x-warning') || '' };
}

export async function readMaterialFile(file: unknown, options?: Parameters<typeof requestMaterial>[1]) {
  const { raw, warning } = await requestMaterial(buildMaterialFileRequest(file), options);
  return { ...raw, warning };
}

/** Import complete records as independent roots, never as a synthetic operation. */
export function materialFileEnvelope(result: Awaited<ReturnType<typeof readMaterialFile>>, kind: 'project' | 'molecule', record?: number) {
  const count = result.sequences.length;
  if ((kind === 'molecule' && count !== 1 && record === undefined)
    || (record !== undefined && (!Number.isSafeInteger(record) || record < 1 || record > count))) {
    throw businessError('CONVERT_RECORD_REQUIRED', { count });
  }
  const indices = record === undefined ? result.sequences.keys() : [record - 1];
  const materials = Array.from(indices, (index, i) => ({
    molecule: moleculeRecord(result.sequences[index], { id: i + 1 }),
    source: { ...result.sources[index], id: i + 1, input: [] },
  }));
  const project = buildProject({ materials });
  const document = kind === 'molecule' ? { kind, rootMoleculeId: 1 } : { kind };
  return { schemaVersion: 1 as const, document, project, history: createTimeline(project), attachments: [] };
}

export async function acquireMaterial(project: ValidatedProject, command: MaterialInput, options?: Parameters<typeof requestMaterial>[1]) {
  const built = buildMaterialRequest(project, command);
  const acquired = await requestMaterial(built, options);
  const result = acquired.raw;
  const records = result.sources.map((source, index) => ({ source: materialSource(built, source), sequence: moleculeRecord(result.sequences[index], { id: source.id }), recordIndex: index,
    ...(built.origin ? { origin: { ...built.origin, recordCount: result.sequences.length, warning: acquired.warning } } : {}) }));
  return { built, ...acquired, records, warnings: metadataLossNotices(result.metadataLosses) };
}
