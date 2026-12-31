import { localizedError } from '@molbench/i18n';
import { contiguousSpan, validateBoundary } from '@molbench/protocol/coordinates';
import type { Identifier, Location, Boundary, Molecule } from '@molbench/protocol/schema';
import type { ValidatedProject } from '@molbench/core/document/projectModel';
import type { ValidatedState } from '@molbench/core/document/historyModel';

export function primerSearchSource<Data>(sequenceId: Identifier | null | undefined, project: { strategy: Pick<ValidatedProject['strategy'], 'sequences'> }, draft: Pick<NonNullable<ValidatedState['draft']>, 'targetId' | 'templateVersion'> | null | undefined, getData: (id: number) => Data) {
  if (typeof sequenceId !== 'number' || !Number.isSafeInteger(sequenceId)) throw localizedError('WORKSPACE_TOOL_SOURCES_CLOSED_DOCUMENT');
  return { data: getData(sequenceId), templateSequence: project.strategy.sequences.find(item => item.id === sequenceId),
    apiSequenceId: sequenceId, templateBasis: { sequenceId, templateVersion: draft?.targetId === sequenceId ? draft.templateVersion || 0 : 0 } };
}

export function toolLocationSelection({ sequenceId, source, location, boundary }: { sequenceId?: Identifier | null; source?: { sequenceId?: Identifier | null } | null; location?: Location | null; boundary?: Boundary | null }, length: number, circular: Molecule['circular']) {
  const context = { length, circular: !!circular };
  if (location) {
    const span = contiguousSpan(location, context);
    if (!span) throw localizedError('WORKSPACE_TOOL_SOURCES_DISJOINT_LOCATION');
    const parts = location.parts;
    const strand = parts.every(part => part.strand === parts[0].strand) ? parts[0].strand : 0;
    location = { operator: 'join', parts: [{ span, strand }] };
  }
  else if (boundary) validateBoundary(boundary, context);
  else throw localizedError('WORKSPACE_TOOL_SOURCES_MISSING_LOCATION');
  const selectedSequenceId = sequenceId ?? source?.sequenceId;
  return { ...(selectedSequenceId === undefined ? {} : { sequenceId: selectedSequenceId }), location: location ?? null, boundary: boundary ?? null };
}

