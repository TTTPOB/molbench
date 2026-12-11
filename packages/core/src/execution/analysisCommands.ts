import type { MoleculeRecord } from '@molbench/protocol/schema';
import type { createCollabController } from '../document/controller.ts';
import type { AlgorithmApi } from '../runtime/api.ts';
import { businessError } from '@molbench/protocol/errors';
import { searchRecord, SEARCH_COORDINATES } from '../materialSearch/search.ts';
import { compareMaterials } from '../materialComparison.ts';
import { default as annotationSearch, searchableTypes } from '@molbench/utils/annotationSearchSelector';
import { projectSequenceData } from '../sequenceProjection.ts';

const operations = ['searchSequence', 'compareSequences'] as const;
export const isAnalysisCommand = (operation: unknown): operation is typeof operations[number] => operations.some(value => value === operation);
// The open-session host supplies identity and read access; the controller owns state.
type ControllerRead = Pick<ReturnType<typeof createCollabController>, 'getState'>;
type OpenAnalysisReader = { key: string; kind: string; c: ControllerRead };
type AnalysisContext = {
  r: OpenAnalysisReader & { workspace?: { documentSession(key: string): OpenAnalysisReader | null | undefined } };
  s: Pick<ReturnType<ControllerRead['getState']>, 'baseState'>; api: AlgorithmApi;
};
type SourceReference = Pick<Parameters<typeof compareMaterials>[0]['left'], 'span' | 'strand'> & {
  sequenceId?: MoleculeRecord['id']; documentKey?: string;
};
type AnalysisCommand = SourceReference & {
  operation: typeof operations[number]; left?: SourceReference; right?: SourceReference;
  mode?: string; query?: unknown; includeAnnotations?: unknown; strands?: Parameters<typeof searchRecord>[1]['strands'];
};

// Resolve only already-open DTOs or project DNA. Never read files, navigate or inherit
// the human's current selection: Agent commands name their sequence explicitly.
function resolveSource(ref: SourceReference, { r }: Pick<AnalysisContext, 'r'>) {
  const session = ref.documentKey ? r.workspace?.documentSession(ref.documentKey) : r;
  if (!session) throw businessError('DOCUMENT_NOT_OPEN');
  const state = session.c.getState();
  const sequenceId = ref.sequenceId;
  if (typeof sequenceId !== 'number' || !Number.isSafeInteger(sequenceId) || !state.project.strategy.sequences.some((item: Parameters<typeof projectSequenceData>[0]['strategy']['sequences'][number]) => item.id === sequenceId)) throw businessError('ANALYSIS_SEQUENCE_REQUIRED');
  return { key: session.kind === 'project' ? session.key + ':sequence:' + sequenceId : session.key, documentKey: session.key,
    sequenceId, kind: state.draft?.targetId === sequenceId ? 'draft' : session.kind === 'molecule' ? 'dna' : 'node',
    sequenceData: structuredClone(state.draft?.targetId === sequenceId ? state.draft.sequenceData : projectSequenceData(state.project, sequenceId)) };
}

export async function runAnalysisCommand(command: AnalysisCommand, context: AnalysisContext) {
  const { s, api } = context;
  if (command.operation === 'compareSequences') {
    if (!command.left || !command.right) throw businessError('COMPARISON_SOURCES_REQUIRED');
    const left = { ...resolveSource(command.left, context), span: command.left.span, strand: command.left.strand };
    const right = { ...resolveSource(command.right, context), span: command.right.span, strand: command.right.strand };
    return { ...await compareMaterials({ left, right, align: data => api('align_sanger', data) }), baseState: s.baseState };
  }
  const source = resolveSource(command, context);
  const mode = command.mode ?? 'literal';
  if (!['literal', 'ambiguous', 'names'].includes(mode)) throw businessError('INVALID_SEARCH_MODE');
  const query = typeof command.query === 'string' ? command.query.trim() : '';
  if (!query) throw businessError('SEARCH_QUERY_REQUIRED');
  const types = command.includeAnnotations ?? (mode === 'names' ? searchableTypes : []);
  if (!Array.isArray(types) || !types.every((type): type is typeof searchableTypes[number] => searchableTypes.some(value => value === type))) throw businessError('INVALID_SEARCH_ANNOTATIONS');
  const data = source.sequenceData;
  const motifHits = mode === 'names' ? [] : searchRecord({ key: source.key, sequenceId: source.sequenceId, data }, {
    query, mode: 'motif', ambiguous: mode === 'ambiguous', strands: command.strands ?? 'both',
  });
  const matches = types.length ? annotationSearch({ findTool: { isOpen: true, searchText: query }, sequenceData: data }) : [];
  const annotationHits = searchableTypes.flatMap((type, index) => !types.includes(type) ? [] : matches[index].map(annotation => ({
    kind: 'annotation' as const, annotationType: type, annotationId: annotation.id, name: annotation.name,
    location: structuredClone(annotation.location),
  })));
  const hits = [...motifHits, ...annotationHits];
  const { sequenceData, ...identity } = source;
  return { ...identity, query, mode, strands: command.strands ?? 'both', includeAnnotations: types,
    hits: hits.slice(0, 500), totalHits: hits.length, truncated: hits.length > 500,
    coordinateConvention: SEARCH_COORDINATES, baseState: s.baseState };
}
