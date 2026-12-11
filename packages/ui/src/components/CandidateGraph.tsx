import React from 'react';
import { useTranslation } from '@molbench/i18n';
import { applyOperationCandidate } from '@molbench/core/document/editAdapter';
import { validateProject, type ValidatedProject } from '@molbench/core/document/projectEnvelope';
import { projectBaseSequenceData } from '@molbench/core/sequenceProjection';
import { recordedStepMapUsage } from '@molbench/core/document/projectGraph';
import type { Candidate } from '@molbench/core/document/controller';
import type { Identifier } from '@molbench/protocol/schema';
import { CloningGraphCanvas } from './CloningGraph';
import { NetworkNodeView, sourceCardInfo } from './NetworkNode';
import { NODE_INNER_WIDTH } from './cloningGraphLayout';
import { ProjectMiniSequenceMap } from './cloningSchematic/MiniSequenceMap';
import { CloningSchematicView } from './cloningSchematic/CloningSchematic';
import { cloningSchematicModel } from './cloningSchematic/cloningSchematicModel';
import WorkbenchDialog from './dialogs/WorkbenchDialog';
import './CandidateGraph.css';

export interface CandidateGraphProps {
  candidate: Candidate;
  project: ValidatedProject;
}

/** Only this candidate's recorded steps and their direct material inputs, never historical ancestors. */
function candidateProjection(candidate: Candidate, baseline: ValidatedProject) {
  if (candidate.kind === 'operation') {
    const result = applyOperationCandidate(baseline, candidate);
    return { project: validateProject(result.project), outputId: result.outputId, stepIds: new Set([result.outputId]) };
  }
  if (candidate.kind !== 'project') return null;
  const steps = candidate.steps ?? candidate.replay?.steps ?? [];
  const stepIds = new Set([...steps.map(step => step.sourceId), ...(candidate.outputIds ?? [])]);
  if (candidate.outputId != null) stepIds.add(candidate.outputId);
  if (!stepIds.size) return null;
  return { project: candidate.project, outputId: candidate.outputId ?? steps.at(-1)?.outputId, stepIds };
}

/** A read-only viewport; keep each candidate mounted to retain its own zoom, pan and open details. */
export default function CandidateGraph({ candidate, project: baseline }: CandidateGraphProps) {
  const projection = React.useMemo(() => candidateProjection(candidate, baseline), [candidate, baseline]);
  return projection ? <CandidateGraphProjection projection={projection} /> : null;
}

type Projection = NonNullable<ReturnType<typeof candidateProjection>>;
function CandidateGraphProjection({ projection: { project, stepIds, outputId } }: { projection: Projection }) {
  const { t } = useTranslation('ui');
  const [detailsId, setDetailsId] = React.useState<number | null>(null);
  const snapshot = React.useMemo(() => project.strategy, [project]);
  const molecules = React.useMemo(() => new Map(snapshot.sequences.filter(sequence => sequence.type === 'TextFileSequence')
    .map(sequence => [sequence.id, projectBaseSequenceData(project, sequence.id)])), [project, snapshot]);
  const readMolecule = React.useCallback((id: Identifier) => typeof id === 'number' ? molecules.get(id) ?? null : null, [molecules]);
  const nameOf = React.useCallback((id: Identifier) => snapshot.primers.find(primer => primer.id === id)?.name
    || readMolecule(id)?.name || snapshot.sources.find(source => source.id === id)?.output_name || t('ui:materialUnnamed'), [snapshot, readMolecule, t]);
  const sources = React.useMemo(() => {
    const visible = new Set(stepIds);
    for (const source of snapshot.sources) {
      if (stepIds.has(source.id)) source.input.forEach(input => visible.add(input.sequence));
    }
    return snapshot.sources.filter(source => visible.has(source.id))
      .map(source => stepIds.has(source.id) ? source : { ...source, input: [] });
  }, [snapshot, stepIds]);
  const sequences = React.useMemo(() => snapshot.sequences.filter(sequence => sources.some(source => source.id === sequence.id)), [snapshot, sources]);
  const mapUsage = (id: number) => recordedStepMapUsage(snapshot, id, readMolecule(id)?.ligation);
  const environment = React.useMemo(() => ({ snapshot, readMolecule, nameOf, stepIds, outputId }),
    [snapshot, readMolecule, nameOf, stepIds, outputId]);
  const detailsInfo = detailsId == null ? null : sourceCardInfo(snapshot, detailsId, readMolecule, nameOf);
  const model = React.useMemo(() => detailsId == null ? null : cloningSchematicModel({
    source: snapshot.sources.find(source => source.id === detailsId) ?? null, readMolecule, primers: snapshot.primers,
    nameOf: id => id == null ? '' : nameOf(id),
  }), [detailsId, snapshot, readMolecule, nameOf]);
  return <div className="candidate-graph" data-testid="candidate-graph">
    <CloningGraphCanvas sources={sources} sequences={sequences} readMolecule={readMolecule} isolateInteractions sizeToContent
      onOpenDetails={setDetailsId} renderNode={props => <CandidateNode {...props} environment={environment} />} />
    {detailsId != null && detailsInfo && <div onClick={event => event.stopPropagation()}>
      <WorkbenchDialog title={detailsInfo.name} maxWidth="lg" onClose={() => setDetailsId(null)} closeOnBackdrop>
        <CloningSchematicView model={model} method={detailsInfo.method ?? ''}
          renderMap={props => <ProjectMiniSequenceMap {...props} project={snapshot} readMolecule={readMolecule} nameOf={nameOf}
            usage={mapUsage(detailsId)} />}
          inputProps={id => id != null && sources.some(source => source.id === id) ? {
            role: 'button', tabIndex: 0, onClick: () => setDetailsId(id),
            onKeyDown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setDetailsId(id); } },
          } : {}} />
      </WorkbenchDialog>
    </div>}
  </div>;
}
type CandidateNodeEnvironment = {
  snapshot: ValidatedProject['strategy'];
  readMolecule: React.ComponentProps<typeof ProjectMiniSequenceMap>['readMolecule'];
  nameOf: React.ComponentProps<typeof ProjectMiniSequenceMap>['nameOf'];
  stepIds: ReadonlySet<number>;
  outputId: number | undefined;
};
const CandidateNode = React.memo(function CandidateNode({ environment: { snapshot, readMolecule, nameOf, stepIds, outputId },
  sourceId, highlightRanges, ...props }: Parameters<React.ComponentProps<typeof CloningGraphCanvas>['renderNode']>[0] & { environment: CandidateNodeEnvironment }) {
  const { t } = useTranslation('ui');
  const usage = React.useMemo(() => recordedStepMapUsage(snapshot, sourceId, readMolecule(sourceId)?.ligation), [snapshot, sourceId, readMolecule]);
  const info = sourceCardInfo(snapshot, sourceId, readMolecule, nameOf);
  if (!info) return null;
  // An uncommitted preview never claims the project's final product: its output is this candidate's product.
  const statuses = [{ key: sourceId === outputId ? 'target' : 'identity', tone: 'preview',
    label: t(!stepIds.has(sourceId) ? 'ui:uxGraph.existingInput' : sourceId === outputId ? 'ui:uxGraph.candidateProduct' : 'ui:uxGraph.newStep') }];
  return <NetworkNodeView {...props} sourceId={sourceId} info={info} statuses={statuses}
    renderMap={() => <ProjectMiniSequenceMap project={snapshot} readMolecule={readMolecule} nameOf={nameOf}
      sequenceId={sourceId} usage={usage} compact width={NODE_INNER_WIDTH} height={props.schematicHeight} arcs={highlightRanges} />} />;
});
