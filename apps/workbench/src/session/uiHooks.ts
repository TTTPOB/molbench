import { OPERATIONS, isOperation, isAgentAnalysisOperation } from '@molbench/protocol/operations';
import { businessError } from '@molbench/protocol/errors';
import type { Command } from '@molbench/protocol';
import type { SessionSnapshot } from '../../../bridge/snapshot.ts';
import type { createSessionMirror } from './mirror.ts';
import type { DocumentData, ViewportOutputs } from './viewportState.ts';
import type { installProjection } from './projection.ts';
import type { WorkspaceCommandInput } from './workspaceCommands.ts';
import { t } from '@molbench/i18n';
import { isStartingMaterialTask } from '../operations/startingMaterialTask.ts';
import { equal } from '@molbench/core/document/shared';

import type { CommandResult } from '../../../bridge/session.ts';
type CommandResultMap = { [Operation in Command['operation']]: CommandResult<Operation> };
import type { OperationOutcome } from '@molbench/protocol/operations';
type CommandOutcome = OperationOutcome<CommandResultMap>;
type Controller = ReturnType<typeof createSessionMirror>;
type State = ReturnType<Controller['getState']>;
type OpenedDocument = SessionSnapshot['workspace']['openedDocuments'][number];
type DocumentUi = Pick<DocumentData, 'key' | 'replayResult' | 'replayBaseState' | 'agentAnalysis' | 'agentModified' | 'operationPresentation'> & {
  selectSequence: (id: number) => Promise<void>;
  showDocument: (key: string) => Promise<void>;
  projectView: ReturnType<typeof installProjection>['projectView'];
  activateDraftDocument: () => Promise<void>;
};
type CommandUiOptions = Pick<ViewportOutputs, 'setAnalysis' | 'setReplayResult' | 'navigateContext' | 'setReplacements'> & {
  r: DocumentUi; c: Pick<Controller, 'getState'>;
  w: { activeDocument: string | null; documentSession: (key: string | null) => object | undefined };
};
const materialPreviews = new Set(['previewMaterial', 'previewImportMaterials', 'previewUseMaterial']);
const previewIdentity = (preview: State['preview'] | undefined) => preview?.previewId || preview?.candidates?.map(candidate => candidate.candidateId).join(':') || null;

// Presentation follows accepted session state; these hooks never execute document business logic.
export function installCommandUiEffects({ r, w, c, setAnalysis, setReplayResult, navigateContext, setReplacements }: CommandUiOptions) {
  const visible = () => w.documentSession(w.activeDocument) === r;
  let publishedPreview: string | null = null;
  let publishedReplay: DocumentUi['replayResult'] = null;
  let publishedAnalysis: DocumentUi['agentAnalysis'] = null;
  const effects = {
    receiveRecord(record: OpenedDocument): void {
      r.replayResult = record.replayResult ?? null; r.replayBaseState = record.replayBaseState ?? null;
      r.agentAnalysis = record.agentAnalysis ?? null;
      r.agentModified = record.agentModified;
    },
    publish(ownerChanged: boolean) {
      const preview = c.getState().preview;
      const id = previewIdentity(preview);
      const previewChanged = id !== publishedPreview;
      const replayChanged = !equal(publishedReplay, r.replayResult);
      const analysisChanged = !equal(publishedAnalysis, r.agentAnalysis);
      publishedPreview = id; publishedReplay = r.replayResult; publishedAnalysis = r.agentAnalysis;
      if (ownerChanged || replayChanged) setReplayResult(r.replayResult ?? null);
      if (ownerChanged || analysisChanged) setAnalysis(r.agentAnalysis ?? null);
      // Revisiting a previously published preview is not a new request to open it.
      if (previewChanged && preview?.status === 'ready'
          && preview.presentation !== 'inline' && !r.operationPresentation.isInlinePreview(preview)
        || replayChanged && r.replayResult
        || analysisChanged && r.agentAnalysis) navigateContext({ type: 'receive' });
    },
    async afterCommand(outcome: CommandOutcome, command: WorkspaceCommandInput<Command>, before: State): Promise<void> {
      if (!visible()) return;
      const operation = command.operation, state = c.getState();
      if (isAgentAnalysisOperation(outcome.operation)) {
        switch (outcome.operation) {
          case 'analyzeJunctions': case 'checkDesign': setAnalysis(outcome); navigateContext({ type: 'receive' }); break;
          default: { const unhandled: never = outcome.operation; return unhandled; }
        }
      }
      const result = outcome.result;
      if (operation === 'discardPreview') setReplacements({});
      if (operation === 'commitCandidate') {
        if (result && typeof result === 'object' && 'documentKey' in result && typeof result.documentKey === 'string' && result.documentKey !== r.key) {
          await r.showDocument(result.documentKey);
          return;
        }
        const method = before.preview?.method;
        const candidate = before.preview?.candidates.find(candidate => candidate.candidateId === command.candidateId);
        const startingMaterial = !!before.preview?.previewId && before.taskDraft?.previewId === before.preview.previewId && isStartingMaterialTask(before.taskDraft);
        const material = startingMaterial || typeof method === 'string' && materialPreviews.has(method);
        if (material || candidate?.sequence) {
          if (result === null || typeof result !== 'object' || !('outputIds' in result) || !Array.isArray(result.outputIds)) throw businessError('INVALID_REQUEST', {}, { field: 'outputIds' });
          const id: unknown = result.outputIds[0];
          if (id != null) {
            if (typeof id !== 'number') throw businessError('INVALID_REQUEST', {}, { field: 'outputIds' });
            await r.selectSequence(id);
          }
          if (material) await r.showDocument(r.key);
        }
        await r.projectView({ force: startingMaterial, preserveSection: !startingMaterial && isOperation(method) && OPERATIONS[method].projectChange === true });
      }
      if (['beginDraft', 'applyEdit'].includes(operation) && state.draft) await r.activateDraftDocument();
    },
  };
  return effects;
}

export function installWorkspaceCommandUiEffects({ setView }: Pick<ViewportOutputs, 'setView'>) {
  let initialized = false;
  let lastChangeSeq: NonNullable<SessionSnapshot['activeDocumentChange']>['seq'] | undefined;
  const effects = {
    receiveSnapshot(snapshot: SessionSnapshot): void {
      const change = snapshot.activeDocumentChange, active = snapshot.activeDocument;
      if (initialized && change && change.seq !== lastChangeSeq && change.by === 'agent' && active?.viewKey === change.viewKey) {
        setView(value => ({ ...value, documentNotice: t('collab:documentSessions.agentActivated', { name: active.name || t(active.kind === 'project' ? 'collab:workbenchShell.unnamedCloningProject' : 'collab:workbenchShell.unnamedMoleculeDocument') }) }));
      }
      lastChangeSeq = change?.seq;
      initialized = true;
    },
  };
  return effects;
}
