import { businessError } from './errors.ts';

export type Content = 'meta' | 'annotations' | 'bases' | 'full';
export type FetchContent = { operation: string; params: Record<string, unknown> };
export type OmittedContent = { path: string; size: number; fetch: FetchContent };
export function contentValue(value: unknown, allowed: readonly Content[], fallback: Content): Content {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !allowed.includes(value as Content)) {
    throw businessError('INVALID_REQUEST', {}, { path: 'content', received: value, allowed });
  }
  return value as Content;
}
export function omittedContent(path: string, value: unknown, fetch: FetchContent): OmittedContent {
  return { path, size: new TextEncoder().encode(JSON.stringify(value)).length, fetch };
}
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const candidateFields = ['candidateId', 'kind', 'destination', 'label', 'id', 'name', 'length', 'topology', 'ends', 'endChemistry', 'warnings', 'deletionImpact', 'historyImpact', 'affectedSteps', 'changedPrimerIds', 'addedIds', 'deletedIds', 'referenceObservation'] as const;
const previewFields = ['previewId', 'documentKey', 'baseState', 'status', 'method', 'label', 'warnings', 'deletionImpact', 'historyImpact', 'workspacePreview', 'presentation'] as const;
function pick(value: Record<string, unknown>, fields: readonly string[]) {
  return Object.fromEntries(fields.filter(key => value[key] !== undefined).map(key => [key, value[key]]));
}
export function selectPreviewCandidate(value: unknown, candidateId?: string): Record<string, unknown> {
  if (!object(value) || !Array.isArray(value.candidates)) throw businessError('PREVIEW_NOT_FOUND', {}, { path: 'previewId' });
  if (!candidateId) return value;
  const candidates = value.candidates.filter((item: unknown) => object(item) && item.candidateId === candidateId);
  if (!candidates.length) throw businessError('CANDIDATE_NOT_FOUND', {}, { path: 'candidateId', previewId: value.previewId, candidateId });
  return { ...value, candidates };
}
/** Project retained business results only at the session wire boundary. */
export function previewContent(value: unknown, content: unknown, documentKey?: string): unknown {
  const mode = contentValue(content, ['meta', 'full'], 'meta');
  if (object(value) && object(value.preview) && Array.isArray(value.preview.candidates)) {
    if (mode === 'full') return { ...value, ...(documentKey ? { documentKey } : {}) };
    const summary = previewContent(value.preview, 'meta', documentKey);
    if (!object(summary)) return summary;
    const fetch: FetchContent = { operation: 'inspectPreview', params: { previewId: value.preview.previewId, ...(documentKey ? { documentKey } : {}), content: 'full' } };
    const omitted = Object.entries(value).flatMap(([key, item]) => item === undefined || key in summary ? [] : [omittedContent(key, item, fetch)]);
    return { ...summary, omitted };
  }
  if (!object(value) || !Array.isArray(value.candidates)) return value;
  const full = { ...value, ...(documentKey ? { documentKey } : {}) };
  if (mode === 'full') return full;
  const omitted: OmittedContent[] = [];
  const fetch = (candidateId?: unknown): FetchContent => ({ operation: 'inspectPreview', params: {
    previewId: value.previewId, ...(documentKey ? { documentKey } : {}), ...(candidateId ? { candidateId } : {}), content: 'full',
  } });
  const result = pick(full, previewFields);
  for (const [key, item] of Object.entries(full)) {
    if (key !== 'candidates' && item !== undefined && !(key in result)) omitted.push(omittedContent(key, item, fetch()));
  }
  result.candidates = value.candidates.map((candidate: unknown, index: number) => {
    if (!object(candidate)) return candidate;
    const summary: Record<string, unknown> = { ...pick(candidate, candidateFields), kind: candidate.kind ?? 'operation', label: candidate.label ?? candidate.name ?? null, warnings: candidate.warnings ?? [] };
    const project = object(candidate.project) ? candidate.project : null;
    const strategy = project && object(project.strategy) ? project.strategy : null;
    if (value.method === 'previewProjectDetails' && project && strategy) {
      summary.projectDetails = { name: project.name ?? null, description: strategy.description ?? '', globalPrimerSettings: strategy.globalPrimerSettings };
    }
    const sequence = strategy && Array.isArray(strategy.sequences) ? strategy.sequences.find((item: unknown) => object(item) && item.id === (candidate.outputId ?? candidate.targetId)) : null;
    const molecule = object(candidate.sequenceData) ? candidate.sequenceData : object(candidate.sequence) && object(candidate.sequence.molecular_content) ? candidate.sequence.molecular_content
      : object(sequence) && object(sequence.molecular_content) ? sequence.molecular_content : null;
    if (molecule) {
      summary.length ??= typeof molecule.sequence === 'string' ? molecule.sequence.length : undefined;
      summary.topology ??= molecule.circular ? 'circular' : 'linear';
      summary.endChemistry ??= molecule.endChemistry;
      summary.ends ??= { ...(molecule.overhang_crick_3prime !== undefined ? { crick3prime: molecule.overhang_crick_3prime } : {}), ...(molecule.overhang_watson_3prime !== undefined ? { watson3prime: molecule.overhang_watson_3prime } : {}) };
    }
    const ready = value.status === 'ready';
    const replay = value.method === 'replay_project';
    const canCommit = ready && !replay && candidate.canCommit !== false;
    summary.canCommit = canCommit;
    for (const [key, item] of Object.entries(candidate)) if (item !== undefined && !(key in summary)) {
      omitted.push(omittedContent('candidates[' + index + '].' + key, item, fetch(candidate.candidateId)));
    }
    const params = { candidateId: candidate.candidateId, ...(documentKey ? { documentKey } : {}), baseState: value.baseState };
    summary.next = ready ? [
      ...(replay ? [{ operation: 'exportNativeFile', params: { ...params, kind: 'project' } }] : []),
      ...(canCommit ? [{ operation: 'commitCandidate', params }] : []),
      fetch(candidate.candidateId),
    ] : [];
    return summary;
  });
  if (omitted.length) result.omitted = omitted;
  return result;
}
