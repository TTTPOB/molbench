import { sequenceSummary } from './sequenceSummary.ts';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import type { FileReference, SourceInput } from '@molbench/protocol/schema';
import type { ValidatedProject } from './document/projectModel.ts';
import type { MolecularSourceInput } from './operations/molecularRequests.ts';
import { readAlgorithmResponse, type createApi } from './runtime/api.ts';
import { businessError, algorithmPolicyError } from '@molbench/protocol/errors';
import { readAlgorithmError } from '@molbench/utils/error2String';
import { moleculeRecord } from '@molbench/utils/sequenceRecord';
import { metadataLossNotices } from '@molbench/utils/metadataLosses';
import { buildRequest } from './operations/molecularRequests.ts';
import { isMolecularMethod } from './molecularMethods.ts';
import { preparePrimerLibraryChange } from './operations/primerLibrary.ts';
import { applyOperationCandidate } from './document/editAdapter.ts';
import { retainReplayRecipe } from './document/replayProvenance.ts';
import { deletionImpact } from '@molbench/protocol/deletionImpact';

type RequestInput = Parameters<typeof buildRequest>[1];
type OperationCommand = Omit<RequestInput, 'source' | 'method'> & { method: string;
  source?: MolecularSourceInput<number | SourceInput>; oligos?: readonly unknown[]; label?: string;
};
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

function normalizeFragment(ref: number | SourceInput, index: number): SourceInput {
  if (typeof ref === 'number' && Number.isSafeInteger(ref)) return { type: 'SourceInput', sequence: ref };
  if (!isObject(ref) || typeof ref.sequence !== 'number' || !Number.isSafeInteger(ref.sequence)) throw businessError('INVALID_OPERATION_FRAGMENT_REFERENCE');
  const complete = ref.type === 'AssemblyFragment' || ref.reverse_complemented !== undefined;
  if (!complete) return { type: 'SourceInput', sequence: ref.sequence };
  // A completed native AssemblyFragment requires an explicit orientation.
  if (typeof ref.reverse_complemented !== 'boolean') throw businessError('INVALID_OPERATION_FRAGMENT_REFERENCE', {}, { field: 'source.input[' + index + '].reverse_complemented' });
  const location = (value: unknown) => {
    if (value == null || typeof value === 'string') return value ?? null;
    throw businessError('INVALID_OPERATION_LOCATION');
  };
  return { type: 'AssemblyFragment', sequence: ref.sequence, reverse_complemented: ref.reverse_complemented,
    left_location: location(ref.left_location), right_location: location(ref.right_location) };
}


// Parse the public transport shape only; all request construction is shared with forms.
export function parseOperationCommand(command: OperationCommand) {
  if (!isObject(command) || !isMolecularMethod(command.method)) throw businessError('INVALID_OPERATION_TOOL');
  if ((['source', 'options', 'formValues'] as const).some(key => command[key] !== undefined && !isObject(command[key]))) throw businessError('INVALID_OPERATION_OBJECTS');
  if (command.label !== undefined && typeof command.label !== 'string') throw businessError('INVALID_OPERATION_LABEL');
  const { input, ...source } = structuredClone(command.source || {});
  if (input !== undefined && !Array.isArray(input)) throw businessError('INVALID_OPERATION_INPUT_ARRAY');
  return { ...command, method: command.method, source: input === undefined ? source : { ...source, input: input.map(normalizeFragment) } };
}

// Replacing a completed target drops its current evidence associations.
// Shared history keeps the prior material and attachment bytes available to Undo.
function replaceImpact(project: ValidatedProject, targetId: number) {
  const strategy = project.strategy;
  const previous = strategy.sequences.find(sequence => sequence.id === targetId);
  if (!previous || previous.type === 'TemplateSequence') return null;
  const entries = [
    { what: 'source', ids: [targetId], count: 1, where: { sourceId: targetId }, retained: false },
    { what: 'sequence', ids: [targetId], count: 1, where: { sequenceId: targetId }, retained: false },
  ];
  const evidence = new Map<string, { id: FileReference['attachmentId' | 'file_name']; name: FileReference['file_name'] | null }>();
  for (const file of strategy.files) {
    if (file.sequence_id !== targetId) continue;
    evidence.set(String(file.attachmentId ?? file.file_name), { id: file.attachmentId ?? file.file_name, name: file.file_name ?? null });
  }
  for (const ref of project.attachmentRefs) {
    if ((ref.sequenceId ?? ref.sequence_id) !== targetId || evidence.has(String(ref.attachmentId))) continue;
    evidence.set(String(ref.attachmentId), { id: ref.attachmentId, name: null });
  }
  // Registry bytes stay for history; only the current association is dropped.
  return deletionImpact([...entries, ...(evidence.size ? [{ what: 'attachmentReference', ids: [...evidence.values()].map(item => item.id),
    names: [...evidence.values()].map(item => item.name), count: evidence.size, where: { sequenceId: targetId }, retained: true }] : [])]);
}

export async function computeOperationCandidates({ project, command, apiBase = '/api', request = fetch }: {
  project: ValidatedProject; command: OperationCommand; apiBase?: string; request?: NonNullable<Parameters<typeof createApi>[0]>['request'];
}) {
  const strategy = project.strategy;
  if (typeof apiBase !== 'string' || !/^\/(?!\/)[\w/-]*$/.test(apiBase)) throw businessError('INVALID_LOCAL_API_BASE');
  let inputProject = project;
  let addedPrimerIds: number[] = [];
  if (command.oligos !== undefined) {
    if (command.method !== 'oligonucleotide_hybridization' || command.primerIds !== undefined || !Array.isArray(command.oligos) || command.oligos.length !== 2 || !command.oligos.every(isObject)) {
      throw businessError('PRIMER_REFERENCES_REQUIRED');
    }
    const oligos: readonly Record<string, unknown>[] = command.oligos;
    const add = oligos.filter(oligo => oligo.primerId === undefined);
    if (add.length) {
      const library = preparePrimerLibraryChange(inputProject, { add });
      inputProject = library.project;
      addedPrimerIds = library.addedIds;
    }
    let next = 0;
    command = { ...command, primerIds: oligos.map(oligo => {
      if (oligo.primerId == null) return addedPrimerIds[next++];
      if (typeof oligo.primerId !== 'number' || !Number.isSafeInteger(oligo.primerId)) throw businessError('INVALID_PRIMER_IDS');
      return oligo.primerId;
    }) };
  }
  const built = buildRequest(inputProject, parseOperationCommand(command));
  const productName = built.retainedSource.output_name;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(built.params)) {
    if (value == null) continue;
    for (const entry of Array.isArray(value) ? value : [value]) {
      if (!['string', 'number', 'boolean'].includes(typeof entry)) throw businessError('INVALID_QUERY_OPTION', { key });
      query.append(key, String(entry));
    }
  }
  const requestData = built.requestData;
  const response = await request(apiBase.replace(/\/$/, '') + '/' + built.method + (query.size ? '?' + query : ''), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(requestData),
  });
  if (!response.ok) {
    const { detail, body } = await readAlgorithmError(response, built.method);
    throw algorithmPolicyError(detail) || businessError('ALGORITHM_HTTP_FAILED', { method: built.method, status: response.status, detail: detail ?? body ?? null });
  }
  const result = await readAlgorithmResponse(response, built.method);
  if (!Array.isArray(result.sequences) || !Array.isArray(result.sources) || !result.sources.length || result.sources.length !== result.sequences.length) throw businessError('ALGORITHM_CANDIDATES_UNPAIRED');
  const validRefs = new Set([...built.inputIds, ...(built.requestData.primers || built.requestData.guides || []).map(primer => primer.id)]);
  const previous = strategy.sequences.find(sequence => sequence.id === built.targetSourceId);
  const replacedImpact = built.targetSourceId === undefined ? null : replaceImpact(project, built.targetSourceId);
  const candidates = result.sources.map((source, index) => {
    const input = source.input;
    if (!Array.isArray(input) || !input.every((ref): ref is typeof ref & { sequence: NonNullable<typeof ref.sequence> } => ref.sequence != null && validRefs.has(ref.sequence))) throw businessError('ALGORITHM_UNKNOWN_INPUT');
    const candidate = { candidateId: 'candidate-' + index, kind: 'operation' as const, index, ...(command.method === 'oligonucleotide_hybridization' ? { label: productName } : {}),
      source: { ...built.retainedSource, ...source, input, id: built.sourceId, type: source.type ?? built.type, ...(productName ? { output_name: productName } : {}) },
      // Output content belongs only to this result. User display names live on the retained source.
      sequence: moleculeRecord(result.sequences[index], { id: built.sourceId }),
      warnings: metadataLossNotices(result.metadataLosses),
      ...(built.targetSourceId !== undefined ? { targetSourceId: built.targetSourceId, outputMode: previous && previous.type !== 'TemplateSequence' ? 'replace' : 'add' } : {}),
      ...(replacedImpact ? { deletionImpact: replacedImpact } : {}) };
    if (!addedPrimerIds.length) return candidate;
    const { project: proposed, outputId } = applyOperationCandidate(inputProject, candidate);
    retainReplayRecipe(proposed, candidate, { method: built.method, request: { method: built.method, requestData, params: built.params } }, { outputId });
    return { ...candidate, kind: 'project' as const, project: proposed, outputId, addedPrimerIds };
  });
  const warnings: unknown[] = [...JSON.parse(response.headers?.get?.('x-warning-details') || '[]'), ...metadataLossNotices(result.metadataLosses)];
  return { candidates, raw: result, request: { method: built.method, requestData, params: built.params }, method: built.method,
    params: built.params, inputs: built.requestData.source.input, label: command.label ?? { code: 'NATIVE_OPERATION_LABEL', params: { type: built.type } },
    warnings };
}

export function operationPreviewCandidate<C extends Awaited<ReturnType<typeof computeOperationCandidates>>['candidates'][number]>(candidate: C, previewId: string, warnings: unknown[]) {
  return { ...candidate, candidateId: `${previewId}:${candidate.candidateId}`, ...sequenceSummary(candidate.sequence, recordMolecule(candidate.sequence)), order: candidate.source.input, junctions: candidate.source.input, warnings };
}
