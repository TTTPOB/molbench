import CompactName from '@molbench/ui/components/CompactName';
import ArrowBack from '@mui/icons-material/ArrowBack';
import WorkbenchDialog from '@molbench/ui/components/dialogs/WorkbenchDialog';
import useLatestCallback from '@molbench/ui/hooks/useLatestCallback';
import { localizedError, t, useTranslation } from '@molbench/i18n';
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
import MaterialComparisonPanel, { useMaterialComparison } from '../materials/MaterialComparisonPanel.tsx';
import { useMaterialSearchSession } from '../materials/search/useMaterialSearchSession.ts';
import MaterialSearchPanel from '../materials/MaterialSearchPanel.tsx';
import { resolveLibraryFile } from '../library/browserRoots.ts';
import AnnotationListPanel from '../annotations/AnnotationListPanel.tsx';
import ExistingPrimerBindingPanel from '../primers/ExistingPrimerBindingPanel.tsx';
import LocalSequenceExportPanel from '../files/LocalSequenceExportPanel.tsx';
import WorkbenchRegionErrorBoundary from './WorkbenchRegionErrorBoundary.tsx';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { hasSequenceEdit } from '@molbench/core/document/primerEdits';
import { downstreamIds } from '@molbench/core/document/projectTarget';
import { candidatePrimerEnzymeContext } from '../primers/primerEnzymeProduct';
import ManualPrimerDialog from '@molbench/ui/components/primers/ManualPrimerDialog';
import HistoryPanel, { DraftControls, HistoryNavigation, historyDisplayRows } from '../history/HistoryPanel';
import TaskOperationPanel from '../operations/TaskOperationPanel.tsx';
import WorkbenchLayout from './WorkbenchLayout';
import BrowserPreferencesControl from '../preferences/BrowserPreferencesControl.tsx';
import WorkspaceSwitcher from './WorkspaceSwitcher.tsx';
import { useOperationPresentation } from '../operations/useOperationPresentation.ts';
import { errorDisplayMessage } from '@molbench/i18n';
import { businessErrorData } from '@molbench/protocol/errors';
import { fileStatusForDisplay } from '../files/fileStatusLabels.ts';
import { overlapPairLabel } from '../annotations/analysisLabels';
import DraftBiologicalChecks from '../history/DraftBiologicalChecks.tsx';
import ShortcutOverlay from './ShortcutOverlay.tsx';
import WorkbenchHelp from './WorkbenchHelp.tsx';
import DataModelDisplayer from '@molbench/ui/components/DataModelDisplayer';
import StartingMaterialDialog from '../materials/StartingMaterialDialog.tsx';
import ProjectReferenceActions from '../materials/ProjectReferenceActions.tsx';

import OperationResults from '../operations/OperationResults.tsx';

import ProjectFilesPanel, { FileStatusNotices } from '../files/ProjectFilesPanel';
import FolderSidebar from '../files/FolderSidebar';
import { assertEntryNotOpen, openedFileHandles } from '../files/fileBindings.ts';
import ReplaceMaterialsPanel from '../materials/ReplaceMaterialsPanel.tsx';
import RecomputeFailureNotice from '../operations/RecomputeFailureNotice.tsx';
import { MaterialNodeContext } from '@molbench/ui/components/MaterialNodeContext';
import DocumentTabs from './DocumentTabs';
import { openDocumentList, projectChoices } from './tabPaths.ts';
import { materialViewKey, publishedView } from '../session/viewIdentity.ts';
import useDocumentContextMenu, { renderContextMenuItem } from './useDocumentContextMenu.tsx';
import { projectMaterialActions, replacementActions, replacementSourceFor } from '../materials/projectMaterialActions.ts';
import { useDocumentOpen } from '../files/useDocumentOpen.ts';
import { RenameMaterialDialog, stepUnavailableReason } from '@molbench/ui/components/MaterialActions';
import DownloadSequenceFileDialog from '@molbench/ui/components/DownloadSequenceFileDialog';
import type { SequenceFileExport } from '@molbench/ui/components/WorkbenchViewContext';
import { useBrowserPreference } from '../preferences/browserPreferences.ts';
import { useConfig } from '@molbench/ui/hooks/useConfig';
import SequenceTools from '../editor/SequenceTools.tsx';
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

import { WorkbenchViewProvider } from '@molbench/ui/components/WorkbenchViewContext';
import { createWorkbenchView, editorAccess } from './createWorkbenchView';
import { requestWorkspacePermission } from '../session/sessionPermissions.ts';
import { interactionView } from './workbenchPresentation.ts';
import LoadingState, { LoadingStateVisibleContext, useDelayedProgress } from '@molbench/ui/components/LoadingState';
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
  const { commandPending } = useWorkbenchStatus();
  return <ProjectFilesPanel {...props} commandPending={commandPending} documentKind={documentKind} status={fileStatusForDisplay(status, documentKind)} />;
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

function RequestStatus({ dialogOwnsProgress }: { dialogOwnsProgress: boolean }) {
  const { agentRequests = [], busy, commandPending, connecting } = useWorkbenchStatus();
  const local = busy || !!commandPending;
  const showLocal = useDelayedProgress(local && !connecting && !dialogOwnsProgress);
  useTranslation('common');
  if (connecting || (local ? !showLocal : !agentRequests.length)) return null;
  const label = local ? t('common:loadingState.working')
    : t('collab:sessionViewport.agentOperations.' + agentRequests[0].operation, { defaultValue: t('collab:sessionViewport.agentWorking') })
      + (agentRequests.length > 1 ? t('collab:sessionViewport.agentCount', { count: agentRequests.length }) : '');
  return <Box data-testid={local ? undefined : 'agent-request-status'} title={label} sx={{ minWidth: 0, flex: 1, maxWidth: 260, height: 32,
    'body:has(> [data-folder-file-delivering]) &': { display: 'none' },
  }}>
    <LoadingState variant="inline" key={local ? 'local' : agentRequests[0].startedAt} label={label} />
  </Box>;
}

function WorkbenchContentLoadingBoundary({ children }: { children: React.ReactNode }) {
  const { busy, commandPending, agentRequests } = useWorkbenchStatus();
  return <LoadingStateVisibleContext.Provider value={!busy && !commandPending && !agentRequests?.length}>{children}</LoadingStateVisibleContext.Provider>;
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
  const [startingOwner, setStartingOwner] = React.useState<WorkbenchDocumentRuntime | null>(null);
  const {
    editorSequenceDataId, runtime, externalRequestsEnabled, requestDecision, invoke, invokeWorkspace, projectSection, setProjectSection,
    view, setView, state, candidateId, setCandidateId, analysis, contextPanel, navigateContext,
    libraryRoots, rootState, pickerDirectory, attachRoot, replacements, setReplacements, nodeMenu,
    setNodeMenu, documents,
    activeDocument, descriptionDraft, setDescriptionDraft, verificationId, setVerificationId, primerDialogEdit, setPrimerDialogEdit, primerCandidateEdit, setPrimerCandidateEdit, activeSourceId,
    taskPrimerPair, minBasesPerRow, setMinBasesPerRow, maxBasesPerRow, setMaxBasesPerRow, fileStatus,
  } = workbench;
  const activeRuntime = runtime.current;
  const addingStartingMaterial = !!startingOwner && startingOwner === activeRuntime;
  React.useLayoutEffect(() => {
    if (startingOwner && startingOwner !== activeRuntime) setStartingOwner(null);
  }, [startingOwner, activeRuntime]);
  const deepLink = useDeepLink(runtime.workspace, view.connected);
  const draft = state?.draft;
  const hasDraft = !!draft;
  const target = React.useMemo(() => publishedView(documents, activeDocument, activeRuntime, editorSequenceDataId, projectSection),
    [documents, activeDocument, activeRuntime, editorSequenceDataId, projectSection]);
  const activeKind = target?.view.kind;
  const independentDNA = !!target?.independentDNA;
  const project = state?.project;
  const access = React.useMemo(() => editorAccess(project ? { project, draft: draft ?? null } : null, target), [project, draft, target]);
  const draftDocumentActive = access.controlsDraft;
  const editorReadOnly = !!access.annotationBlock;
  const draftSequenceData = draft?.sequenceData, draftTargetId = draft?.targetId;
  const draftPrimerData = React.useMemo(() => draftSequenceData && draftTargetId !== undefined ? { ...draftSequenceData, id: draftTargetId } : null, [draftSequenceData, draftTargetId]);
  const reportError = React.useCallback((error: unknown) => {
    const report = runtime.current?.error || runtime.workspace?.error;
    if (report) report(error);
    else setView(value => ({ ...value, error: businessErrorData(error) }));
  }, [runtime, setView]);
  const unavailable = useLatestCallback((): never => {
    const error = localizedError('WORKBENCH_UNINITIALIZED');
    reportError(error); throw error;
  });
  const requireDocument = useLatestCallback(() => runtime.current ?? unavailable());
  const requireWorkspace = useLatestCallback(() => runtime.workspace ?? unavailable());
  const action = React.useCallback((command: Parameters<WorkbenchDocumentRuntime['run']>[0]) => invoke(r => r.run(command)), [invoke]);
  const documentAction = React.useCallback(<Value,>(fn: (runtime: WorkbenchDocumentRuntime) => Value | Promise<Value>) => invoke(fn).catch(() => undefined), [invoke]);
  // Busy belongs to command controls, not to the editor content port identity.
  const readBusy = useLatestCallback(() => view.busy);
  const { view: contextView, tool } = contextPanel;
  const projectControl = React.useRef<HTMLButtonElement>(null);
  const documentControl = React.useRef<HTMLElement | null>(null);
  const bindDocumentControl = React.useCallback((element: HTMLElement | null) => { documentControl.current = element; }, []);
  const stepTrigger = React.useRef<{ owner: WorkbenchDocumentRuntime; id: number; element: HTMLElement } | null>(null);
  const resumeTask = React.useRef<HTMLButtonElement>(null);
  const cancelledTrigger = React.useRef<HTMLElement | null>(null);
  React.useEffect(() => {
    // Restore focus after the command returns from its decision dialog.
    if (view.busy) return;
    cancelledTrigger.current?.focus({ preventScroll: true });
    cancelledTrigger.current = null;
  }, [view.busy, nodeMenu]);
  const records = state && runtime.current?.toolRecords();
  const currentRecord = records?.currentRecord;
  const primerPaint = usePrimerDisplayProjection({ record: currentRecord, settings: state?.project.strategy.globalPrimerSettings,
    templateVersion: state?.draft?.templateVersion, editing: hasDraft, oligos: state?.project.strategy.primers, onSearchBatch: runtime.current?.searchDisplayPrimerBindings });
  const primerDisplayPending = React.useMemo(() => Object.values(primerPaint.projections).some(site => site.status === 'pending'), [primerPaint.projections]);
  const workbenchView = React.useMemo(() => createWorkbenchView({
    primerQuery: { showQuery: primerPaint.showQuery, clearQuery: primerPaint.clearQuery },
    scope: () => ({ runtime: activeRuntime, documentKey: activeDocument, access }), current: () => runtime.current,
    presentation: () => ({ busy: readBusy(), descriptionDraft, activeSourceId, taskPrimerPair }),
    requestDecision, invoke, documentAction, reportError,
    setSelectionPending: pending => requireWorkspace().setSelectionPending(pending),
    setDescriptionDraft, navigateContext, setProjectSection,
    onTaskCancelled: trigger => { cancelledTrigger.current = trigger; },
    openStartingMaterial: () => setStartingOwner(activeRuntime), closeNodeMenu: () => setNodeMenu(null),
    setDocumentNotice: notice => setView(value => ({ ...value, documentNotice: notice })),
    prepareSelectionLink: activeRuntime ? selection => prepareSelectionLink(activeRuntime, selection) : undefined,
  }), [primerPaint.showQuery, primerPaint.clearQuery, runtime, activeRuntime, activeDocument, access, readBusy, descriptionDraft, activeSourceId, taskPrimerPair,
    requestDecision, invoke, documentAction, reportError, setDescriptionDraft, navigateContext, setProjectSection, setNodeMenu, setView, requireWorkspace]);
  const openLibrarySearch = useLatestCallback((rootId?: string, folder?: string) => {
    navigateContext({ type: 'openTool', tool: { type: 'searchMaterials', scope: 'library', ...(rootId ? { roots: [rootId] } : {}), ...(folder ? { folder } : {}) } });
  });
  useCommandShortcuts(libraryShortcuts, () => openLibrarySearch(), event => !event.isComposing && event.keyCode !== 229
    && !event.getModifierState?.('AltGraph') && !document.querySelector('[role="dialog"], [role="alertdialog"]'));
  const entries = React.useMemo(() => historyDisplayRows(state?.history.entries || [], state?.project, historyT), [state?.history.entries, state?.project, historyT]);
  const previewState = state?.preview;
  const [dismissedRecomputeId, setDismissedRecomputeId] = React.useState<string>();
  const readyRecomputeId = previewState?.method === 'recompute' && previewState.status === 'ready' ? previewState.previewId : undefined;
  const biologyState = React.useMemo(() => state?.project ? { draft: state.draft, project: state.project } : null, [state?.draft, state?.project]);
  const createsSequence = React.useMemo(() => !!state?.draft && hasSequenceEdit(state.draft), [state?.draft]);
  const presentation = useOperationPresentation(runtime.current);
  const { preview, replayResult, committed: committedResult } = presentation;
  const candidateTemplateId = primerCandidateEdit?.templateId;
  const candidateTemplateSequences = state?.project.strategy.sequences;
  const candidateTemplateData = React.useMemo(() => {
    if (!primerCandidateEdit || preview?.status !== 'ready') return null;
    const template = candidateTemplateSequences?.find(sequence => sequence.id === candidateTemplateId);
    if (!template) throw new Error('A candidate primer editor requires its recorded template');
    return recordMolecule(template);
  }, [candidateTemplateId, primerCandidateEdit, preview?.status, candidateTemplateSequences]);
  const workspaceAction = React.useCallback(<Value,>(fn: (workspace: WorkbenchWorkspaceRuntime) => Value | Promise<Value>) => invokeWorkspace(fn).catch(reportError), [invokeWorkspace, reportError]);
  const newProject = React.useCallback(() => workspaceAction(workspace => workspace.newProject()), [workspaceAction]);
  const duplicateProject = React.useCallback(() => workspaceAction(workspace => workspace.duplicateProject()), [workspaceAction]);
  const { openFiles, openBatch, openSidebarFile, beforePickOpen, openPickerOptions, openReport, dismissOpenReport } =
    useDocumentOpen(invokeWorkspace, requireWorkspace, pickerDirectory);
  React.useLayoutEffect(() => {
    // Only graph menus carry the extension capability. Sidebar rows may belong to another project.
    if (nodeMenu?.canExtend !== undefined && nodeMenu.documentKey !== activeRuntime?.key) setNodeMenu(null);
  }, [nodeMenu, activeRuntime?.key, setNodeMenu]);
  const node = nodeMenu && projectMaterialActions(runtime.workspace, nodeMenu, view.busy, documentAction, () => setNodeMenu(null));
  const openReplacement = workbenchView.projectNavigation.openReplacement;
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
  const { materials: sequences, sources: currentSources } = projectChoices(project);
  const exportDisplayName = target?.independentDNA
    ? target.owner.fileStatus.fileName || target.view.name || t('collab:workbenchShell.unnamedMoleculeDocument')
    : sequences.find(sequence => sequence.id === currentRecord?.sequenceId)?.name || currentRecord?.recordName;
  const toolTargetChanged = !!tool?.targetRecordKey && tool.targetRecordKey !== currentRecord?.key;
  React.useLayoutEffect(() => {
    if (toolTargetChanged) navigateContext({ type: 'closeTool' });
  }, [toolTargetChanged, navigateContext]);
  const openedSearchHandles = React.useMemo(() => documents.flatMap(tab => {
    const session = runtime.workspace?.sessions.get(tab.sessionKey);
    return session ? openedFileHandles(session) : [];
  }), [documents, runtime]);
  const currentData = currentRecord?.data;
  const requireCurrentSequenceId = () => {
    const id = currentRecord?.sequenceId;
    if (typeof id !== 'number') throw localizedError('WORKBENCH_PROJECTION_OPEN_DNA_FIRST');
    return id;
  };
  const setAnnotationsHidden = workbenchView.editorChanges.setAnnotationsHidden;
  const primerSource = React.useMemo(() => currentData && currentRecord?.sequenceId != null
    ? { sequenceId: currentRecord.sequenceId, molecule: currentData } : null, [currentData, currentRecord?.sequenceId]);
  const setPrimerHidden = React.useMemo(() => primerSource && setAnnotationsHidden
    ? (ids: readonly (string | number)[], hidden: boolean) => setAnnotationsHidden(primerSource, ids.map(id => ({ collection: 'primers', id })), hidden)
    : undefined, [primerSource, setAnnotationsHidden]);
  const physicalPrimerVisibility = usePhysicalPrimerVisibility({ sequenceData: currentData, primers: state?.project.strategy.primers, setAnnotationsHidden: setPrimerHidden });
  const titleProvidedBy = state && !independentDNA ? 'workbench-context-tab-tools' : undefined;
  const [replacementCloseDisabled, setReplacementCloseDisabled] = React.useState(false);
  const outerToolHeader = !!tool && ['searchMaterials', 'compareMaterials', 'replaceMaterials'].includes(tool.type);
  const search = useMaterialSearchSession(runtime.workspace, runtime.workspace?.activeProjectSession()?.key, documents.map(tab => tab.sessionKey), libraryRoots);
  const comparison = useMaterialComparison(records?.comparisonSources ?? (() => []), currentRecord?.key, tool?.type === 'compareMaterials');
  const comparisonProps = {
    comparison, sourcePrefixes: records?.comparisonPrefixes(comparison.sources),
    onLocate: location => invoke(r => r.locateToolRange(location)),
  } satisfies React.ComponentProps<typeof MaterialComparisonPanel>;
  const closeTool = () => {
    if (tool?.type === 'searchMaterials') search.close();
    navigateContext({ type: 'closeTool' });
  };
  const toolLabels: Record<string, string> = { compareMaterials: t('collab:shared.materialComparison'), searchMaterials: t('collab:shared.materialSearch'), annotationList: t('collab:workbenchShell.annotationList'), editSequenceEnds: t('collab:workbenchShell.sequenceEnds'), existingPrimer: t('collab:workbenchShell.existingPrimerBinding'), exportLocalSequence: t('collab:workbenchShell.localImage'), replaceMaterials: t('collab:workbenchShell.replacementReplay') };
  const locateCurrent: NonNullable<React.ComponentProps<typeof AnnotationListPanel>['onLocate']> = coordinate => {
    if (!currentRecord) throw new Error('Locating an annotation requires its current record');
    return invoke(r => r.locateToolRange({ source: { key: currentRecord.key, sequenceId: currentRecord.sequenceId }, ...coordinate }));
  };
  const draftActions = {
    draftActive: access.controlsDraft, draftVersion: state?.baseState.draftVersion,
    onConfirmDraft: () => action({ operation: 'confirmDraft' }), onCancelDraft: () => action({ operation: 'cancelDraft' }),
  };
  const toolsContext = tool && !toolTargetChanged && <WorkbenchRegionErrorBoundary key={tool.type + ":" + (tool.targetRecordKey ?? runtime.current?.key)} name={toolLabels[tool.type]} onClose={closeTool}>
    {tool.type === 'replaceMaterials' && activeRuntime && <ReplaceMaterialsPanel titleProvidedBy={titleProvidedBy} onCloseDisabledChange={setReplacementCloseDisabled} key={tool.targetId} sequences={sequences} targetId={tool.targetId} onTargetChange={id => navigateContext({ type: 'replaceTarget', id })}
      replacements={replacements} directory={pickerDirectory} reloadSource={tool.targetId === undefined ? null : replacementSourceFor(activeRuntime, tool.targetId)} reloadRequest={tool.reloadRequest} busy={view.busy || hasDraft}
      {...replacementActions(activeRuntime, () => runtime.current, replacements, setReplacements, action)} onClose={closeTool} />}
    {tool.type === 'compareMaterials' && <MaterialComparisonPanel titleProvidedBy={titleProvidedBy} {...comparisonProps}
      onBackToSearch={search.canReturn ? () => {
        search.focusQuery();
        navigateContext({ type: 'openTool', tool: { type: 'searchMaterials' } });
      } : undefined} onClose={closeTool} />}
    {tool.type === 'searchMaterials' && <SelectionMaterialSearch session={search} comparisonProps={records ? comparisonProps : undefined}
      libraryComparisonKey={(handle, index) => {
        const owner = [...requireWorkspace().sessions.values()].find(session => session.binding?.owner === 'browser' && session.handle === handle);
        const source = owner?.snapshot.project.strategy.sequences[index];
        if (!owner || !source) return;
        if (owner.kind === 'project') return materialViewKey(owner.key, source.id);
        return owner.nativeDocument.rootMoleculeId === source.id ? owner.key : undefined;
      }} titleProvidedBy={titleProvidedBy} hasDocuments={documents.length > 0} currentRecord={currentRecord} openedRecords={records?.openedRecords} projectRecords={records?.projectRecords} roots={libraryRoots} libraryProgressSource={runtime.workspace?.library} openedHandles={openedSearchHandles} onResolveLibraryFile={resolveLibraryFile} onSearchLibrary={options => requireWorkspace().run({ operation: 'searchLibrary', ...options })} initialScope={tool.scope} scopeRequest={tool} onClose={closeTool}
      externalRequestsEnabled={externalRequestsEnabled}
      onLocateHit={hit => invokeWorkspace(workspace => workspace.locateSearchHit(hit))} onFindCurrent={() => {
        const owner = workbenchView.documentViewport.getDocumentViewState();
        if (owner) owner.write('findTool', { ...(owner.read('findTool') ?? defaultFindState), isOpen: true, focusInput: true }, 'user');
      }} />}
    {tool.type === 'annotationList' && currentRecord && currentData && <AnnotationListPanel {...draftActions} sequenceId={requireCurrentSequenceId()} sequenceData={currentData} busy={view.busy} onAddAnnotations={editorReadOnly ? undefined : args => invoke(r => r.addAnnotations(args))} onLocate={locateCurrent} onClose={closeTool} />}
    {tool.type === 'editSequenceEnds' && currentRecord && currentData && <SequenceEndEditorPanel {...draftActions} sequenceId={currentRecord.sequenceId ?? currentData.id} name={currentRecord.recordName} sourceBasis={terminalSourceBasis(currentData)} busy={view.busy} readOnly={!!access.contentBlock || currentRecord.sequenceId == null}
      onInspect={runtime.current?.inspectTerminalState} onPreview={operation => invoke(r => r.previewTerminalEdit(operation))} onApply={access.contentBlock ? undefined : result => invoke(r => r.applyTerminalEdit(result))} onClose={closeTool} />}
    {tool.type === 'existingPrimer' && currentRecord && currentData && currentRecord.sequenceId != null && <ExistingPrimerBindingPanel {...draftActions} primer={state?.project.strategy.primers.find(primer => primer.id === tool.primerId)} sequenceId={currentRecord.sequenceId} sequenceData={currentData} busy={view.busy}
      onSearch={runtime.current?.searchPrimerBindings} onAttachExistingPrimer={editorReadOnly ? undefined : args => invoke(r => r.attachExistingPrimer(args))} onInspect={workbenchView.primerTools.getInspectPrimerBinding()} onClearQuery={workbenchView.primerTools.clearPrimerQuery} onClose={closeTool} />}
    {tool.type === 'exportLocalSequence' && currentRecord && currentData && <SelectionLocalSequenceExport displayName={exportDisplayName} sequenceData={currentData} primerDisplayProjection={primerPaint.projections} onClose={closeTool} />}
  </WorkbenchRegionErrorBoundary>;
  const taskDraft = state?.taskDraft;
  const isTaskPreview = !!(taskDraft?.previewId && taskDraft.previewId === preview?.previewId);
  const hasOtherResults = !!(!isTaskPreview && (preview || replayResult || analysis));
  const hasOperationContent = !!taskDraft || hasOtherResults;
  const taskContextView = contextView === 'results' ? isTaskPreview ? 'design' : hasOtherResults ? 'results' : taskDraft ? 'design' : null
    : contextView === 'design' && !taskDraft ? hasOtherResults ? 'results' : null
    : contextView === 'tools' && !tool ? null : contextView;
  const taskDocumentName = target?.independentDNA ? target.view.name || t('collab:workbenchShell.unnamedMoleculeDocument') : null;
  const collapseContext = React.useCallback(() => {
    navigateContext({ type: 'collapse' });
    resumeTask.current?.focus({ preventScroll: true });
  }, [navigateContext]);
  const contextNavigation = () => {
    const pages = [
      ...(taskDraft && !addingStartingMaterial ? [{ value: 'design', label: t('collab:taskOperation.task') }] : []),
      ...(hasOtherResults ? [{ value: 'results', label: t('collab:workbenchShell.candidates') }] : []),
      ...(tool ? [{ value: 'tools', label: toolLabels[tool.type] }] : []),
    ];
    const tabbed = pages.length > 1;
    const single = pages[0];
    // Other single panels already provide their own title and close action.
    if (!tabbed && single?.value !== 'design' && !(single?.value === 'tools' && outerToolHeader)) return null;
    const header = <Box sx={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
      {tabbed ? <Tabs sx={{ minWidth: 0, flex: 1 }} variant="scrollable" scrollButtons={false} visibleScrollbar value={taskContextView ?? false} onChange={(_, value) => navigateContext({ type: 'select', view: value })} aria-label={t('collab:workbenchShell.designResults')}>
        {pages.map(({ value, label }) => <Tab key={value} label={label} value={value} id={`workbench-context-tab-${value}`} aria-controls={`workbench-context-${value}`} />)}
      </Tabs> : <Typography component="h2" variant="subtitle1" id={`workbench-context-tab-${single.value}`} sx={{ flex: 1, minWidth: 0, px: 2, py: 1, fontWeight: 600, overflowWrap: 'anywhere' }}>{single.label}</Typography>}
      {taskContextView === 'design' && tabbed ? <Tooltip title={t('collab:resultPanelUx.collapseTask')}><IconButton aria-label={t('collab:resultPanelUx.collapseTask')} onClick={collapseContext}><ChevronRight /></IconButton></Tooltip>
        : taskContextView === 'design' ? <Button size="small" sx={{ flexShrink: 0, mx: 0.5 }} onClick={collapseContext}>{t('collab:resultPanelUx.collapseTask')}</Button>
        : contextView === 'tools' && outerToolHeader && <Tooltip title={t('ui:close')}><span><IconButton aria-label={t('ui:close')} color="inherit" disabled={tool?.type === 'replaceMaterials' && replacementCloseDisabled} onClick={closeTool}><Close /></IconButton></span></Tooltip>}
    </Box>;
    return { tabbed, header };
  };
  const overlapAnalysis = analysis?.operation === 'analyzeJunctions' ? analysis.result : null;
  const resultsContext = React.useCallback((intro?: React.ReactNode, titleProvidedBy?: string) => <>
      {replayResult?.status === 'failed' && (!('kind' in replayResult) || replayResult.kind !== 'recompute') && <Alert severity="error" closeText={t('ui:close')} onClose={() => action({ operation: 'discardPreview' }).catch(() => {})}>
        {t('collab:workbenchShell.replacementFailed', { id: replayResult.failedSourceId, message: errorDisplayMessage(replayResult.error) })}
        {state?.project.strategy.sources.some(source => source.id === replayResult.failedSourceId) && <Button size="small" disabled={view.busy || hasDraft} onClick={() => documentAction(r => r.openSource(replayResult.failedSourceId))}>{t('collab:workbenchShell.locateFailedStep')}</Button>}
        {replayResult.error.details && <details><summary>{t('collab:workbenchShell.failureDetails')}</summary><Box component="pre" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(replayResult.error.details, null, 2)}</Box></details>}
      </Alert>}
      {(committedResult?.entry.operation?.method === 'primer_design' ? state?.project.primerDesigns : [])?.at(-1)?.pairs?.filter((pair): pair is typeof pair & { sourceId: SourceId } => pair.sourceId !== undefined).map(pair => <Button key={pair.sourceId} disabled={view.busy || hasDraft} onClick={() => documentAction(r => r.openSource(pair.sourceId, pair))}>{t('collab:workbenchShell.usePrimerPair', { v1: pair.sourceId })}</Button>)}

      {state?.project && <OperationResults intro={intro} titleProvidedBy={titleProvidedBy} isTaskPreview={isTaskPreview} onClose={collapseContext}
        presentation={presentation} project={state.project} sources={currentSources} sequences={sequences} rootLabels={referenceRootLabels}
        selectedCandidateId={candidateId} onSelect={setCandidateId} disabled={view.busy || hasDraft}
        onOpenProduct={id => invoke(r => r.openSequenceDocument(id))} onExportFile={(id, kind) => invoke(r => r.saveReplayFile(id, kind))}
        onCommit={id => invoke(r => r.commitCandidate(id))} onError={reportError}
        actions={{ run: action, replaceMaterials: () => navigateContext({ type: 'openTool', tool: { type: 'replaceMaterials' } }),
          openStep: id => documentAction(r => r.openSource(id)), openDesign: () => navigateContext({ type: 'open', view: 'design' }) }} />}
      {preview?.status === 'ready' && preview.candidates.filter(candidate => candidate.kind === 'primers').map(candidate => <Stack key={candidate.candidateId} sx={{ p: 1 }} spacing={.5}>
        <Typography variant="body2">{t('collab:workbenchShell.candidatePcrs', { v1: candidate.pairs?.map(pair => pair.sourceId !== undefined ? '#' + pair.sourceId : t('collab:workbenchShell.templatePrefix') + pair.templateId).join(t('collab:shared.listSeparator')) })}</Typography>
        {candidate.primers.map((primer, index) => { const template = candidate.templateRefs?.[index]; return template && <Button key={primer.id} disabled={view.busy || hasDraft} onClick={() => setPrimerCandidateEdit({ candidateId: candidate.candidateId, primer, templateId: template.sequenceId })}>{t('collab:workbenchShell.editCandidate', { v1: primer.name })}</Button>; })}
      </Stack>)}
      {preview?.candidates.filter(candidate => candidate.kind === 'primers').map(candidate => <details key={candidate.id} className="workbench-detail"><summary>{t('collab:workbenchShell.primerStructures')}</summary>{candidate.primerChecks.map(primer => <span key={primer.primerId}>{primer.name}<PrimerInfoIcon primerDetails={{ id: primer.primerId, name: primer.name, sequence: primer.sequence, length: primer.sequence.length, ...primer.fullPrimer }} pcrDetails={[]} /></span>)}{candidate.pairChecks.map(pair => <details key={pair.primerIds.join('-')}><summary>{t('collab:workbenchShell.heterodimer', { v1: pair.names.join(' × ') })}</summary>{pair.heterodimer?.figure ? <Table size="small"><TableBody><Primer3Figure figure={pair.heterodimer.figure} /></TableBody></Table> : <Typography>{pair.heterodimer?.status === 'no-structure' ? t('collab:shared.noStructure') : pair.heterodimer?.reason || t('collab:workbenchShell.missingStructure')}</Typography>}</details>)}</details>)}
      {analysis && <details className="workbench-detail"><summary>{t('collab:workbenchShell.readOnlyChecks')}</summary><Paper variant="outlined" sx={{ p: 1 }}><Typography variant="subtitle2">{t('collab:workbenchShell.readOnlyChecksTitle', { v1: JSON.stringify(analysis.result.baseState) !== JSON.stringify(state?.baseState) ? t('collab:workbenchShell.staleChecks') : '' })}</Typography>{overlapAnalysis && <>{overlapAnalysis.pairs.length ? overlapAnalysis.pairs.map((pair, i) => <Typography key={i} variant="body2">{overlapPairLabel(pair)}</Typography>) : <Typography variant="body2">{t('collab:workbenchShell.noOverlap')}</Typography>}<Typography variant="caption">{t('collab:editChecks.overlapLimits')}</Typography></>}</Paper></details>}</>, [replayResult, state?.project, state?.baseState, presentation, candidateId,
    sequences, preview, analysis, view.busy, hasDraft, action, documentAction, invoke, reportError, setCandidateId, setPrimerCandidateEdit, currentSources, navigateContext, collapseContext, overlapAnalysis, committedResult, isTaskPreview, referenceRootLabels]);
  const [discarded, setDiscarded] = React.useState<{ owner: WorkbenchDocumentRuntime; sourceId: number | null } | null>(null);
  React.useLayoutEffect(() => {
    // The graph remains inert until the discard command finishes.
    if (!discarded || view.busy) return;
    setDiscarded(null);
    if (discarded.owner !== activeRuntime) return;
    const trigger = stepTrigger.current;
    stepTrigger.current = null;
    const menu = trigger?.owner === discarded.owner && trigger.id === discarded.sourceId && trigger.element.isConnected ? trigger.element : null;
    (menu ?? projectControl.current ?? documentControl.current)?.focus({ preventScroll: true });
  }, [activeRuntime, discarded, view.busy]);
  const designContext = React.useMemo(() => taskDraft && project && !addingStartingMaterial && <TaskOperationPanel
    onDiscarded={() => { if (activeRuntime) setDiscarded({ owner: activeRuntime, sourceId: taskDraft.targetSourceId }); }}
    titleProvidedBy="workbench-context-tab-design" task={taskDraft}
    project={project} documentName={taskDocumentName}
    disabled={view.busy || hasDraft} hasResult={isTaskPreview} results={isTaskPreview ? controls => resultsContext(controls, 'workbench-context-tab-design') : undefined} />,
  [activeRuntime, taskDraft, addingStartingMaterial, project, taskDocumentName, view.busy, hasDraft, isTaskPreview, resultsContext]);
  // Keep the project navigation in place until promotion. Only the material tab owns draft actions.
  const draftControls = React.useMemo(() => biologyState && draft && <div className="workbench-draft">
    <DraftControls draft={{ ...draft, inPlace: independentDNA, createsSequence, hasDownstream: downstreamIds(biologyState.project, [draft.targetId]).length > 0, hasChanges: createsSequence || !!draft.primerChanges?.length, targetName: sequences.find(sequence => sequence.id === draft.targetId)?.name }} disabled={view.busy || !draftDocumentActive} onConfirm={() => action({ operation: 'confirmDraft' })} onCancel={() => action({ operation: 'cancelDraft' })} onError={reportError} onEditPrimer={setPrimerDialogEdit} />
    <DraftBiologicalChecks biology={requireDocument().draftBiology} state={biologyState} />
  </div>, [draftDocumentActive, draft, biologyState, createsSequence, sequences, view.busy, action, reportError, independentDNA, setPrimerDialogEdit, requireDocument]);
  // Snapshots live in mutable sessions. Refresh on content, tab or language changes, not hover or selection.
  const { tabs: documentList, files } = React.useMemo(() => openDocumentList(documents, runtime.workspace?.sessions, referenceRootLabels),
    // oxlint-disable-next-line react/exhaustive-deps -- Refresh mutable sessions on document or language changes.
    [documents, runtime, referenceRootLabels, state?.project, state?.draft, fileStatus, historyT]);
  const active = documentList.find(tab => tab.key === activeDocument);
  const currentMaterialId = target?.currentMaterialId;
  const sidebarDocuments = React.useMemo(() => files.map(file => {
    const active = file.key === target?.documentKey;
    return { ...file, active, currentMaterialId: active ? currentMaterialId : undefined };
  }), [files, target?.documentKey, currentMaterialId]);
  const ownerProject = target?.materialView ? sidebarDocuments.find(entry => entry.active) : undefined;
  const sequenceTools = React.useMemo(() => <WorkbenchSequenceTools onOpenTool={type => { try { runtime.current?.openTool(type); } catch (error) { reportError(error); } }} key={activeDocument} editorName="mainEditor" sequenceDataId={editorSequenceDataId} sequenceId={currentRecord?.sequenceId ?? null} onSelectionOrCaretChanged={selection => runtime.current?.selectRange(sharedSequenceSelection(selection))} onOpenVerification={({ sequenceId }) => documentAction(async r => {
    if (r.c.getState().draft) throw new Error(t('collab:workbenchShell.resolveDraftBeforeSequencingOpen'));
    await r.openSequenceDocument(sequenceId);
    setVerificationId(sequenceId);
  })} />, [activeDocument, editorSequenceDataId, currentRecord?.sequenceId, runtime, documentAction, reportError, setVerificationId]);
  const primerDisplay = React.useMemo(() => ({ ...primerPaint, physicalPrimerVisibility, physicalPrimersPanel: CurrentDnaPrimersPanel, physicalPrimerDocumentKey: currentRecord?.key, documentName: exportDisplayName, minBasesPerRow, setMinBasesPerRow, maxBasesPerRow, setMaxBasesPerRow, charWidth: MAIN_CHAR_WIDTH, rowFontSize: MAIN_ROW_FONT_SIZE, onDeleteAnnotations: !hasDraft && !editorReadOnly && primerSource
      ? ({ annotationIds }: { annotationIds: (string | number)[] }) => invoke(r => r.removeAnnotations({ source: primerSource, targets: annotationIds.map(id => ({ collection: 'primers', id })) }))
      : undefined }), [primerPaint, physicalPrimerVisibility, currentRecord?.key, hasDraft, editorReadOnly, primerSource, exportDisplayName, minBasesPerRow, maxBasesPerRow, setMinBasesPerRow, setMaxBasesPerRow, invoke]);
  const hasUnsavedInput = activeRuntime?.unsavedInput().any || false;
  const filesPanel = React.useMemo(() => <WorkbenchFilesPanel historyNavigation={state && <HistoryNavigation history={state.history} disabled={view.busy} historyPending={activeRuntime?.historyPending} onStep={delta => requireDocument().stepHistory(delta).catch(reportError)} />} noDocument={!state} documentKind={target?.fileKind ?? 'project'} dirty={hasUnsavedInput} busy={view.busy} hasDraft={hasDraft} requiresDraftResolution={state?.history.requiresDraftResolution} status={fileStatus} onNewProject={newProject} onDuplicateProject={target?.fileKind === 'project' ? duplicateProject : undefined} onOpenFiles={openFiles} onOpenHandles={openBatch} beforePickOpen={beforePickOpen} openPickerOptions={openPickerOptions} onSave={() => requireDocument().requestSave()} onSaveAs={() => invoke(r => r.save(true))} onSaveMolecule={() => invoke(r => r.saveMolecule())} onExportProject={() => invoke(r => r.exportProject())} onExportSequence={format => invoke(r => r.exportSequence(format))} onExportPrimers={() => invoke(r => r.exportPrimers())} onImportMaterials={files => invoke(r => r.importMaterials(files))} onError={reportError} />,
    [target?.fileKind, activeRuntime, requireDocument, hasUnsavedInput, state, view.busy, hasDraft, fileStatus, invoke, reportError, newProject, duplicateProject, openFiles, openBatch, beforePickOpen, openPickerOptions]);
  const [, setFilesVisible] = useBrowserPreference('filesVisible');
  const { excludedDirectoryNames } = useConfig();
  const [renameTarget, setRenameTarget] = React.useState<{ owner: WorkbenchDocumentRuntime; id: number } | null>(null);
  React.useEffect(() => {
    if (renameTarget && renameTarget.owner !== activeRuntime) setRenameTarget(null);
  }, [renameTarget, activeRuntime]);
  const [exportTarget, setExportTarget] = React.useState<SequenceFileExport | null>(null);
  const sidebarMaterialMenu = React.useCallback((position: { left: number; top: number }, key: string, id: number) => {
    setNodeMenu({ ...position, id, documentKey: key });
  }, [setNodeMenu]);
  const documentMenu = useDocumentContextMenu({ runtime, onMaterialMenu: sidebarMaterialMenu, roots: rootState, busy: view.busy, run: workspaceAction, onReveal: () => setFilesVisible(true) });
  const historyPanel = React.useMemo(() => state ? <HistoryPanel entries={entries} cursor={state.history.cursor} trimmedCount={state.history.trimmedCount} draft={state.draft} requiresDraftResolution={state.history.requiresDraftResolution} showDraftControls={false} disabled={view.busy} onJump={(_, entry) => action({ operation: 'jump', cursor: entry.index })} onError={reportError} /> : null,
    [state, entries, view.busy, action, reportError]);
  const sidebarPanel = React.useMemo(() => <FolderSidebar beforeModifyEntry={handle => assertEntryNotOpen(handle, requireWorkspace().sessions.values())} rootState={rootState} progressSource={runtime.workspace?.library} onReauthorize={rootId => requireWorkspace().library.reauthorize(rootId)} onWriteRootMarker={rootId => requireWorkspace().library.writeMarker(rootId)} onRemoveRoot={rootId => requireWorkspace().library.remove(rootId)} onReindex={rootId => requireWorkspace().library.reindex(rootId)} onRootChanges={(rootId, changes) => requireWorkspace().library.reindex(rootId, changes)} moves={runtime.workspace?.library} onRenameRoot={rootId => requireWorkspace().library.rename(rootId)} onActivateRoot={rootId => requireWorkspace().library.activate(rootId)} onRootReadError={(rootId, cause) => requireWorkspace().library.readFailed(rootId, cause)} onClearReveal={() => requireWorkspace().library.clearReveal()} onSearchLibrary={() => openLibrarySearch()} onSearchRoot={openLibrarySearch} disabled={view.busy} onOpenFiles={openFiles} onOpenHandles={openBatch} beforePickOpen={beforePickOpen} openPickerOptions={openPickerOptions} onOpenFile={openSidebarFile} />,
    [rootState, runtime.workspace?.library, openLibrarySearch, view.busy, openSidebarFile, openFiles, openBatch, beforePickOpen, openPickerOptions, requireWorkspace]);
  const documentTabs = React.useMemo(() => <DocumentTabs activeControlRef={bindDocumentControl} onAddMaterial={workbenchView.taskLaunch.openStartingMaterial} onClearReveal={() => requireWorkspace().library.clearReveal()} projects={sidebarDocuments} onMaterialContextMenu={sidebarMaterialMenu} onOpenMaterial={(key, id) => documentAction(r => { const session = r.workspace.sessions.get(key); if (!session) throw new Error(t('collab:workbenchDocuments.closedDocument')); return session.openSequenceDocument(id); })} documents={documentList} activeDocument={activeDocument} onDocumentContextMenu={documentMenu.openDocument} disabled={view.busy} onSelect={key => documentAction(r => r.showDocument(key))} onClose={key => workspaceAction(w => w.closeDocument(key))} />,
    [bindDocumentControl, workbenchView.taskLaunch, requireWorkspace, sidebarDocuments, sidebarMaterialMenu, documentList, activeDocument, view.busy, documentAction, workspaceAction, documentMenu.openDocument]);
  const targetId = taskDraft?.targetSourceId;
  const originId = taskDraft?.method === '' && taskDraft.inputIds.length === 1 ? taskDraft.inputIds[0] : null;
  const targetName = targetId != null ? currentSources.find(source => source.id === targetId)?.output_name
    : originId != null ? taskDocumentName ?? sequences.find(material => material.id === originId)?.name : null;
  const operationLabel = targetId != null
    ? t('ui:edit') + ' #' + targetId
    : originId != null ? t('collab:taskOperation.fromMaterial', { id: originId })
    : t(taskDraft ? 'collab:taskOperation.task' : 'collab:workbenchShell.candidates');
  const activity = React.useMemo(() => <>
      <RequestStatus dialogOwnsProgress={addingStartingMaterial || verificationId !== null} />
      {hasOperationContent && <Button ref={resumeTask} className="workbench-task-trigger" aria-label={targetName ? operationLabel + ' ' + targetName : operationLabel} size="small" variant="text" startIcon={<ViewSidebarOutlined />}
        title={targetName ? operationLabel + ' ' + targetName : operationLabel} sx={{ minWidth: 0, maxWidth: 'min(18vw, 100%)', whiteSpace: 'nowrap' }}
        onClick={() => navigateContext({ type: 'open', view: taskDraft ? 'design' : 'results' })}>
        <Typography component="span" variant="inherit" noWrap sx={{ flexShrink: 0, maxWidth: '100%' }}>{operationLabel}</Typography>
        {targetName && <Typography component="span" variant="inherit" noWrap sx={{ ml: 0.5 }}>{targetName}</Typography>}
      </Button>}
    </>, [addingStartingMaterial, verificationId, hasOperationContent, taskDraft, operationLabel, targetName, navigateContext]);
  const toolbar = React.useMemo(() => <>
      <EditSyncStatus runtime={runtime} />
      <Stack direction="row" alignItems="center" spacing={.5} sx={{ ml: 'auto', minWidth: 0, '& > :not(.MuiButton-root)': { flexShrink: 0 } }}>
        <WorkspaceSwitcher runtime={runtime} />
        <WorkbenchHelp />
        <ShortcutOverlay />
        <BrowserPreferencesControl />
      </Stack>
    </>,
    [runtime]);
  const diagnostics = React.useMemo(() => <WorkbenchDiagnostics documentKey={activeRuntime?.key || null} fileStatus={fileStatus} />, [activeRuntime?.key, fileStatus]);
  // The pending open/create candidate is read back through state, not only the command response.
  const pendingDocument = view.pendingDocument || null;
  const errorMessage = view.error ? errorDisplayMessage(view.error) : null;
  const errorDetails: Record<string, unknown> = view.error ? businessErrorData(view.error).details : {};
  const errorPath = typeof errorDetails.path === 'string' ? errorDetails.path : '';
  const sessionNoticeMessage = view.sessionNotice ? errorDisplayMessage(view.sessionNotice) : null;
  const notice = React.useMemo(() => <><WorkbenchViewportNotice runtime={runtime} />
    <FileStatusNotices status={fileStatusForDisplay(fileStatus, target?.fileKind)} />
    {readyRecomputeId && readyRecomputeId !== dismissedRecomputeId && <Alert severity="info" closeText={t('ui:close')} onClose={() => setDismissedRecomputeId(readyRecomputeId)}>{t('collab:scheme.recomputeReady')}</Alert>}
    <RecomputeFailureNotice result={replayResult} project={state?.project} disabled={view.busy}
      onOpenStep={id => documentAction(r => r.openSource(id))} onClose={() => action({ operation: 'discardPreview' }).catch(() => {})} />{pendingDocument && <Alert severity="info" data-testid="pending-document" action={<Stack direction="row" spacing={1}>
      <Button size="small" variant="contained" onClick={() => workspaceAction(workspace => workspace.run({ operation: 'commitCandidate', candidateId: pendingDocument.candidateId }))}>{t('collab:projectFiles.confirmOpen')}</Button>
      <Button size="small" color="primary" onClick={() => workspaceAction(workspace => workspace.run({ operation: 'discardPreview' }))}>{t('collab:projectFiles.cancelOpen')}</Button>
    </Stack>}>{pendingDocument.kind === 'new' ? t('collab:projectFiles.pendingNew') : t('collab:projectFiles.pendingOpen', { v1: pendingDocument.name || t('collab:workbenchShell.unnamedCloningProject') })}</Alert>}{state?.warnings?.map(warning => <Alert key={warning.code + ('attachmentId' in warning ? warning.attachmentId : undefined)} severity="warning">{errorDisplayMessage(warning)}</Alert>)}{view.recoveryFailures?.map(failure => <Alert key={failure.documentKey} severity="error">{t('collab:business.DOCUMENT_RECOVERY_FAILED', { name: failure.name || failure.documentKey, reasonCode: failure.error.code, reason: errorDisplayMessage(failure.error) })}</Alert>)}{view.sessionNotice && <Alert severity="warning" closeText={t('ui:close')} onClose={() => setView(v => ({ ...v, sessionNotice: null }))}>{sessionNoticeMessage}</Alert>}{view.documentNotice && <Alert severity="info" onClose={() => setView(v => ({ ...v, documentNotice: null }))}>{view.documentNotice}</Alert>}{view.error && <Alert severity="error" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }} closeText={t('ui:close')} onClose={() => setView(v => ({ ...v, error: '' }))}>{errorPath ? <Tooltip title={errorPath} describeChild><span tabIndex={0}>{errorMessage}</span></Tooltip> : errorMessage}</Alert>}</>,
    [runtime, fileStatus, target?.fileKind, readyRecomputeId, dismissedRecomputeId, pendingDocument, state?.warnings, state?.project, replayResult, view.busy, view.recoveryFailures, view.sessionNotice, sessionNoticeMessage, view.documentNotice, view.error, setView, workspaceAction, documentAction, action, errorMessage, errorPath]);
  return <BrowserFileProvider directory={pickerDirectory} excludedDirectoryNames={excludedDirectoryNames} onDirectory={attachRoot}><WorkbenchViewProvider value={workbenchView}><WorkbenchLayout
    busy={view.localBusy} filesPanel={filesPanel} sidebar={sidebarPanel}
    documentTabs={documentTabs}
    currentDocument={active && <div className="workbench-document-name"><CompactName name={active.fullName} bold /></div>}
    draftNotice={activeKind === 'project' && draft && <Stack direction="row" alignItems="center" spacing={1} sx={{ px: 1, flexWrap: 'wrap' }}>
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
    projectNavigation={activeKind === 'project' && <ProjectNavigation activeControlRef={projectControl} projectSection={projectSection} setProjectSection={setProjectSection} busy={!view.connected || view.localBusy} />}
    activity={activity}
    toolbar={toolbar}
    notice={notice}
    history={historyPanel}
    importFormats={state ? fileStatus.importFormat : undefined}
    diagnostics={diagnostics}
  >
    <Box data-primer-display-pending={primerDisplayPending || undefined} data-document-key={activeDocument || undefined} data-context-tool={tool?.type} sx={{ position: 'relative', height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}><WorkbenchContentLoadingBoundary><PrimerDisplayContext.Provider value={primerDisplay}><MaterialNodeContext.Provider value={materialNodeActions}>{state && target ? <WorkbenchWorkspace graphSourceId={deepLink.graphLocation?.key === activeRuntime?.key ? deepLink.graphLocation?.sourceId : undefined} onGraphLocated={deepLink.clearGraphLocation} {...{ target, projectSection, setProjectSection, draftControls, sequenceTools, toolsContext, contextPanel, busy: view.localBusy, materialChoices: sequences, onSelectMaterial: view.busy ? undefined : id => requireDocument().selectSequence(id).catch(requireDocument().error), materialSwitchReason: !view.connected ? t('collab:sessionViewport.offlineMaterialSwitch') : undefined, contextNavigation: (!independentDNA || taskDraft || hasOtherResults) && (hasOperationContent || tool) ? contextNavigation() : null, designContext, resultsContext: hasOtherResults ? resultsContext() : null, contextView: taskContextView, readOnly: editorReadOnly }} /> : <WorkbenchWorkspaceLayout toolsContext={toolsContext} contextView={contextView} documentKind="workspace" materials={<Box component="section" className="workbench-empty" data-testid="workbench-empty" sx={{ p: 4, minHeight: '55vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1.5 }}>
      <Typography variant="h6">{t('collab:workbenchShell.emptyTitle')}</Typography>
      <Typography color="text.secondary" textAlign="center">{t('collab:workbenchShell.emptyHint')}</Typography>
      <Stack direction="row" spacing={1}>
        <Button variant="contained" data-testid="empty-new-project" onClick={newProject}>{t('collab:projectFiles.newProject')}</Button>
        <LocalFilePicker label={t('collab:projectFiles.openFile')} accept={DOCUMENT_FILE_ACCEPT} multiple
          onFiles={openFiles} onOpenHandles={openBatch} beforePick={beforePickOpen} pickerOptions={openPickerOptions}
          buttonProps={{ 'data-testid': 'empty-open-file', 'aria-keyshortcuts': 'Control+O Meta+O' }} inputProps={{ 'data-testid': 'empty-open-input' }} />
      </Stack>
    </Box>} />}</MaterialNodeContext.Provider></PrimerDisplayContext.Provider></WorkbenchContentLoadingBoundary>
    </Box>
    {documentMenu.element}
    {deepLink.notice}
    {renameTarget && renameTarget.owner === activeRuntime && <RenameMaterialDialog id={renameTarget.id} onClose={() => setRenameTarget(null)} />}
    {exportTarget && <DownloadSequenceFileDialog target={exportTarget} dialogOpen setDialogOpen={open => { if (!open) setExportTarget(null); }} />}
    <Menu open={!!nodeMenu} onClose={() => {
      cancelledTrigger.current = nodeMenu?.trigger ?? null;
      setNodeMenu(null);
    }} anchorReference="anchorPosition" anchorPosition={nodeMenu ? { top: nodeMenu.top, left: nodeMenu.left } : undefined}>
      {node && nodeMenu && <ListSubheader disableSticky sx={{ lineHeight: 1.5, py: 0.75, maxWidth: 320, overflowWrap: 'anywhere', color: 'text.primary', fontWeight: 600 }}>
        #{nodeMenu.id} {node.material?.name}
      </ListSubheader>}
      {node && nodeMenu?.canExtend && renderContextMenuItem('ui:add_cloning_step', node.editReason, () => {
        setNodeMenu(null);
        void workbenchView.taskLaunch.openOperationTask({ method: '', inputIds: [nodeMenu.id] }, nodeMenu.trigger).catch(() => {});
      })}
      {node && renderContextMenuItem('collab:scheme.editStepSidebar', node.editReason || stepUnavailableReason(node.source, !!node.material), () => node.activate(async (owner, id) => {
        if (!await owner.openSource(id)) cancelledTrigger.current = nodeMenu?.trigger ?? null;
        else if (nodeMenu?.trigger) stepTrigger.current = { owner, id, element: nodeMenu.trigger };
      }))}
      {node && renderContextMenuItem('collab:documentMenu.openMaterial', node.browseReason, () => node.activate((owner, id) => owner.openSequenceDocument(id)))}
      {node && renderContextMenuItem('ui:processGraph.renameMaterial', node.editReason, () => node.activate((owner, id) => setRenameTarget({ owner, id })))}
      {node && renderContextMenuItem('ui:export_sequence', node.editReason, () => node.activate((owner, id) => setExportTarget(owner.bindSequenceExport(id))))}
      {node && renderContextMenuItem('ui:directoryMenu.copyName', node.browseReason || (!navigator.clipboard?.writeText ? t('collab:documentMenu.clipboardUnavailable') : ''), () => {
        setNodeMenu(null); workspaceAction(async () => navigator.clipboard.writeText(node.material?.name || ''));
      })}
      {node && renderContextMenuItem('collab:scheme.designate', node.designateReason, node.designate)}
      {node && renderContextMenuItem('collab:scheme.markDownstream', node.markReason, node.markDownstream)}
      {node && renderContextMenuItem('collab:scheme.keepCurrentVersion', node.keepReason, () => node.keepCurrent(() => setView(value => ({ ...value, documentNotice: null }))))}
      {node && renderContextMenuItem('collab:workbenchShell.replaceFile', node.editReason, () => { if (node.owner) openReplacement(node.id, false, node.owner.key); })}
      {node && renderContextMenuItem('collab:workbenchShell.reread', node.reloadReason, () => { if (node.owner) openReplacement(node.id, true, node.owner.key); })}
    </Menu>
    {primerDialogEdit && state?.draft && <ManualPrimerDialog editing key={primerDialogEdit.editKey} dialogProps={{ title: t('collab:workbenchShell.editDraftPrimer', { v1: primerDialogEdit.name }) }} initialValues={{ ...primerDialogEdit, originalPrimerId: primerDialogEdit.primerId }} sequenceData={draftPrimerData ?? unavailable()}
      readOnly={view.busy || editorReadOnly} hideModal={() => setPrimerDialogEdit(null)} />}
    {primerCandidateEdit && preview?.status === 'ready' && candidateTemplateData && <ManualPrimerDialog editing key={primerCandidateEdit.candidateId + ':' + primerCandidateEdit.primer.id} dialogProps={{ title: t('collab:workbenchShell.editUnconfirmedCandidate', { v1: primerCandidateEdit.primer.name }) }} initialValues={{ name: primerCandidateEdit.primer.name, sequence: primerCandidateEdit.primer.sequence, notes: primerCandidateEdit.primer.notes, oligoFeatures: primerCandidateEdit.primer.oligoFeatures }} sequenceData={candidateTemplateData}
      pcrContext={candidatePrimerEnzymeContext(preview.candidates.find(candidate => candidate.candidateId === primerCandidateEdit.candidateId), primerCandidateEdit.primer.id)}
      readOnly={view.busy} hideModal={() => setPrimerCandidateEdit(null)} onInspect={() => {}} onQueryInvalidate={() => {}}
      saveNotice={t('collab:workbenchShell.candidateEditHint')} saveLabel={t('collab:workbenchShell.updateCandidate')} saveOnlyLabel={t('collab:workbenchShell.updateCandidateNoBinding')}
      onSave={change => invoke(r => r.run({ operation: 'previewEditPrimerCandidate', content: 'full', candidateId: primerCandidateEdit.candidateId, primerId: primerCandidateEdit.primer.id, change }))} />}
    {addingStartingMaterial && <StartingMaterialDialog onClose={() => setStartingOwner(null)} />}
    {verificationId !== null && <VerificationFileDialog id={verificationId} dialogOpen setDialogOpen={open => { if (!open) setVerificationId(null); }} />}
    {!!openReport.length && <WorkbenchDialog title={t('collab:projectFiles.openReport', { total: openReport.length, failed: openReport.filter(item => item.error).length })} onClose={dismissOpenReport}>
      <Stack spacing={1} sx={{ overflowWrap: 'anywhere' }}>
        {openReport.map(({ name, error }, index) => <Box key={index}>
          <Typography fontWeight={600}>{name}</Typography>
          <Typography variant="body2" color={error ? 'error.main' : 'text.secondary'}>{error || t('collab:projectFiles.opened')}</Typography>
        </Box>)}
      </Stack>
    </WorkbenchDialog>}
  </WorkbenchLayout></WorkbenchViewProvider></BrowserFileProvider>;
}, sameShellProps);
