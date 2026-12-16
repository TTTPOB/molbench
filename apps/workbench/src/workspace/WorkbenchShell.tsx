import CompactName from '@molbench/ui/components/CompactName';
import ArrowBack from '@mui/icons-material/ArrowBack';
import WorkbenchDialog from '@molbench/ui/components/dialogs/WorkbenchDialog';
import useLatestCallback from '@molbench/ui/hooks/useLatestCallback';
import { t, useTranslation } from '@molbench/i18n';
import { defaultFindState } from '@molbench/core/editor/viewTypes';
import React from 'react';
import { useEditorSelection } from '@molbench/ui/editor/useEditorSelection';
import { BrowserFileProvider } from '@molbench/ui/components/BrowserFileContext.tsx';
import { LocalFilePicker } from '@molbench/ui/components';
import { DOCUMENT_FILE_ACCEPT } from '@molbench/utils/sequenceFileSelection';
import { shallowEqual } from 'react-redux';
import { isEqual } from 'lodash-es';
import PrimerDisplayContext from '@molbench/ui/components/primers/PrimerDisplayContext';
import usePrimerDisplayProjection from '../primers/usePrimerDisplayProjection.ts';
import usePhysicalPrimerVisibility from '../primers/usePhysicalPrimerVisibility.ts';
import CurrentDnaPrimersPanel from '../primers/CurrentDnaPrimersPanel.tsx';
import { Alert, Box, Button, Chip, DialogContentText, Paper, Stack, Typography, Table, TableBody, Tabs, Tab, Menu, ListSubheader, Tooltip, IconButton } from '@mui/material';
import Close from '@mui/icons-material/Close';
import ChevronRight from '@mui/icons-material/ChevronRight';
import ViewSidebarOutlined from '@mui/icons-material/ViewSidebarOutlined';
import { terminalSourceBasis } from '@molbench/core/endState';
import SequenceEndEditorPanel from '../editor/SequenceEndEditorPanel.tsx';
import MaterialComparisonPanel from '../materials/MaterialComparisonPanel.tsx';
import MaterialSearchPanel, { type LocalSearchDraft } from '../materials/MaterialSearchPanel.tsx';
import { resolveLibraryFile } from '../library/browserRoots.ts';
import AnnotationListPanel from '../annotations/AnnotationListPanel.tsx';
import ExistingPrimerBindingPanel from '../primers/ExistingPrimerBindingPanel.tsx';
import LocalSequenceExportPanel from '../files/LocalSequenceExportPanel.tsx';
import WorkbenchRegionErrorBoundary from './WorkbenchRegionErrorBoundary.tsx';
import { sequenceSummary } from '@molbench/core/sequenceSummary';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import materialDisplayName from '@molbench/ui/hooks/materialDisplayName';
import CandidateGraph from '@molbench/ui/components/CandidateGraph';
import { supersededMaterialIds } from '@molbench/utils/projectMaterials';
import { blockedStepInputIds } from '@molbench/core/document/projectGraph';
import { hasSequenceEdit } from '@molbench/core/document/primerEdits';
import { describeScheme, downstreamIds } from '@molbench/core/document/projectTarget';
import { candidatePrimerEnzymeContext } from '../primers/primerEnzymeProduct';
import ManualPrimerDialog from '@molbench/ui/components/primers/ManualPrimerDialog';
import NativeCandidateSummary from '@molbench/ui/components/sources/NativeCandidateSummary';
import HistoryPanel, { DraftControls, HistoryNavigation, historyDisplayRows } from '../history/HistoryPanel';
import TaskOperationPanel from '../operations/TaskOperationPanel.tsx';
import { operationTaskSource } from '@molbench/core/operations/taskMethods';
import WorkbenchLayout from './WorkbenchLayout';
import BrowserPreferencesControl from '../preferences/BrowserPreferencesControl.tsx';
import WorkspaceSwitcher from './WorkspaceSwitcher.tsx';
import { useOperationPresentation } from '../operations/useOperationPresentation.ts';
import { errorDisplayMessage } from '@molbench/i18n';
import { businessErrorData } from '@molbench/protocol/errors';
import { fileStatusForDisplay } from '../files/fileStatusLabels.ts';
import { overlapPairLabel } from '../annotations/analysisLabels';
import DraftBiologicalChecks from '../history/DraftBiologicalChecks.tsx';
import { canStageContentEdit } from '@molbench/core/document/editAdapter';
import ShortcutOverlay from './ShortcutOverlay.tsx';
import WorkbenchHelp from './WorkbenchHelp.tsx';
import DataModelDisplayer from '@molbench/ui/components/DataModelDisplayer';
import StartingMaterialDialog from '../materials/StartingMaterialDialog.tsx';
import ProjectReferenceActions from '../materials/ProjectReferenceActions.tsx';
import ReferenceCandidateDetails from '../operations/ReferenceCandidateDetails.tsx';

import CandidatePanel from '../operations/CandidatePanel';

// Reference candidates confirm one named action instead of a generic selected result.
const referenceCommitLabels: Record<string, string> = {
  previewAddProjectReference: 'collab:projectReferences.confirmAdd',
  previewAdoptProjectReference: 'collab:projectReferences.adopt',
  previewRelocateProjectReference: 'collab:projectReferences.confirmRelocate',
  previewDetachProjectReference: 'collab:projectReferences.detach',
};
import ProjectFilesPanel from '../files/ProjectFilesPanel';
import FolderSidebar from '../files/FolderSidebar';
import { assertEntryNotOpen, openedFileHandles } from '../files/fileBindings.ts';
import ReplaceMaterialsPanel from '../materials/ReplaceMaterialsPanel.tsx';
import RecomputeFailureNotice from '../operations/RecomputeFailureNotice.tsx';
import { MaterialNodeContext } from '@molbench/ui/components/MaterialNodeContext';
import DocumentTabs from './DocumentTabs';
import { documentQualifiers, projectMaterials, tabLabel } from './tabPaths.ts';
import useDocumentContextMenu, { renderContextMenuItem } from './useDocumentContextMenu.tsx';
import { fileActionReason } from '../files/fileActionReason.ts';
import DownloadSequenceFileDialog from '@molbench/ui/components/DownloadSequenceFileDialog';
import type { SequenceFileExport } from '@molbench/ui/components/WorkbenchViewContext';
import { useBrowserPreference } from '../preferences/browserPreferences.ts';
import { useConfig } from '@molbench/ui/hooks/useConfig';
import SequenceTools from '../editor/SequenceTools.tsx';
import SequenceReference from '../editor/SequenceReference';
import { pinSequenceReference } from '../editor/sequenceContext.ts';
import { sharedSequenceSelection } from '../editor/sequenceToolCommands.ts';
import VerificationFileDialog from '@molbench/ui/components/verification/VerificationFileDialog';
import PrimerInfoIcon from '@molbench/ui/components/primers/primer_details/PrimerInfoIcon';
import Primer3Figure from '@molbench/ui/components/primers/primer_details/Primer3Figure';
import { useWorkbench, useWorkbenchStatus } from './WorkbenchContext.tsx';
import { MAIN_CHAR_WIDTH, MAIN_ROW_FONT_SIZE } from '@molbench/ui/editor/row/mainRowMetrics';
import WorkbenchWorkspace, { ProjectNavigation } from './WorkbenchWorkspace.tsx';
import { useDeepLink } from './useDeepLink.tsx';
import { prepareSelectionLink } from './selectionLink.ts';
import WorkbenchWorkspaceLayout from './WorkbenchWorkspaceLayout.tsx';
import useCommandShortcuts from '@molbench/ui/hooks/useCommandShortcuts';
import { libraryShortcuts } from './workbenchShortcuts.ts';

import WorkbenchViewContext from '@molbench/ui/components/WorkbenchViewContext';
import { createWorkbenchView, replacementSourceFor } from './createWorkbenchView';
import { requestWorkspacePermission } from '../session/sessionPermissions.ts';
import { interactionView } from './workbenchPresentation.ts';
import LoadingState, { LoadingStateVisibleContext } from '@molbench/ui/components/LoadingState';
import type { WorkbenchDocumentRuntime, WorkbenchWorkspaceRuntime } from '../session/createRuntime.ts';

type ShellValues = NonNullable<ReturnType<typeof useWorkbench>>;
type ShellState = NonNullable<ShellValues['state']>;
type Project = ShellState['project'];
type SourceId = Project['strategy']['sources'][number]['id'];

function WorkbenchDiagnostics({ fileStatus, documentKey }: { fileStatus: ShellValues['fileStatus']; documentKey: ShellValues['activeDocument'] }) {
  useTranslation('collab');
  const context = useWorkbench();
  if (!context) throw new Error('Workbench diagnostics require WorkbenchProvider');
  const { state, runtime } = context;
  const baseState = state?.baseState ?? null;
  const { revision, workspaceRevision, syncing, busy } = useWorkbenchStatus();
  return <>{state && <DataModelDisplayer />}<pre>{JSON.stringify({ documentKey, baseState, bridgeRevision: revision, workspaceRevision, syncing, busy, fileStatus: fileStatusForDisplay(fileStatus, runtime.current?.kind === 'molecule' ? 'molecule' : 'project') }, null, 2)}</pre></>;
}

function SelectionMaterialSearch(props: Omit<React.ComponentProps<typeof MaterialSearchPanel>, 'externalLocation'>) {
  const location = useEditorSelection(selection => selection?.location);
  return <MaterialSearchPanel {...props} externalLocation={location ?? undefined} />;
}

function SelectionLocalSequenceExport(props: Omit<React.ComponentProps<typeof LocalSequenceExportPanel>, 'span' | 'fragment'>) {
  useTranslation('collab');
  const selection = useEditorSelection(selection => selection);
  const span = selection?.location?.parts.length === 1 ? selection.location.parts[0].span : undefined;
  return span ? <LocalSequenceExportPanel {...props} span={span} fragment={selection?.fragment} />
    : <Alert severity="info">{t('collab:workbenchShell.selectExportRange')}</Alert>;
}

function WorkbenchSequenceTools(props: React.ComponentProps<typeof SequenceTools>) {
  const { busy } = interactionView(useWorkbenchStatus());
  return <SequenceTools {...props} disabled={busy} />;
}

function WorkbenchFilesPanel({ status, documentKind, ...props }: Omit<React.ComponentProps<typeof ProjectFilesPanel>, 'status'> & { status: ShellValues['fileStatus'] }) {
  useTranslation('collab');
  return <ProjectFilesPanel {...props} documentKind={documentKind} status={fileStatusForDisplay(status, documentKind)} />;
}

function workspaceForStatus(runtime: ShellValues['runtime']) {
  if (!runtime.workspace) throw new Error('Workbench status actions require an initialized workspace');
  return runtime.workspace;
}

function EditSyncStatus({ runtime }: Pick<ShellValues, 'runtime'>) {
  useTranslation('collab');
  const { connected, takenOver, busy, pendingEditCount, editSyncPaused } = useWorkbenchStatus();
  if (pendingEditCount > 0 && (!connected || editSyncPaused)) return <Stack role="status" aria-label={t('collab:sessionViewport.syncStatus')} direction="row" alignItems="center" spacing={.5} sx={{ minWidth: 0 }}>
    <Chip size="small" color="warning" label={errorDisplayMessage({ code: 'BROWSER_EDITS_UNCONFIRMED', params: { count: pendingEditCount } })} />
    <Button size="small" disabled={!connected || busy || takenOver} aria-description={!connected ? t('collab:sessionViewport.offlineRetrySync') : undefined} title={!connected ? t('collab:sessionViewport.offlineRetrySync') : undefined} onClick={() => workspaceForStatus(runtime).resumeEdits().catch(workspaceForStatus(runtime).error)}>{t('collab:sessionViewport.retrySync')}</Button>
  </Stack>;
  return !connected ? <Chip size="small" color="warning" label={t('collab:workbenchShell.disconnectedLabel')} /> : null;
}

// Another page owns this workspace's single browser viewport. Blocking and not dismissable:
// reloading opens a fresh viewport, which takes the workspace back from the other page.
function ViewportTakenOverDialog() {
  useTranslation('collab');
  return <WorkbenchDialog hideCloseButton fullWidth={false} title={t('collab:sessionViewport.takenOverTitle')} aria-describedby="viewport-taken-over-message" actions={<><Button variant="contained" autoFocus onClick={() => window.location.reload()}>{t('collab:sessionViewport.takeOverHere')}</Button></>}>
    <DialogContentText id="viewport-taken-over-message">{t('collab:sessionViewport.takenOverMessage')}</DialogContentText>
  </WorkbenchDialog>;
}

function WorkbenchViewportNotice({ runtime }: Pick<ShellValues, 'runtime'>) {
  const { connecting, takenOver, permissions = [], editWarning } = useWorkbenchStatus();
  const context = useWorkbench();
  if (!context) throw new Error('Workbench viewport notices require WorkbenchProvider');
  const { setView } = context;
  // A plain block keeps the indicator at content height: as a direct child of the flex notice
  // its 100% height resolves to the whole notice and pushes sibling alerts out of view.
  if (connecting) return <Box><LoadingState label={t('collab:sessionViewport.connecting')} /></Box>;
  if (takenOver) return <ViewportTakenOverDialog />;
  return <>
    {editWarning && <Alert severity="warning" onClose={() => setView(value => ({ ...value, editWarning: null }))}>{errorDisplayMessage(editWarning)}</Alert>}
    {!!permissions.length && <Alert severity="warning" action={<Button onClick={() => {
      requestWorkspacePermission(permissions).then(() => workspaceForStatus(runtime).refreshPermissions()).catch(workspaceForStatus(runtime).error);
    }}>{t('collab:sessionViewport.authorize')}</Button>}>{t('collab:sessionViewport.permissions')}</Alert>}
  </>;
}

function AgentRequestStatus() {
  const { agentRequests = [], busy, connecting } = useWorkbenchStatus();
  if (!agentRequests.length || busy || connecting) return null;
  const label = t('collab:sessionViewport.agentOperations.' + agentRequests[0].operation, { defaultValue: t('collab:sessionViewport.agentWorking') })
    + (agentRequests.length > 1 ? t('collab:sessionViewport.agentCount', { count: agentRequests.length }) : '');
  return <Box data-testid="agent-request-status" title={label} sx={{ minWidth: 0, flex: 1, maxWidth: 260, height: 32 }}>
    <LoadingState variant="inline" key={agentRequests[0].startedAt} label={label} />
  </Box>;
}

function WorkbenchContentLoadingBoundary({ children }: { children: React.ReactNode }) {
  const { busy, agentRequests } = useWorkbenchStatus();
  return <LoadingStateVisibleContext.Provider value={!busy && !agentRequests?.length}>{children}</LoadingStateVisibleContext.Provider>;
}

function WorkbenchBusyOverlay({ showIndicator = true }: { showIndicator?: boolean }) {
  const { busy, connecting } = useWorkbenchStatus();
  useTranslation('common');
  if (!busy || connecting) return null;
  return <Box sx={{ position: 'absolute', inset: 0, zIndex: 2, bgcolor: 'background.paper', display: 'grid', placeItems: 'center', p: 3,
    // The body-level picker portal owns the indicator during delivery. Keep the underlying interaction shield.
    'body:has(> [data-folder-file-delivering]) & > *': { display: 'none' },
  }}>{showIndicator && <LoadingState label={t('common:loadingState.working')} />}</Box>;
}

// Compare immutable content and its revision separately from the remaining UI data.
// Viewport selection stays in that UI comparison, outside the core project.
function sameShellProps(before: ShellValues, after: ShellValues) {
  const previous: Readonly<Record<string, unknown>> = before;
  const next: Readonly<Record<string, unknown>> = after;
  if (!Object.keys(after).every(key => key === 'state' || Object.is(previous[key], next[key]))) return false;
  const a = before.state, b = after.state;
  if (a === b) return true;
  if (!a || !b || a.draft || b.draft || a.preview || b.preview || before.analysis || after.analysis) return false;
  const projectA = a.project, projectB = b.project;
  const { stateEpoch: _epochA, ...baseA } = a.baseState;
  const { stateEpoch: _epochB, ...baseB } = b.baseState;
  const { project: _projectA, baseState: _baseA, ...restA } = a;
  const { project: _projectB, baseState: _baseB, ...restB } = b;
  return shallowEqual(projectA, projectB)
    && shallowEqual(baseA, baseB) && isEqual(restA, restB);
}

export default function WorkbenchShell() {
  const workbench = useWorkbench();
  if (!workbench) throw new Error('WorkbenchShell requires WorkbenchProvider');
  return <WorkbenchShellContent {...workbench} />;
}

const WorkbenchShellContent = React.memo(function WorkbenchShellContent(workbench: ShellValues) {
  const { t: historyT } = useTranslation('collab');
  const [addingStartingMaterial, setAddingStartingMaterial] = React.useState(false);
  const {
    editorSequenceDataId, runtime, externalRequestsEnabled, requestDecision, invoke, invokeWorkspace, projectSection, setProjectSection,
    view, setView, state, candidateId, setCandidateId, analysis, contextView, setContextView,
    tool, setTool, libraryRoots, rootState, pickerDirectory, attachRoot, replacements, setReplacements, nodeMenu,
    setNodeMenu, contextRequest, setContextRequest, reference, setReference, referenceReverse, setReferenceReverse, documents,
    activeDocument, descriptionDraft, setDescriptionDraft, verificationId, setVerificationId, primerDialogEdit, setPrimerDialogEdit, primerCandidateEdit, setPrimerCandidateEdit, activeSourceId,
    taskPrimerPair, minBasesPerRow, setMinBasesPerRow, maxBasesPerRow, setMaxBasesPerRow, fileStatus,
  } = workbench;
  const activeRuntime = runtime.current;
  const deepLink = useDeepLink(runtime.workspace, view.connected);
  const draft = state?.draft;
  const hasDraft = !!draft;
  const draftView = documents.find(document => document.key === activeDocument);
  // A local draft can precede its tab-activation receipt. Publish success and
  // resolution controls only in the viewport that actually owns that draft.
  const draftDocumentActive = hasDraft && (activeRuntime?.kind === 'molecule'
    || draftView?.kind === 'project-node' && draftView.sequenceId === draft.targetId);
  const editorReadOnly = hasDraft && !draftDocumentActive;
  const continuingInput = React.useSyncExternalStore(
    activeRuntime?.viewState.subscribe ?? (() => () => {}),
    () => !!draft && !!activeRuntime?.continuingInput(draft.targetId),
  );
  const draftSequenceData = draft?.sequenceData, draftTargetId = draft?.targetId;
  const draftPrimerData = React.useMemo(() => draftSequenceData && draftTargetId !== undefined ? { ...draftSequenceData, id: draftTargetId } : null, [draftSequenceData, draftTargetId]);
  const reportError = React.useCallback((error: unknown) => {
    const report = runtime.current?.error || runtime.workspace?.error;
    if (report) report(error);
    else setView(value => ({ ...value, error: businessErrorData(error) }));
  }, [runtime, setView]);
  const unavailable = useLatestCallback((): never => {
    const error = Object.assign(new Error('WORKBENCH_UNINITIALIZED'), { code: 'WORKBENCH_UNINITIALIZED', params: {} });
    reportError(error); throw error;
  });
  const requireDocument = useLatestCallback(() => runtime.current ?? unavailable());
  const requireWorkspace = useLatestCallback(() => runtime.workspace ?? unavailable());
  const action = React.useCallback((command: Parameters<WorkbenchDocumentRuntime['run']>[0]) => invoke(r => r.run(command)), [invoke]);
  const documentAction = React.useCallback(<Value,>(fn: (runtime: WorkbenchDocumentRuntime) => Value | Promise<Value>) => invoke(fn).catch(() => undefined), [invoke]);
  // Busy belongs to command controls, not to the editor content port identity.
  const readBusy = useLatestCallback(() => view.busy);
  const resumeTask = React.useRef<HTMLButtonElement>(null);
  const cancelledTrigger = React.useRef<HTMLElement | null>(null);
  React.useEffect(() => {
    // The graph is inert while the decision is pending.
    if (view.busy) return;
    cancelledTrigger.current?.focus({ preventScroll: true });
    cancelledTrigger.current = null;
  }, [view.busy]);
  const pinReference = useLatestCallback((): void => {
    try {
      const source = workbenchView.getCurrentEditorSource();
      const material = activeKind === 'molecule' ? undefined : materialChoices.find(item => item.id === source?.sequenceId);
      const name = material ? (material.choicePrefix ?? '') + material.name : active?.kind === 'molecule' ? active.name : source?.molecule.name;
      setReference(pinSequenceReference(source, workbenchView.getEditorSelection(), name));
      setReferenceReverse(false); setContextView('reference'); setContextRequest(value => value + 1);
    } catch (error) { reportError(error); }
  });
  const workbenchView = React.useMemo(() => ({ ...createWorkbenchView({
    scope: () => ({ runtime: activeRuntime, documentKey: activeDocument, editorReadOnly, continuingInput }), current: () => runtime.current,
    content: () => state?.project ? { project: state.project, draft: state.draft } : null,
    presentation: () => ({ busy: readBusy(), descriptionDraft, activeSourceId, taskPrimerPair }),
    requestDecision, invoke, documentAction, reportError,
    setSelectionPending: pending => requireWorkspace().setSelectionPending(pending),
    setDescriptionDraft, setContextView, requestContext: () => setContextRequest(value => value + 1), setProjectSection,
    onTaskCancelled: trigger => { cancelledTrigger.current = trigger; },
    requestOperationTask: () => { setContextView('design'); setContextRequest(value => value + 1); },
    openStartingMaterial: () => setAddingStartingMaterial(true), closeNodeMenu: () => setNodeMenu(null), setTool,
    setDocumentNotice: notice => setView(value => ({ ...value, documentNotice: notice })),
  }), pinReference, prepareSelectionLink: activeRuntime ? selection => prepareSelectionLink(activeRuntime, selection) : undefined } satisfies ReturnType<typeof createWorkbenchView>), [pinReference, runtime, activeRuntime, activeDocument, editorReadOnly, continuingInput, readBusy, state?.project, state?.draft, descriptionDraft, activeSourceId, taskPrimerPair,
    requestDecision, invoke, documentAction, reportError, setDescriptionDraft, setContextView, setContextRequest, setProjectSection, setNodeMenu, setTool, setView, requireWorkspace]);
  const openLibrarySearch = useLatestCallback((rootId?: string, folder?: string) => {
    setTool({ type: 'searchMaterials', scope: 'library', ...(rootId ? { roots: [rootId] } : {}), ...(folder ? { folder } : {}) });
    setContextView('tools'); setContextRequest(value => value + 1);
  });
  useCommandShortcuts(libraryShortcuts, () => openLibrarySearch(), event => !event.isComposing && event.keyCode !== 229
    && !event.getModifierState?.('AltGraph') && !document.querySelector('[role="dialog"], [role="alertdialog"]'));
  const entries = React.useMemo(() => historyDisplayRows(state?.history.entries || [], state?.project, historyT), [state?.history.entries, state?.project, historyT]);
  const previewState = state?.preview;
  const [dismissedRecomputeId, setDismissedRecomputeId] = React.useState<string>();
  const readyRecomputeId = previewState?.method === 'recompute' && previewState.status === 'ready' ? previewState.previewId : undefined;
  const biologyState = React.useMemo(() => state?.project ? { draft: state.draft, project: state.project } : null, [state?.draft, state?.project]);
  const createsSequence = React.useMemo(() => !!state?.draft && hasSequenceEdit(state.draft), [state?.draft]);
  const { preview, replayResult, committed: committedResult, dismissCommitted: dismissCommittedResult } = useOperationPresentation(runtime.current);
  const candidateTemplateId = primerCandidateEdit?.templateId;
  const candidateTemplateSequences = state?.project.strategy.sequences;
  const candidateTemplateData = React.useMemo(() => {
    if (!primerCandidateEdit || preview?.status !== 'ready') return null;
    const template = candidateTemplateSequences?.find(sequence => sequence.id === candidateTemplateId);
    if (!template) throw new Error('A candidate primer editor requires its recorded template');
    return recordMolecule(template);
  }, [candidateTemplateId, primerCandidateEdit, preview?.status, candidateTemplateSequences]);
  const committedCandidateId = committedResult?.entry.operation?.candidateId;
  const committedProducts = committedResult?.products;
  const workspaceAction = React.useCallback(<Value,>(fn: (workspace: WorkbenchWorkspaceRuntime) => Value | Promise<Value>) => invokeWorkspace(fn).catch(reportError), [invokeWorkspace, reportError]);
  const newProject = React.useCallback(() => workspaceAction(workspace => workspace.newProject()), [workspaceAction]);
  const duplicateProject = React.useCallback(() => workspaceAction(workspace => workspace.duplicateProject()), [workspaceAction]);
  type Picker = React.ComponentProps<typeof LocalFilePicker>;
  type BatchEntry = Parameters<Picker['onFiles']>[1][number] | Parameters<NonNullable<Picker['onOpenHandles']>>[0][number];
  const [openReport, setOpenReport] = React.useState<{ name: string; error?: string }[]>([]);
  const openBatch = React.useCallback((entries: BatchEntry[]) => invokeWorkspace(async workspace => {
    workspace.assertCanPickOpen();
    const results = [];
    for (const entry of entries) {
      const name = 'file' in entry ? entry.file.name : entry.path;
      try {
        if ('file' in entry) await workspace.pickOpen([entry]);
        else await workspace.openHandle(entry.handle, entry.path, entry.directory);
        results.push({ name });
      } catch (cause) { results.push({ name, error: errorDisplayMessage(cause) }); }
    }
    if (results.some(result => 'error' in result)) setOpenReport(results);
  }), [invokeWorkspace]);
  const openFiles = React.useCallback<Picker['onFiles']>((_, entries) => entries.length > 1
    ? openBatch(entries) : invokeWorkspace(workspace => workspace.pickOpen(entries)), [invokeWorkspace, openBatch]);
  // The workspace command already owns the open error. Keep only permission recovery here.
  const openSidebarFile = React.useCallback<React.ComponentProps<typeof FolderSidebar>['onOpenFile']>((handle, path, directory, rootId) =>
    invokeWorkspace(workspace => workspace.openHandle(handle, path, directory)).catch(async (error: unknown) => {
      if (rootId) await runtime.workspace?.library.readFailed(rootId, error instanceof Error ? error.cause ?? error : error);
    }), [invokeWorkspace, runtime]);
  const beforePickOpen = React.useCallback(() => requireWorkspace().assertCanPickOpen(), [requireWorkspace]);
  const pickerStartIn = pickerDirectory || 'documents';
  const openPickerOptions = React.useMemo(() => ({ id: 'molbench-files', startIn: pickerStartIn }), [pickerStartIn]);
  React.useLayoutEffect(() => {
    // Only graph menus have a trigger. Sidebar rows may belong to another project.
    if (nodeMenu?.trigger && nodeMenu.documentKey !== activeRuntime?.key) setNodeMenu(null);
  }, [nodeMenu, activeRuntime?.key, setNodeMenu]);
  const nodeOwner = nodeMenu ? runtime.workspace?.documentSession(nodeMenu.documentKey || activeDocument) : null;
  const nodeState = nodeOwner?.c.getState(), nodeMaterials = projectMaterials(nodeState?.project);
  const nodeScheme = nodeState ? describeScheme(nodeState.project) : null, nodeHasDraft = !!nodeState?.draft;
  const nodeMaterial = nodeMaterials.find(material => material.id === nodeMenu?.id);
  const missingMaterial = nodeMaterial ? '' : t('collab:documentMenu.materialUnavailable');
  const nodeBrowseReason = fileActionReason({ busy: view.busy, noDocument: !nodeOwner }) || missingMaterial;
  const nodeEditReason = fileActionReason({ busy: view.busy, hasDraft: nodeHasDraft, noDocument: !nodeOwner }) || missingMaterial;
  const nodeAction = useLatestCallback((action: (owner: WorkbenchDocumentRuntime, id: number) => unknown | Promise<unknown>) => {
    if (!nodeMenu || !nodeOwner) return;
    const { id } = nodeMenu, owner = nodeOwner; setNodeMenu(null);
    return documentAction(async current => {
      if (current !== owner) await current.workspace.activate(owner.key);
      return action(owner, id);
    });
  });
  const reloadSourceFor = (id: Parameters<typeof replacementSourceFor>[1]) => replacementSourceFor(runtime.current, id);
  const openReplacement = workbenchView.openReplacement;
  const markDownstream = useLatestCallback((id: SourceId) => {
    return nodeAction(r => r.commitProjectChange({ operation: 'previewMarkDownstreamPending', content: 'full', sequenceId: id }));
  });
  const markDownstreamReason = (id: SourceId | undefined) => nodeHasDraft ? t('collab:scheme.resolveDraft') : view.busy ? t('common:loadingState.working')
    : !nodeState || id === undefined || !downstreamIds(nodeState.project, [id]).length ? t('collab:scheme.noDownstream') : '';
  const keepCurrentVersion = useLatestCallback((id: SourceId) => {
    // Inputs may have changed since the retained baseline; only the Node-side
    // preview can tell, so report the refusal through the shared error path
    // nodeAction already wires (activate owner, shared invoke error handling).
    return nodeAction((owner, nodeId) => owner.commitProjectChange({ operation: 'previewKeepCurrentVersion', content: 'full', sequenceId: nodeId })
      .then(candidate => { setView(value => ({ ...value, documentNotice: null })); return candidate; }));
  });
  const keepCurrentReason = (id: SourceId | undefined) => nodeHasDraft ? t('collab:scheme.resolveDraft') : view.busy ? t('common:loadingState.working')
    : !nodeScheme?.pending.some(pending => pending === id) ? t('collab:scheme.notPending')
      : !nodeMaterials.some(sequence => sequence.id === id) ? t('collab:scheme.keepCurrentNeedsProduct') : '';
  const replayErrorMessage = replayResult?.status === 'failed' ? errorDisplayMessage(replayResult.error) : null;
  const failedSourceId = replayResult?.status === 'failed' ? replayResult.failedSourceId : null;
  const referenceRootLabels = React.useMemo(() => new Map(libraryRoots.map(root => [root.rootId, root.label])), [libraryRoots]);
  const materialNodeActions = React.useMemo(() => ({
    onContextMenu: (event: React.MouseEvent<HTMLElement>, id: SourceId, canExtend: boolean) => {
      event.preventDefault(); event.stopPropagation();
      const trigger = event.currentTarget;
      const rect = trigger.getBoundingClientRect();
      const point = event.type === 'click' || (!event.clientX && !event.clientY)
        ? { left: rect.right, top: rect.bottom } : { left: event.clientX, top: event.clientY };
      setNodeMenu({ id, ...point, documentKey: requireDocument().key, trigger, canExtend });
    },
    failedSourceId,
    error: replayErrorMessage,
    references: view.referenceObservations?.documentKey === activeRuntime?.key ? view.referenceObservations?.references : undefined,
    referenceRootLabels,
    renderReferenceActions: (...[sourceId, observation, onClose]: Parameters<NonNullable<React.ContextType<typeof MaterialNodeContext>>['renderReferenceActions'] & {}>) =>
      <ProjectReferenceActions key={sourceId} {...{ sourceId, observation, onClose, hasDraft }} busy={view.busy} run={action} />,
  }), [failedSourceId, replayErrorMessage, setNodeMenu, requireDocument, view.referenceObservations, activeRuntime, referenceRootLabels, hasDraft, view.busy, action]);
  const stageReplacement: React.ComponentProps<typeof ReplaceMaterialsPanel>['onStage'] = (id, pair, metadata) => {
    requireDocument().clearReplayPreview();
    requireDocument().replacementStrategy = requireDocument().c.getState().project.strategy;
    setReplacements(previous => ({ ...previous, [String(id)]: { pair, ...metadata } }));
  };
  const removeReplacement = (id: SourceId) => {
    requireDocument().clearReplayPreview();
    setReplacements(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => Number(key) !== id)));
  };
  const sequencePairs = state?.project.strategy.sequences;
  const sequenceSources = state?.project.strategy.sources;
  const materialFiles = state?.project.materialFiles;
  const superseded = React.useMemo(() => sequenceSources ? supersededMaterialIds({ sources: sequenceSources, target: state?.project.target, replayRecipes: state?.project.replayRecipes, keepInputBaselines: state?.project.keepInputBaselines }) : new Set(), [sequenceSources, state?.project.target, state?.project.replayRecipes, state?.project.keepInputBaselines]);
  const currentSources = React.useMemo(() => (sequenceSources || []).filter(source => !superseded.has(source.id)), [sequenceSources, superseded]);
  // Selection changes project identity, not the biological content or its labels.
  const sequences = React.useMemo(() => (sequencePairs || []).filter(sequence => sequence.type === 'TextFileSequence' && !superseded.has(sequence.id)).map(sequence => {
    const data = recordMolecule(sequence);
    if (!sequenceSources) throw new Error('Sidebar material names require project sources');
    const naming = { materialFiles, strategy: { sources: sequenceSources } };
    const summary = sequenceSummary(sequence, { ...data, name: materialDisplayName(sequence.id, data, naming) });
    return { id: sequence.id, name: summary.name, length: summary.length };
  }), [sequencePairs, sequenceSources, materialFiles, superseded]);
  const records = state && runtime.current?.toolRecords();
  const currentRecord = records?.currentRecord;
  const materialChoices = projectMaterials(state?.project);
  const exportDisplayName = activeRuntime?.kind === 'molecule'
    ? activeRuntime.fileStatus.fileName || documents.find(document => document.key === activeDocument)?.name || t('collab:workbenchShell.unnamedMoleculeDocument')
    : materialChoices.find(sequence => sequence.id === currentRecord?.sequenceId)?.name || currentRecord?.recordName;
  const toolTargetChanged = !!tool?.targetRecordKey && tool.targetRecordKey !== currentRecord?.key;
  React.useEffect(() => {
    if (!toolTargetChanged) return;
    setTool(null);
    setContextView(current => current === 'tools' ? (reference ? 'reference' : null) : current);
  }, [toolTargetChanged, setTool, setContextView, reference]);
  const openedSearchHandles = React.useMemo(() => documents.flatMap(tab => {
    const session = runtime.workspace?.sessions.get(tab.sessionKey);
    return session ? openedFileHandles(session) : [];
  }), [documents, runtime]);
  const currentData = currentRecord?.data;
  const requireCurrentSequenceId = () => {
    const id = currentRecord?.sequenceId;
    if (typeof id !== 'number') throw Object.assign(new Error(t('collab:workbenchProjection.openDnaFirst')), { code: 'WORKBENCH_PROJECTION_OPEN_DNA_FIRST' });
    return id;
  };
  const setAnnotationsHidden = workbenchView.setAnnotationsHidden;
  const physicalPrimerVisibility = usePhysicalPrimerVisibility({ sequenceData: currentData, primers: state?.project.strategy.primers, setAnnotationsHidden });
  const primerPaint = usePrimerDisplayProjection({ record: currentRecord, settings: state?.project.strategy.globalPrimerSettings,
    templateVersion: state?.draft?.templateVersion, editing: hasDraft, oligos: state?.project.strategy.primers, onSearchBatch: runtime.current?.searchDisplayPrimerBindings });
  if (runtime.current) runtime.current.primerPaint = primerPaint;
  const titleProvidedBy = state && runtime.current?.kind !== 'molecule' ? 'workbench-context-tab-tools' : undefined;
  const [replacementCloseDisabled, setReplacementCloseDisabled] = React.useState(false);
  const outerToolHeader = !!tool && ['searchMaterials', 'compareMaterials', 'replaceMaterials'].includes(tool.type);
  // A project and its material tabs share a session. Closing a different tool is not closing search.
  const searchDocument = runtime.current?.key;
  const searchWorkspace = runtime.workspace;
  const localSearch = React.useMemo<{ draft?: LocalSearchDraft } | undefined>(
    () => searchWorkspace && searchDocument ? {} : undefined, [searchWorkspace, searchDocument]);
  const closeTool = () => {
    if (tool?.type === 'searchMaterials' && localSearch) localSearch.draft = undefined;
    setTool(null);
    setContextView(reference ? 'reference' : null);
  };
  const toolLabels: Record<string, string> = { compareMaterials: t('collab:shared.materialComparison'), searchMaterials: t('collab:shared.materialSearch'), annotationList: t('collab:workbenchShell.annotationList'), editSequenceEnds: t('collab:workbenchShell.sequenceEnds'), existingPrimer: t('collab:workbenchShell.existingPrimerBinding'), exportLocalSequence: t('collab:workbenchShell.localImage'), replaceMaterials: t('collab:workbenchShell.replacementReplay') };
  const locateCurrent: NonNullable<React.ComponentProps<typeof AnnotationListPanel>['onLocate']> = coordinate => {
    if (!currentRecord) throw new Error('Locating an annotation requires its current record');
    return invoke(r => r.locateToolRange({ source: { key: currentRecord.key, sequenceId: currentRecord.sequenceId }, ...coordinate }));
  };
  const toolsContext = tool && !toolTargetChanged && <WorkbenchRegionErrorBoundary key={tool.type + ":" + (tool.targetRecordKey ?? runtime.current?.key)} name={toolLabels[tool.type]} onClose={closeTool}>
    {tool.type === 'replaceMaterials' && <ReplaceMaterialsPanel titleProvidedBy={titleProvidedBy} onCloseDisabledChange={setReplacementCloseDisabled} key={tool.targetId} sequences={sequences} targetId={tool.targetId} onTargetChange={id => setTool(current => { if (!current) throw new Error('Replacement target changes require an open tool'); return { ...current, targetId: id, reloadRequest: null }; })}
      replacements={replacements} directory={pickerDirectory} reloadSource={tool.targetId === undefined ? null : reloadSourceFor(tool.targetId)} reloadRequest={tool.reloadRequest} busy={view.busy || hasDraft}
      onStage={stageReplacement} onRemove={removeReplacement} onPreview={() => action({ operation: 'previewReplay', content: 'full', replacements: Object.fromEntries(Object.entries(replacements).map(([id, entry]) => [id, entry.pair])) })} onClose={closeTool} />}
    {tool.type === 'compareMaterials' && <MaterialComparisonPanel titleProvidedBy={titleProvidedBy} sources={records?.comparisonSources || []} sourcePrefixes={records?.comparisonPrefixes()} initialRightKey={currentRecord?.key}
      onBackToSearch={localSearch?.draft ? () => {
        if (localSearch.draft) localSearch.draft.focusQuery = true;
        runtime.current?.openTool('searchMaterials');
      } : undefined} onClose={closeTool} onLocate={location => invoke(r => r.locateToolRange(location))} />}
    {tool.type === 'searchMaterials' && <SelectionMaterialSearch localSearch={localSearch} titleProvidedBy={titleProvidedBy} hasDocuments={documents.length > 0} currentRecord={currentRecord} openedRecords={records?.openedRecords} projectRecords={records?.projectRecords} roots={libraryRoots} libraryProgressSource={runtime.workspace?.library} openedHandles={openedSearchHandles} onResolveLibraryFile={resolveLibraryFile} onSearchLibrary={options => requireWorkspace().run({ operation: 'searchLibrary', ...options })} initialScope={tool.scope} scopeRequest={tool} onClose={closeTool}
      externalRequestsEnabled={externalRequestsEnabled}
      onLocateHit={hit => invokeWorkspace(workspace => workspace.locateSearchHit(hit))} onFindCurrent={() => {
        const owner = workbenchView.getDocumentViewState();
        if (owner) owner.write('findTool', { ...(owner.read('findTool') ?? defaultFindState), isOpen: true, focusInput: true }, 'user');
      }} />}
    {tool.type === 'annotationList' && currentRecord && currentData && <AnnotationListPanel draftActive={draftDocumentActive} onConfirmDraft={() => action({ operation: 'confirmDraft' })} onCancelDraft={() => action({ operation: 'cancelDraft' })} sequenceId={requireCurrentSequenceId()} sequenceData={currentData} busy={view.busy} onAddAnnotations={editorReadOnly ? undefined : args => invoke(r => r.addAnnotations(args))} onLocate={locateCurrent} onClose={closeTool} />}
    {tool.type === 'editSequenceEnds' && currentRecord && currentData && <SequenceEndEditorPanel draftActive={draftDocumentActive} onConfirmDraft={() => action({ operation: 'confirmDraft' })} onCancelDraft={() => action({ operation: 'cancelDraft' })} sequenceId={currentRecord.sequenceId ?? currentData.id} name={currentRecord.recordName} sourceBasis={terminalSourceBasis(currentData)} busy={view.busy} readOnly={editorReadOnly || currentRecord.sequenceId == null}
      onInspect={runtime.current?.inspectTerminalState} onPreview={operation => invoke(r => r.previewTerminalEdit(operation))} onApply={editorReadOnly ? undefined : result => invoke(r => r.applyTerminalEdit(result))} onClose={closeTool} />}
    {tool.type === 'existingPrimer' && currentRecord && currentData && currentRecord.sequenceId != null && <ExistingPrimerBindingPanel draftActive={draftDocumentActive} onConfirmDraft={() => action({ operation: 'confirmDraft' })} onCancelDraft={() => action({ operation: 'cancelDraft' })} primer={state?.project.strategy.primers.find(primer => primer.id === tool.primerId)} sequenceId={currentRecord.sequenceId} sequenceData={currentData} busy={view.busy}
      onSearch={runtime.current?.searchPrimerBindings} onAttachExistingPrimer={editorReadOnly ? undefined : args => invoke(r => r.attachExistingPrimer(args))} onInspect={runtime.current?.inspectPrimerBinding} onClose={closeTool} />}
    {tool.type === 'exportLocalSequence' && currentRecord && currentData && <SelectionLocalSequenceExport displayName={exportDisplayName} sequenceData={currentData} primerDisplayProjection={primerPaint.projections} onClose={closeTool} />}
  </WorkbenchRegionErrorBoundary>;
  const taskDraft = state?.taskDraft;
  const isTaskPreview = !!(taskDraft?.previewId && taskDraft.previewId === preview?.previewId);
  const hasOtherResults = !!(!isTaskPreview && (preview || replayResult || analysis));
  const hasOperationContent = !!taskDraft || hasOtherResults;
  const taskContextView = contextView === 'results' ? isTaskPreview ? 'design' : hasOtherResults ? 'results' : taskDraft ? 'design' : null
    : contextView === 'design' && !taskDraft ? hasOtherResults ? 'results' : reference ? 'reference' : null
    : contextView === 'tools' && !tool || contextView === 'reference' && !reference ? null : contextView;
  const taskDocument = documents.find(document => document.key === activeDocument && document.kind === 'molecule');
  const taskDocumentName = taskDocument ? taskDocument.name || t('collab:workbenchShell.unnamedMoleculeDocument') : null;
  const taskMaterials = React.useMemo(() => {
    const materials = taskDocumentName ? sequences.map(sequence => ({ ...sequence, name: taskDocumentName })) : sequences;
    const graph = state?.project.strategy;
    if (!graph || !taskDraft) return materials;
    const blocked = blockedStepInputIds(graph, taskDraft.targetSourceId ?? undefined);
    const superseded = supersededMaterialIds({ ...graph, target: state.project.target, replayRecipes: state.project.replayRecipes, keepInputBaselines: state.project.keepInputBaselines });
    return materials.filter(sequence => !blocked.has(sequence.id) && !superseded.has(sequence.id));
  }, [state?.project, taskDraft, sequences, taskDocumentName]);
  const contextNavigation = (closeContext: () => void) => {
    const pages = [
      ...(taskDraft && !addingStartingMaterial ? [{ value: 'design', label: t('collab:taskOperation.task') }] : []),
      ...(hasOtherResults ? [{ value: 'results', label: t('collab:workbenchShell.candidates') }] : []),
      ...(tool ? [{ value: 'tools', label: toolLabels[tool.type] }] : []),
      ...(reference ? [{ value: 'reference', label: t('collab:workbenchShell.reference') }] : []),
    ];
    const collapseTask = () => { closeContext(); resumeTask.current?.focus(); };
    const tabbed = pages.length > 1;
    const single = pages[0];
    // Other single panels already provide their own title and close action.
    if (!tabbed && single?.value !== 'design' && !(single?.value === 'tools' && outerToolHeader)) return null;
    const header = <Box sx={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
      {tabbed ? <Tabs sx={{ minWidth: 0, flex: 1 }} variant="scrollable" scrollButtons={false} visibleScrollbar value={taskContextView ?? false} onChange={(_, value) => setContextView(value)} aria-label={t('collab:workbenchShell.designResults')}>
        {pages.map(({ value, label }) => <Tab key={value} label={label} value={value} id={`workbench-context-tab-${value}`} aria-controls={`workbench-context-${value}`} />)}
      </Tabs> : <Typography component="h2" variant="subtitle1" id={`workbench-context-tab-${single.value}`} sx={{ flex: 1, minWidth: 0, px: 2, py: 1, fontWeight: 600, overflowWrap: 'anywhere' }}>{single.label}</Typography>}
      {taskContextView === 'design' && tabbed ? <Tooltip title={t('collab:resultPanelUx.collapseTask')}><IconButton aria-label={t('collab:resultPanelUx.collapseTask')} onClick={collapseTask}><ChevronRight /></IconButton></Tooltip>
        : taskContextView === 'design' ? <Button size="small" sx={{ flexShrink: 0, mx: 0.5 }} onClick={collapseTask}>{t('collab:resultPanelUx.collapseTask')}</Button>
        : contextView === 'tools' && outerToolHeader && <Tooltip title={t('ui:close')}><span><IconButton aria-label={t('ui:close')} color="inherit" disabled={tool?.type === 'replaceMaterials' && replacementCloseDisabled} onClick={closeTool}><Close /></IconButton></span></Tooltip>}
    </Box>;
    return { tabbed, header };
  };
  const overlapAnalysis = analysis?.operation === 'analyzeJunctions' ? analysis.result : null;
  const resultsContext = React.useCallback((onClose: () => void, intro?: React.ReactNode, titleProvidedBy?: string) => <>
      {replayResult?.status === 'failed' && (!('kind' in replayResult) || replayResult.kind !== 'recompute') && <Alert severity="error" closeText={t('ui:close')} onClose={() => action({ operation: 'discardPreview' }).catch(() => {})}>
        {t('collab:workbenchShell.replacementFailed', { id: replayResult.failedSourceId, message: errorDisplayMessage(replayResult.error) })}
        {state?.project.strategy.sources.some(source => source.id === replayResult.failedSourceId) && <Button size="small" disabled={view.busy || hasDraft} onClick={() => documentAction(r => r.openSource(replayResult.failedSourceId))}>{t('collab:workbenchShell.locateFailedStep')}</Button>}
        {replayResult.error.details && <details><summary>{t('collab:workbenchShell.failureDetails')}</summary><Box component="pre" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(replayResult.error.details, null, 2)}</Box></details>}
      </Alert>}
      {(committedResult?.entry.operation?.method === 'primer_design' ? state?.project.primerDesigns : [])?.at(-1)?.pairs?.filter((pair): pair is typeof pair & { sourceId: SourceId } => pair.sourceId !== undefined).map(pair => <Button key={pair.sourceId} disabled={view.busy || hasDraft} onClick={() => documentAction(r => r.openSource(pair.sourceId, pair))}>{t('collab:workbenchShell.usePrimerPair', { v1: pair.sourceId })}</Button>)}

      <CandidatePanel intro={intro} titleProvidedBy={titleProvidedBy} commitLabel={referenceCommitLabels[String(preview?.method)] && t(referenceCommitLabels[String(preview?.method)])} singleCandidate={preview?.candidates.some(candidate => candidate.kind === 'project' && candidate.referenceObservation) || preview?.method === 'previewDetachProjectReference'} renderCandidate={id => {
        const candidate = previewState?.candidates.find(candidate => candidate.candidateId === id)
          ?? (committedResult?.candidate.candidateId === id ? committedResult.candidate : undefined);
        if (!candidate || !state?.project) return null;
        if (candidate.kind === 'project' && (candidate.referenceObservation || previewState?.method === 'previewDetachProjectReference')) {
          return <ReferenceCandidateDetails candidate={candidate} rootLabels={referenceRootLabels} />;
        }
        if (candidate.kind === 'operation' || candidate.kind === 'project' && (candidate.outputId !== undefined || candidate.outputIds?.length || candidate.steps?.length || candidate.replay)) {
          return <CandidateGraph candidate={candidate} project={state.project} />;
        }
        if (candidate.sequence) return <NativeCandidateSummary candidate={{ sequence: candidate.sequence }} />;
        return candidate.imported?.map(pair => <details key={pair.sequence.id}><summary>{pair.name} · {pair.length} bp</summary><NativeCandidateSummary candidate={pair} /></details>);
      }} compact={isTaskPreview} onClose={onClose} onOpenProduct={id => invoke(r => r.openSequenceDocument(id))} sequences={sequences} committedProducts={committedResult ? committedProducts?.map(sequence => ({ id: sequence.id, name: materialDisplayName(sequence.id, recordMolecule(sequence), committedResult.project) })) : undefined} preview={preview} selectedCandidateId={committedCandidateId ?? candidateId} committedCandidateId={committedCandidateId} onSelect={setCandidateId} onMaterialSelection={previewState ? (id, selectedRecords) => action({ operation: 'previewImportMaterials', content: 'full', candidateId: id, selectedRecords, baseState: previewState.baseState }) : undefined} disabled={view.busy || hasDraft} onExportFile={(id, kind) => invoke(r => r.saveReplayFile(id, kind))} onCommit={id => invoke(r => r.commitCandidate(id))} onDiscard={isTaskPreview ? undefined : () => committedResult ? dismissCommittedResult() : action({ operation: 'discardPreview' })}
        staleActionLabel={t(preview?.method === 'recompute' ? 'collab:candidate.recalculate' : preview?.method === 'replay_project' ? 'collab:candidate.replaceMaterials' : 'collab:candidate.openStep')}
        onResolveStale={() => {
          if (preview?.method === 'recompute') return action({ operation: 'previewRecompute', content: 'full' });
          if (preview?.method === 'replay_project') { setTool({ type: 'replaceMaterials' }); setContextView('tools'); setContextRequest(value => value + 1); return; }
          const stepIds = preview?.candidates.flatMap(candidate => [candidate.targetSourceId, candidate.source?.id, ...(candidate.pairs || []).map(pair => pair.sourceId)]);
          const step = currentSources.find(source => source.input.length > 0 && stepIds?.includes(source.id));
          if (step) return documentAction(r => r.openSource(step.id));
          setContextView('design'); setContextRequest(value => value + 1);
        }} onError={reportError} />
      {preview?.status === 'ready' && preview.candidates.filter(candidate => candidate.kind === 'primers').map(candidate => <Stack key={candidate.candidateId} sx={{ p: 1 }} spacing={.5}>
        <Typography variant="body2">{t('collab:workbenchShell.candidatePcrs', { v1: candidate.pairs?.map(pair => pair.sourceId !== undefined ? '#' + pair.sourceId : t('collab:workbenchShell.templatePrefix') + pair.templateId).join(t('collab:shared.listSeparator')) })}</Typography>
        {candidate.primers.map((primer, index) => { const template = candidate.templateRefs?.[index]; return template && <Button key={primer.id} disabled={view.busy || hasDraft} onClick={() => setPrimerCandidateEdit({ candidateId: candidate.candidateId, primer, templateId: template.sequenceId })}>{t('collab:workbenchShell.editCandidate', { v1: primer.name })}</Button>; })}
      </Stack>)}
      {preview?.candidates.filter(candidate => candidate.kind === 'primers').map(candidate => <details key={candidate.id} className="workbench-detail"><summary>{t('collab:workbenchShell.primerStructures')}</summary>{candidate.primerChecks.map(primer => <span key={primer.primerId}>{primer.name}<PrimerInfoIcon primerDetails={{ id: primer.primerId, name: primer.name, sequence: primer.sequence, length: primer.sequence.length, ...primer.fullPrimer }} pcrDetails={[]} /></span>)}{candidate.pairChecks.map(pair => <details key={pair.primerIds.join('-')}><summary>{t('collab:workbenchShell.heterodimer', { v1: pair.names.join(' × ') })}</summary>{pair.heterodimer?.figure ? <Table size="small"><TableBody><Primer3Figure figure={pair.heterodimer.figure} /></TableBody></Table> : <Typography>{pair.heterodimer?.status === 'no-structure' ? t('collab:shared.noStructure') : pair.heterodimer?.reason || t('collab:workbenchShell.missingStructure')}</Typography>}</details>)}</details>)}
      {analysis && <details className="workbench-detail"><summary>{t('collab:workbenchShell.readOnlyChecks')}</summary><Paper variant="outlined" sx={{ p: 1 }}><Typography variant="subtitle2">{t('collab:workbenchShell.readOnlyChecksTitle', { v1: JSON.stringify(analysis.result.baseState) !== JSON.stringify(state?.baseState) ? t('collab:workbenchShell.staleChecks') : '' })}</Typography>{overlapAnalysis && <>{overlapAnalysis.pairs.length ? overlapAnalysis.pairs.map((pair, i) => <Typography key={i} variant="body2">{overlapPairLabel(pair)}</Typography>) : <Typography variant="body2">{t('collab:workbenchShell.noOverlap')}</Typography>}<Typography variant="caption">{t('collab:editChecks.overlapLimits')}</Typography></>}</Paper></details>}</>, [replayResult, state?.project, state?.baseState, committedCandidateId, candidateId,
    sequences, preview, committedProducts, analysis, view.busy, hasDraft, action, documentAction, invoke, reportError, setCandidateId, setPrimerCandidateEdit, currentSources, setTool, setContextView, setContextRequest, previewState, overlapAnalysis, committedResult, dismissCommittedResult, isTaskPreview, referenceRootLabels]);
  const [discarded, setDiscarded] = React.useState<{ owner: WorkbenchDocumentRuntime; sourceId: number | null } | null>(null);
  React.useLayoutEffect(() => {
    // The graph remains inert until the discard command finishes.
    if (!discarded || view.busy) return;
    setDiscarded(null);
    if (discarded.owner !== activeRuntime) return;
    const menu = discarded.sourceId === null ? null : document.querySelector<HTMLElement>(
      `[data-graph-node-id="${discarded.sourceId}"] [aria-haspopup="menu"]`,
    );
    (menu ?? document.querySelector<HTMLElement>('.workbench-view-toolbar [aria-current="page"]')
      ?? document.querySelector<HTMLElement>('.workbench-open-files [role="tab"][aria-selected="true"]')
      ?? document.querySelector<HTMLElement>('.workbench-open-files [aria-haspopup="dialog"]'))?.focus();
  }, [activeRuntime, discarded, view.busy]);
  const designContext = React.useCallback((onClose: () => void) => taskDraft && <TaskOperationPanel
    onDiscarded={() => { if (activeRuntime) setDiscarded({ owner: activeRuntime, sourceId: taskDraft.targetSourceId }); }}
    titleProvidedBy="workbench-context-tab-design" task={taskDraft}
    source={currentSources.find(source => source.id === taskDraft.targetSourceId) ?? operationTaskSource(taskDraft)} materials={taskMaterials} primers={state?.project.strategy.primers ?? []} primerPair={taskPrimerPair?.sourceId === taskDraft.targetSourceId ? taskPrimerPair : null}
    disabled={view.busy || hasDraft} hasResult={isTaskPreview} results={isTaskPreview ? controls => resultsContext(onClose, controls, 'workbench-context-tab-design') : undefined} />,
  [activeRuntime, taskDraft, currentSources, taskMaterials, taskPrimerPair, state?.project.strategy.primers, view.busy, hasDraft, isTaskPreview, resultsContext]);
  // Keep the project navigation in place until promotion. Only the material tab owns draft actions.
  const draftControls = React.useMemo(() => biologyState && draft && <div className="workbench-draft">
    <DraftControls draft={{ ...draft, inPlace: runtime.current?.kind === 'molecule', createsSequence, hasDownstream: downstreamIds(biologyState.project, [draft.targetId]).length > 0, hasChanges: createsSequence || !!draft.primerChanges?.length, targetName: sequences.find(sequence => sequence.id === draft.targetId)?.name }} disabled={view.busy || !draftDocumentActive} onConfirm={() => action({ operation: 'confirmDraft' })} onCancel={() => action({ operation: 'cancelDraft' })} onError={reportError} onEditPrimer={setPrimerDialogEdit} />
    <DraftBiologicalChecks biology={requireDocument().draftBiology} state={biologyState} />
  </div>, [draftDocumentActive, draft, biologyState, createsSequence, sequences, view.busy, action, reportError, runtime, setPrimerDialogEdit, requireDocument]);
  const projectSession = runtime.current?.workspace.projectFor(activeDocument);
  const sidebarProject = projectSession?.snapshot.project;
  const unnamedProjectName = t('collab:workbenchShell.unnamedCloningProject'), unnamedMoleculeName = t('collab:workbenchShell.unnamedMoleculeDocument');
  // Every open document is listed; `documents` changes on open/close/rename and on background Agent edits.
  const sidebarEntries = React.useMemo(() => [...(runtime.current?.workspace.sessions.values() || [])]
    .map(session => {
      const project = session.snapshot.project;
      return { key: session.key, kind: session.kind === 'project' ? 'project' as const : 'molecule' as const, active: session === activeRuntime,
        name: session.fileStatus?.fileName || project?.name || (session.kind === 'project' ? unnamedProjectName : unnamedMoleculeName),
        circular: session.kind === 'molecule' ? session.selectedData(session.nativeDocument.rootMoleculeId).circular : undefined,
        materials: session.kind === 'project' ? projectMaterials(project) : [] };
    // Sessions live in a mutable runtime; these state values are the signals that their snapshots or names changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [documents, projectSession, activeRuntime, sidebarProject, state?.project, fileStatus, runtime, unnamedProjectName, unnamedMoleculeName]);
  const documentList = React.useMemo(() => documents.map(document => {
    const session = runtime.current?.workspace.documentSession(document.key);
    const label = tabLabel(document, session, referenceRootLabels);
    return {
      ...document, ...label,
      // Session projection is content-cached; hovering and selecting never parse DNA for icons.
      circular: document.kind === 'project' ? undefined : session?.selectedData(document.sequenceId)?.circular,
      identity: document.kind === 'molecule' ? t('collab:documentSessions.independentDna')
        : document.kind === 'project-node' ? t('collab:workbenchShell.projectMaterial', { v1: document.sequenceId })
          : t('collab:workbenchShell.cloningProject'),
    };
  // Session snapshots live behind runtime.current; invalidate on content edits, not selection/hover.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [documents, unnamedProjectName, unnamedMoleculeName, runtime, referenceRootLabels, state?.project.strategy, state?.draft]);
  const active = documentList.find(document => document.key === activeDocument);
  const activeKind = active?.kind;
  const currentMaterialId = activeKind === 'project-node' || (activeKind === 'project' && projectSection === 'sequence') ? currentRecord?.sequenceId : undefined;
  const directories = React.useMemo(() => documentQualifiers(documentList), [documentList]);
  const sidebarDocuments = React.useMemo(() => {
    return sidebarEntries.map(entry => {
      const directory = directories.get(entry.key);
      return { ...entry, name: directory?.fullName ?? entry.name, currentMaterialId: entry.active ? currentMaterialId : undefined };
    });
  }, [sidebarEntries, directories, currentMaterialId]);
  const ownerProject = activeKind === 'project-node' ? sidebarDocuments.find(entry => entry.key === activeRuntime?.key) : undefined;
  const referenceContext = reference && <SequenceReference reference={reference} reverse={referenceReverse} onReverseChange={setReferenceReverse} onClose={() => { setReference(null); setContextView(tool ? 'tools' : null); }} />;
  const sequenceTools = React.useMemo(() => <WorkbenchSequenceTools onOpenTool={type => { try { runtime.current?.openTool(type); } catch (error) { reportError(error); } }} key={activeDocument} editorName="mainEditor" sequenceDataId={editorSequenceDataId} sequenceId={currentRecord?.sequenceId ?? null} onSelectionOrCaretChanged={selection => runtime.current?.selectRange(sharedSequenceSelection(selection))} onOpenVerification={({ sequenceId }) => documentAction(async r => {
    if (r.c.getState().draft) throw new Error(t('collab:workbenchShell.resolveDraftBeforeSequencingOpen'));
    await r.openSequenceDocument(sequenceId);
    setVerificationId(sequenceId);
  })} />, [activeDocument, editorSequenceDataId, currentRecord?.sequenceId, runtime, documentAction, reportError, setVerificationId]);
  const primerDisplay = React.useMemo(() => ({ ...primerPaint, physicalPrimerVisibility, physicalPrimersPanel: CurrentDnaPrimersPanel, physicalPrimerDocumentKey: currentRecord?.key, documentName: exportDisplayName, minBasesPerRow, setMinBasesPerRow, maxBasesPerRow, setMaxBasesPerRow, charWidth: MAIN_CHAR_WIDTH, rowFontSize: MAIN_ROW_FONT_SIZE, onDeleteAnnotations: (args: Parameters<WorkbenchDocumentRuntime['removeAnnotations']>[0]) => invoke(r => r.removeAnnotations(args)) }), [primerPaint, physicalPrimerVisibility, currentRecord?.key, exportDisplayName, minBasesPerRow, maxBasesPerRow, setMinBasesPerRow, setMaxBasesPerRow, invoke]);
  const hasUnsavedInput = activeRuntime?.unsavedInput().any || false;
  const filesPanel = React.useMemo(() => <WorkbenchFilesPanel historyNavigation={state && <HistoryNavigation history={state.history} disabled={view.busy} onJump={cursor => action({ operation: 'jump', cursor }).catch(() => {})} />} noDocument={!state} documentKind={activeRuntime?.kind === 'molecule' ? 'molecule' : 'project'} dirty={hasUnsavedInput} busy={view.busy} hasDraft={hasDraft} requiresDraftResolution={state?.history.requiresDraftResolution} status={fileStatus} onNewProject={newProject} onDuplicateProject={(activeKind === 'project' || activeKind === 'project-node') ? duplicateProject : undefined} onOpenFiles={openFiles} onOpenHandles={openBatch} beforePickOpen={beforePickOpen} openPickerOptions={openPickerOptions} onSave={() => invoke(r => r.save())} onSaveAs={() => invoke(r => r.save(true))} onSaveMolecule={() => invoke(r => r.saveMolecule())} onExportProject={() => invoke(r => r.exportProject())} onExportSequence={format => invoke(r => r.exportSequence(format))} onExportPrimers={() => invoke(r => r.exportPrimers())} onImportMaterials={files => invoke(r => r.importMaterials(files))} onError={reportError} />,
    [activeKind, activeRuntime?.kind, hasUnsavedInput, state, view.busy, hasDraft, fileStatus, invoke, reportError, newProject, duplicateProject, openFiles, openBatch, beforePickOpen, openPickerOptions, action]);
  const [, setFilesVisible] = useBrowserPreference('filesVisible');
  const { excludedDirectoryNames } = useConfig();
  const [exportTarget, setExportTarget] = React.useState<SequenceFileExport | null>(null);
  const sidebarMaterialMenu = React.useCallback((position: { left: number; top: number }, key: string, id: number) => {
    setNodeMenu({ ...position, id, documentKey: key });
  }, [setNodeMenu]);
  const documentMenu = useDocumentContextMenu({ runtime, onMaterialMenu: sidebarMaterialMenu, roots: rootState, busy: view.busy, run: workspaceAction, onReveal: () => setFilesVisible(true) });
  const historyPanel = React.useMemo(() => state ? <HistoryPanel entries={entries} cursor={state.history.cursor} trimmedCount={state.history.trimmedCount} draft={state.draft} requiresDraftResolution={state.history.requiresDraftResolution} showDraftControls={false} disabled={view.busy} onJump={(_, entry) => action({ operation: 'jump', cursor: entry.index })} onError={reportError} /> : null,
    [state, entries, view.busy, action, reportError]);
  const sidebarPanel = React.useMemo(() => <FolderSidebar beforeModifyEntry={handle => assertEntryNotOpen(handle, requireWorkspace().sessions.values())} rootState={rootState} progressSource={runtime.workspace?.library} onReauthorize={rootId => requireWorkspace().library.reauthorize(rootId)} onWriteRootMarker={rootId => requireWorkspace().library.writeMarker(rootId)} onRemoveRoot={rootId => requireWorkspace().library.remove(rootId)} onReindex={rootId => requireWorkspace().library.reindex(rootId)} onRootChanges={(rootId, changes) => requireWorkspace().library.reindex(rootId, changes)} onEntryMoved={(rootId, oldPath, newPath) => requireWorkspace().library.recordMove(rootId, oldPath, newPath)} onRenameRoot={rootId => requireWorkspace().library.rename(rootId)} onActivateRoot={rootId => requireWorkspace().library.activate(rootId)} onRootReadError={(rootId, cause) => requireWorkspace().library.readFailed(rootId, cause)} onClearReveal={() => requireWorkspace().library.clearReveal()} onSearchLibrary={() => openLibrarySearch()} onSearchRoot={openLibrarySearch} disabled={view.busy} onOpenFiles={openFiles} onOpenHandles={openBatch} beforePickOpen={beforePickOpen} openPickerOptions={openPickerOptions} onOpenFile={openSidebarFile} />,
    [rootState, runtime.workspace?.library, openLibrarySearch, view.busy, openSidebarFile, openFiles, openBatch, beforePickOpen, openPickerOptions, requireWorkspace]);
  const documentTabs = React.useMemo(() => <DocumentTabs onClearReveal={() => requireWorkspace().library.clearReveal()} projects={sidebarDocuments} onMaterialContextMenu={sidebarMaterialMenu} onOpenMaterial={(key, id) => documentAction(r => { const session = r.workspace.sessions.get(key); if (!session) throw new Error(t('collab:workbenchDocuments.closedDocument')); return session.openSequenceDocument(id); })} documents={documentList} activeDocument={activeDocument} onDocumentContextMenu={documentMenu.openDocument} disabled={view.busy} onSelect={key => documentAction(r => r.showDocument(key))} onClose={key => documentAction(r => r.closeDocument(key))} />,
    [requireWorkspace, sidebarDocuments, sidebarMaterialMenu, documentList, activeDocument, view.busy, documentAction, documentMenu.openDocument]);
  const targetId = taskDraft?.targetSourceId;
  const originId = taskDraft?.method === '' && taskDraft.inputIds.length === 1 ? taskDraft.inputIds[0] : null;
  const targetName = targetId != null ? currentSources.find(source => source.id === targetId)?.output_name
    : originId != null ? taskMaterials.find(material => material.id === originId)?.name : null;
  const operationLabel = targetId != null
    ? t('ui:edit') + ' #' + targetId
    : originId != null ? t('collab:taskOperation.fromMaterial', { id: originId })
    : t(taskDraft ? 'collab:taskOperation.task' : 'collab:workbenchShell.candidates');
  const editAccess = useLatestCallback((targetId: number): 'blocked' | 'annotations' | 'content' => {
    if (!state || (state.draft && state.draft.targetId !== targetId)) return 'blocked';
    return canStageContentEdit(state.project, targetId, activeRuntime?.kind === 'molecule') ? 'content' : 'annotations';
  });
  const toolbar = React.useMemo(() => <>

      <EditSyncStatus runtime={runtime} />
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1 }}>
        <AgentRequestStatus />
        {hasOperationContent && <Button ref={resumeTask} size="small" variant="text" startIcon={<ViewSidebarOutlined />}
          title={targetName ? operationLabel + ' ' + targetName : operationLabel} sx={{ minWidth: 0, maxWidth: 'min(18vw, 100%)', whiteSpace: 'nowrap' }}
          onClick={() => { setContextView(taskDraft ? 'design' : 'results'); setContextRequest(value => value + 1); }}>
          <Typography component="span" variant="inherit" noWrap sx={{ flexShrink: 0, maxWidth: '100%' }}>{operationLabel}</Typography>
          {targetName && <Typography component="span" variant="inherit" noWrap sx={{ ml: 0.5 }}>{targetName}</Typography>}
        </Button>}
      </Box>
      <Stack direction="row" alignItems="center" spacing={.5} sx={{ ml: 'auto', flexShrink: 0 }}>
        {activeKind === 'project' && <ProjectNavigation projectSection={projectSection} setProjectSection={setProjectSection} busy={view.busy} />}
        <WorkspaceSwitcher runtime={runtime} />
        <WorkbenchHelp />
        <ShortcutOverlay editAccess={editAccess} />
        <BrowserPreferencesControl />
      </Stack>
    </>,
    [activeKind, projectSection, setProjectSection, view.busy, editAccess, runtime, hasOperationContent, taskDraft, operationLabel, targetName, setContextView, setContextRequest]);
  const diagnostics = React.useMemo(() => <WorkbenchDiagnostics documentKey={activeRuntime?.key || null} fileStatus={fileStatus} />, [activeRuntime?.key, fileStatus]);
  // The pending open/create candidate is read back through state, not only the command response.
  const pendingDocument = view.pendingDocument || null;
  const errorMessage = view.error ? errorDisplayMessage(view.error) : null;
  const errorDetails: Record<string, unknown> = view.error ? businessErrorData(view.error).details : {};
  const errorPath = typeof errorDetails.path === 'string' ? errorDetails.path : '';
  const sessionNoticeMessage = view.sessionNotice ? errorDisplayMessage(view.sessionNotice) : null;
  const notice = React.useMemo(() => <><WorkbenchViewportNotice runtime={runtime} />
    {readyRecomputeId && readyRecomputeId !== dismissedRecomputeId && <Alert severity="info" closeText={t('ui:close')} onClose={() => setDismissedRecomputeId(readyRecomputeId)}>{t('collab:scheme.recomputeReady')}</Alert>}
    <RecomputeFailureNotice result={replayResult} project={state?.project} disabled={view.busy}
      onOpenStep={id => documentAction(r => r.openSource(id))} onClose={() => action({ operation: 'discardPreview' }).catch(() => {})} />{pendingDocument && <Alert severity="info" data-testid="pending-document" action={<Stack direction="row" spacing={1}>
      <Button size="small" variant="contained" onClick={() => workspaceAction(workspace => workspace.run({ operation: 'commitCandidate', candidateId: pendingDocument.candidateId }))}>{t('collab:projectFiles.confirmOpen')}</Button>
      <Button size="small" color="primary" onClick={() => workspaceAction(workspace => workspace.run({ operation: 'discardPreview' }))}>{t('collab:projectFiles.cancelOpen')}</Button>
    </Stack>}>{pendingDocument.kind === 'new' ? t('collab:projectFiles.pendingNew') : t('collab:projectFiles.pendingOpen', { v1: pendingDocument.name || t('collab:workbenchShell.unnamedCloningProject') })}</Alert>}{state?.warnings?.map(warning => <Alert key={warning.code + ('attachmentId' in warning ? warning.attachmentId : undefined)} severity="warning">{errorDisplayMessage(warning)}</Alert>)}{view.recoveryFailures?.map(failure => <Alert key={failure.documentKey} severity="error">{errorDisplayMessage({ code: 'DOCUMENT_RECOVERY_FAILED', params: { name: failure.name || failure.documentKey, reason: errorDisplayMessage(failure.error) } })}</Alert>)}{view.sessionNotice && <Alert severity="warning" closeText={t('ui:close')} onClose={() => setView(v => ({ ...v, sessionNotice: null }))}>{sessionNoticeMessage}</Alert>}{view.documentNotice && <Alert severity="info" onClose={() => setView(v => ({ ...v, documentNotice: null }))}>{view.documentNotice}</Alert>}{view.error && <Alert severity="error" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }} closeText={t('ui:close')} onClose={() => setView(v => ({ ...v, error: '' }))}>{errorPath ? <Tooltip title={errorPath} describeChild><span tabIndex={0}>{errorMessage}</span></Tooltip> : errorMessage}</Alert>}</>,
    [runtime, readyRecomputeId, dismissedRecomputeId, pendingDocument, state?.warnings, state?.project, replayResult, view.busy, view.recoveryFailures, view.sessionNotice, sessionNoticeMessage, view.documentNotice, view.error, setView, workspaceAction, documentAction, action, errorMessage, errorPath]);
  return <BrowserFileProvider directory={pickerDirectory} excludedDirectoryNames={excludedDirectoryNames} onDirectory={attachRoot}><WorkbenchViewContext.Provider value={workbenchView}><WorkbenchLayout
    busy={view.localBusy} filesPanel={filesPanel} sidebar={sidebarPanel}
    documentTabs={documentTabs}
    currentDocument={active && <div className="workbench-document-name"><CompactName name={directories.get(active.key)?.fullName ?? active.name} bold /></div>}
    draftNotice={activeKind === 'project' && draft && !continuingInput && <Stack direction="row" alignItems="center" spacing={1} sx={{ px: 1, flexWrap: 'wrap' }}>
        <Typography variant="body2" role="status">{t('ui:navigationScope.draftReadOnly')}</Typography>
        <Button size="small" disabled={view.busy} onClick={() => documentAction(r => r.openSequenceDocument(draft.targetId))}>{t('ui:navigationScope.resumeDraft')}</Button>
      </Stack>}

    projectReturn={ownerProject && <Tooltip title={t('ui:navigationScope.back') + ' ' + ownerProject.name} describeChild>
        <Box component="span" sx={{ display: 'flex', minWidth: 0, width: '100%', maxWidth: 240 }}>
          <Button size="small" aria-label={t('ui:navigationScope.back') + ' ' + ownerProject.name} startIcon={<ArrowBack />} disabled={view.busy} sx={{ minWidth: 0, px: 1.5, whiteSpace: 'nowrap', justifyContent: 'flex-start' }}
            onClick={() => documentAction(r => r.showDocument(ownerProject.key))}>
            <CompactName name={ownerProject.name} />
          </Button>
        </Box>
      </Tooltip>}
    toolbar={toolbar}
    notice={notice}
    history={historyPanel}
    diagnostics={diagnostics}
  >
    <Box data-document-key={activeDocument || undefined} sx={{ position: 'relative', height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}><WorkbenchContentLoadingBoundary><PrimerDisplayContext.Provider value={primerDisplay}><MaterialNodeContext.Provider value={materialNodeActions}>{state ? <WorkbenchWorkspace graphSourceId={deepLink.graphLocation?.key === activeRuntime?.key ? deepLink.graphLocation?.sourceId : undefined} onGraphLocated={deepLink.clearGraphLocation} {...{ runtime, projectSection, setProjectSection, activeDocument, draftControls, sequenceTools, referenceContext, toolsContext, contextRequest, busy: view.localBusy, materialChoices, onSelectMaterial: view.busy ? undefined : id => requireDocument().selectSequence(id).catch(requireDocument().error), materialSwitchReason: !view.connected ? t('collab:sessionViewport.offlineMaterialSwitch') : undefined, contextNavigation: (activeKind !== 'molecule' || taskDraft || hasOtherResults) && (hasOperationContent || tool || reference) ? contextNavigation : null, designContext: taskDraft && !addingStartingMaterial ? designContext : null, resultsContext: hasOtherResults ? resultsContext : null, contextView: taskContextView, documentKind: activeKind === 'project' ? 'project' : 'dna', documentName: active?.name, readOnly: editorReadOnly }} /> : <WorkbenchWorkspaceLayout toolsContext={toolsContext} contextView="tools" documentKind="workspace" materials={<Box component="section" className="workbench-empty" data-testid="workbench-empty" sx={{ p: 4, minHeight: '55vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1.5 }}>
      <Typography variant="h6">{t('collab:workbenchShell.emptyTitle')}</Typography>
      <Typography color="text.secondary" textAlign="center">{t('collab:workbenchShell.emptyHint')}</Typography>
      <Stack direction="row" spacing={1}>
        <Button variant="contained" data-testid="empty-new-project" onClick={newProject}>{t('collab:projectFiles.newProject')}</Button>
        <LocalFilePicker label={t('collab:projectFiles.openFile')} accept={DOCUMENT_FILE_ACCEPT} multiple
          onFiles={openFiles} onOpenHandles={openBatch} beforePick={beforePickOpen} pickerOptions={openPickerOptions}
          buttonProps={{ 'data-testid': 'empty-open-file', 'aria-keyshortcuts': 'Control+O Meta+O' }} inputProps={{ 'data-testid': 'empty-open-input' }} />
      </Stack>
    </Box>} />}</MaterialNodeContext.Provider></PrimerDisplayContext.Provider></WorkbenchContentLoadingBoundary>
    {!addingStartingMaterial && <WorkbenchBusyOverlay showIndicator={verificationId === null} />}</Box>
    {documentMenu.element}
    {deepLink.notice}
    {exportTarget && <DownloadSequenceFileDialog target={exportTarget} dialogOpen setDialogOpen={open => { if (!open) setExportTarget(null); }} />}
    <Menu open={!!nodeMenu} onClose={() => setNodeMenu(null)} anchorReference="anchorPosition" anchorPosition={nodeMenu ? { top: nodeMenu.top, left: nodeMenu.left } : undefined}>
      {nodeMenu && <ListSubheader disableSticky sx={{ lineHeight: 1.5, py: 0.75, maxWidth: 320, overflowWrap: 'anywhere', color: 'text.primary', fontWeight: 600 }}>
        #{nodeMenu.id} {nodeMaterial?.name}
      </ListSubheader>}
      {nodeMenu?.canExtend && renderContextMenuItem('ui:add_cloning_step', nodeEditReason, () => {
        setNodeMenu(null);
        void workbenchView.openOperationTask({ method: '', inputIds: [nodeMenu.id] }, nodeMenu.trigger).catch(() => {});
      })}
      {renderContextMenuItem('collab:scheme.editStepSidebar', nodeEditReason || (!nodeState?.project.strategy.sources.find(source => source.id === nodeMenu?.id)?.input?.length ? t('collab:documentMenu.noEditableStep') : ''), () => nodeAction(async (owner, id) => {
        if (!await owner.openSource(id)) cancelledTrigger.current = nodeMenu?.trigger ?? null;
      }))}
      {renderContextMenuItem('collab:documentMenu.openMaterial', nodeBrowseReason, () => nodeAction((owner, id) => owner.openSequenceDocument(id)))}
      {renderContextMenuItem('ui:export_sequence', nodeEditReason, () => nodeAction((owner, id) => setExportTarget(owner.bindSequenceExport(id))))}
      {renderContextMenuItem('ui:directoryMenu.copyName', nodeBrowseReason || (!navigator.clipboard?.writeText ? t('collab:documentMenu.clipboardUnavailable') : ''), () => {
        setNodeMenu(null); workspaceAction(async () => navigator.clipboard.writeText(nodeMaterial?.name || ''));
      })}
      {renderContextMenuItem('collab:scheme.designate', nodeEditReason || (nodeScheme?.target?.sequenceId === nodeMenu?.id ? t('collab:documentMenu.alreadyTarget') : ''), () => nodeAction((owner, id) => owner.commitProjectChange({ operation: 'previewDesignateTarget', content: 'full', sequenceId: id })))}
      {renderContextMenuItem('collab:scheme.markDownstream', markDownstreamReason(nodeMenu?.id), () => { if (nodeMenu) markDownstream(nodeMenu.id); })}
      {renderContextMenuItem('collab:scheme.keepCurrentVersion', keepCurrentReason(nodeMenu?.id), () => { if (nodeMenu) keepCurrentVersion(nodeMenu.id); })}
      {renderContextMenuItem('collab:workbenchShell.replaceFile', nodeEditReason, () => { if (nodeMenu && nodeOwner) openReplacement(nodeMenu.id, false, nodeOwner.key); })}
      {renderContextMenuItem('collab:workbenchShell.reread', nodeEditReason || (!(nodeMenu && replacementSourceFor(nodeOwner ?? null, nodeMenu.id)) ? t('collab:documentMenu.noSourceFile') : ''), () => { if (nodeMenu && nodeOwner) openReplacement(nodeMenu.id, true, nodeOwner.key); })}
    </Menu>
    {primerDialogEdit && state?.draft && <ManualPrimerDialog key={primerDialogEdit.editKey} dialogProps={{ title: t('collab:workbenchShell.editDraftPrimer', { v1: primerDialogEdit.name }) }} initialValues={{ ...primerDialogEdit, originalPrimerId: primerDialogEdit.primerId }} sequenceData={draftPrimerData ?? unavailable()}
      readOnly={view.busy || editorReadOnly} hideModal={() => setPrimerDialogEdit(null)} />}
    {primerCandidateEdit && preview?.status === 'ready' && candidateTemplateData && <ManualPrimerDialog key={primerCandidateEdit.candidateId + ':' + primerCandidateEdit.primer.id} dialogProps={{ title: t('collab:workbenchShell.editUnconfirmedCandidate', { v1: primerCandidateEdit.primer.name }) }} initialValues={{ name: primerCandidateEdit.primer.name, sequence: primerCandidateEdit.primer.sequence, notes: primerCandidateEdit.primer.notes, oligoFeatures: primerCandidateEdit.primer.oligoFeatures }} sequenceData={candidateTemplateData}
      pcrContext={candidatePrimerEnzymeContext(preview.candidates.find(candidate => candidate.candidateId === primerCandidateEdit.candidateId), primerCandidateEdit.primer.id)}
      readOnly={view.busy} hideModal={() => setPrimerCandidateEdit(null)} onInspect={() => {}} onQueryInvalidate={() => {}}
      saveNotice={t('collab:workbenchShell.candidateEditHint')} saveLabel={t('collab:workbenchShell.updateCandidate')} saveOnlyLabel={t('collab:workbenchShell.updateCandidateNoBinding')}
      onSave={change => invoke(r => r.run({ operation: 'previewEditPrimerCandidate', content: 'full', candidateId: primerCandidateEdit.candidateId, primerId: primerCandidateEdit.primer.id, change }))} />}
    {addingStartingMaterial && <StartingMaterialDialog key={activeDocument} onClose={() => setAddingStartingMaterial(false)} />}
    {verificationId !== null && <VerificationFileDialog id={verificationId} dialogOpen setDialogOpen={open => { if (!open) setVerificationId(null); }} />}
    {!!openReport.length && <WorkbenchDialog title={t('collab:projectFiles.openReport', { total: openReport.length, failed: openReport.filter(item => item.error).length })} onClose={() => setOpenReport([])}>
      <Stack spacing={1} sx={{ overflowWrap: 'anywhere' }}>
        {openReport.map(({ name, error }, index) => <Box key={index}>
          <Typography fontWeight={600}>{name}</Typography>
          <Typography variant="body2" color={error ? 'error.main' : 'text.secondary'}>{error || t('collab:projectFiles.opened')}</Typography>
        </Box>)}
      </Stack>
    </WorkbenchDialog>}
  </WorkbenchLayout></WorkbenchViewContext.Provider></BrowserFileProvider>;
}, sameShellProps);
