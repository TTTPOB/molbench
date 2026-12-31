import React from 'react';
import { t } from '@molbench/i18n';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import materialDisplayName from '@molbench/ui/hooks/materialDisplayName';
import CandidateGraph from '@molbench/ui/components/CandidateGraph';
import NativeCandidateSummary from '@molbench/ui/components/sources/NativeCandidateSummary';
import CandidatePanel, { type CandidatePanelProps } from './CandidatePanel';
import ReferenceCandidateDetails from './ReferenceCandidateDetails.tsx';
import type { WorkbenchDocumentRuntime } from '../session/createRuntime.ts';
import type { useOperationPresentation } from './useOperationPresentation.ts';
import { selectImportRecords, staleCandidateRecovery } from './candidateActions.ts';

// Reference candidates confirm one named action instead of a generic selected result.
const referenceCommitLabels: Record<string, string> = {
  previewAddProjectReference: 'collab:projectReferences.confirmAdd',
  previewAdoptProjectReference: 'collab:projectReferences.adopt',
  previewRelocateProjectReference: 'collab:projectReferences.confirmRelocate',
  previewDetachProjectReference: 'collab:projectReferences.detach',
};
type Project = WorkbenchDocumentRuntime['snapshot']['project'];
type Props = Pick<CandidatePanelProps, 'intro' | 'titleProvidedBy' | 'onClose' | 'onOpenProduct' | 'sequences' |
  'selectedCandidateId' | 'onSelect' | 'disabled' | 'onExportFile' | 'onCommit' | 'onError'> & {
  presentation: ReturnType<typeof useOperationPresentation>;
  isTaskPreview: boolean;
  project: Project;
  sources: Project['strategy']['sources'];
  rootLabels: ReadonlyMap<string, string>;
  actions: Parameters<typeof staleCandidateRecovery>[2];
};

/** A live preview and an applied entry have different detail, selection and dismissal semantics. */
export default function OperationResults({ presentation, isTaskPreview, project, sources, rootLabels, actions, ...panel }: Props) {
  const { preview, livePreview, committed, dismissCommitted } = presentation;
  const committedCandidateId = committed?.entry.operation?.candidateId;
  const commitLabel = referenceCommitLabels[String(preview?.method)];
  const detached = livePreview?.method === 'previewDetachProjectReference';
  const renderCandidate = (id: string) => {
    const candidate = livePreview?.candidates.find(candidate => candidate.candidateId === id)
      ?? (committed?.candidate.candidateId === id ? committed.candidate : undefined);
    if (!candidate) return null;
    if (candidate.kind === 'project' && (candidate.referenceObservation || detached)) {
      return <ReferenceCandidateDetails candidate={candidate} rootLabels={rootLabels} />;
    }
    if (candidate.kind === 'operation' || candidate.kind === 'project' && (candidate.outputId !== undefined || candidate.outputIds?.length || candidate.steps?.length || candidate.replay)) {
      return <CandidateGraph candidate={candidate} project={project} />;
    }
    if (candidate.sequence) return <NativeCandidateSummary candidate={{ sequence: candidate.sequence }} />;
    return candidate.imported?.map(pair => <details key={pair.sequence.id}><summary>{pair.name} · {pair.length} bp</summary><NativeCandidateSummary candidate={pair} /></details>);
  };
  return <CandidatePanel {...panel} compact={isTaskPreview} preview={preview} renderCandidate={renderCandidate}
    commitLabel={commitLabel && t(commitLabel)}
    singleCandidate={preview?.candidates.some(candidate => candidate.kind === 'project' && candidate.referenceObservation) || preview?.method === 'previewDetachProjectReference'}
    committedProducts={committed?.products.map(sequence => ({ id: sequence.id, name: materialDisplayName(sequence.id, recordMolecule(sequence), committed.project) }))}
    selectedCandidateId={committedCandidateId ?? panel.selectedCandidateId} committedCandidateId={committedCandidateId}
    onMaterialSelection={livePreview ? (id, records) => actions.run(selectImportRecords(livePreview, id, records)) : undefined}
    onDiscard={isTaskPreview ? undefined : committed ? dismissCommitted : () => actions.run({ operation: 'discardPreview' })}
    {...staleCandidateRecovery(livePreview, sources, actions)} />;
}
