import { OPERATIONS, isOperation, isAgentAnalysisOperation } from '@molbench/protocol/operations';
import { businessError } from '@molbench/protocol/errors';
import type { Command } from '@molbench/protocol';
import type { SessionSnapshot } from '../../../bridge/snapshot.ts';
import type { createSessionMirror } from './mirror.ts';
import type { RuntimeOptions, WorkbenchDocumentRuntime, WorkbenchWorkspaceRuntime } from './createRuntime.ts';
import type { WorkspaceCommandInput } from './workspaceCommands.ts';
import { t } from '@molbench/i18n';
import { equal } from '@molbench/core/document/shared';

import type { CommandResult } from '../../../bridge/session.ts';
type CommandResultMap = { [Operation in Command['operation']]: CommandResult<Operation> };
import type { OperationOutcome } from '@molbench/protocol/operations';
type CommandOutcome = OperationOutcome<CommandResultMap>;
type Controller = ReturnType<typeof createSessionMirror>;
type State = ReturnType<Controller['getState']>;
type OpenedDocument = SessionSnapshot['workspace']['openedDocuments'][number];
type DocumentUi = Pick<WorkbenchDocumentRuntime, 'key' | 'replayResult' | 'replayBaseState' | 'agentAnalysis' | 'agentModified' | 'operationPresentation'
  | 'selectSequence' | 'showDocument' | 'projectView' | 'activateDraftDocument'>;
type CommandUiOptions = Pick<RuntimeOptions, 'setCandidateId' | 'setAnalysis' | 'setReplayResult' | 'setContextView' | 'setContextRequest' | 'setReplacements'> & {
  r: DocumentUi; w: Pick<WorkbenchWorkspaceRuntime, 'documentSession' | 'activeDocument'>; c: Controller;
};
const materialPreviews = new Set(['previewMaterial', 'previewImportMaterials', 'previewUseMaterial']);
const previewIdentity = (preview: State['preview'] | undefined) => preview?.previewId || preview?.candidates?.map(candidate => candidate.candidateId).join(':') || null;

// Presentation follows accepted session state; these hooks never execute document business logic.
export function installCommandUiEffects({ r, w, c, setCandidateId, setAnalysis, setReplayResult, setContextView, setContextRequest, setReplacements }: CommandUiOptions) {
  const visible = () => w.documentSession(w.activeDocument) === r;
  const showResults = () => { setContextView('results'); setContextRequest(value => value + 1); };
  const effects = {
    activate() {
      setReplayResult(r.replayResult || null);
      setAnalysis(r.agentAnalysis || null);
      const presentation = r.operationPresentation.read(c.getState(), r.replayResult);
      // Pending work asks for attention; a completed receipt never reopens a closed sidebar.
      if (presentation.kind === 'preview' || presentation.kind === 'replay' || r.agentAnalysis) showResults();
    },
    receiveRecord(record: OpenedDocument, previous: State): void {
      const replayChanged = !equal(r.replayResult ?? null, record.replayResult ?? null);
      const analysisChanged = !equal(r.agentAnalysis ?? null, record.agentAnalysis ?? null);
      r.replayResult = record.replayResult ?? null; r.replayBaseState = record.replayBaseState ?? null;
      r.agentAnalysis = record.agentAnalysis ?? null;
      r.agentModified = record.agentModified;
      if (!visible()) return;
      // applyRecord reconciles the mirror before these presentation effects run.
      if (previewIdentity(previous.preview) !== previewIdentity(c.getState().preview)) setCandidateId(null);
      if (replayChanged) {
        setReplayResult(r.replayResult);
        if (r.replayResult) showResults();
      }
      if (analysisChanged) setAnalysis(r.agentAnalysis || null);
    },
    async afterCommand(outcome: CommandOutcome, command: WorkspaceCommandInput<Command>, before: State): Promise<void> {
      if (!visible()) return;
      const operation = command.operation, state = c.getState();
      if (isAgentAnalysisOperation(outcome.operation)) {
        switch (outcome.operation) {
          case 'analyzeJunctions': case 'checkDesign': setAnalysis(outcome); break;
          default: { const unhandled: never = outcome.operation; return unhandled; }
        }
      }
      const result = outcome.result;
      // receiveRecord resets selection once when the authoritative preview changes.
      // Its HTTP receipt must not erase a selection made after the SSE publication.
      if (operation === 'previewReplay' || materialPreviews.has(operation) && !command.humanConfirmation) showResults();
      if (operation === 'discardPreview') setReplacements({});
      if (operation === 'commitCandidate') {
        if (result && typeof result === 'object' && 'documentKey' in result && typeof result.documentKey === 'string' && result.documentKey !== r.key) {
          await r.showDocument(result.documentKey);
          return;
        }
        const method = before.preview?.method;
        const candidate = before.preview?.candidates.find(candidate => candidate.candidateId === command.candidateId);
        const material = typeof method === 'string' && materialPreviews.has(method);
        if (material || candidate?.sequence) {
          if (result === null || typeof result !== 'object' || !('outputIds' in result) || !Array.isArray(result.outputIds)) throw businessError('INVALID_REQUEST', {}, { field: 'outputIds' });
          const id: unknown = result.outputIds[0];
          if (id != null) {
            if (typeof id !== 'number') throw businessError('INVALID_REQUEST', {}, { field: 'outputIds' });
            await r.selectSequence(id);
          }
          if (material) await r.showDocument(r.key);
        }
        await r.projectView({ preserveSection: isOperation(method) && OPERATIONS[method].projectChange === true });
      }
      if (['beginDraft', 'applyEdit'].includes(operation) && state.draft) await r.activateDraftDocument();
    },
  };
  return effects;
}

export function installWorkspaceCommandUiEffects({ setView }: Pick<RuntimeOptions, 'setView'>) {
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
