import { useTranslation } from '@molbench/i18n';
import { useCurrentEditorSource } from '../editor/useCurrentEditorSource.ts';
import React, { useState } from 'react';
import { Tabs, Button, Chip, MenuItem, Select, Typography } from '@mui/material';
import DescriptionEditor from '@molbench/ui/components/DescriptionEditor';
import PrimerList from '@molbench/ui/components/primers/PrimerList';
import SettingsTab from '@molbench/ui/components/settings/SettingsTab';
import CustomTab from '@molbench/ui/components/navigation/CustomTab';
import WorkbenchWorkspaceLayout from './WorkbenchWorkspaceLayout.tsx';
import { useWorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import ProjectNameSetting from '../operations/ProjectNameSetting.tsx';
import CloningHistory from '@molbench/ui/components/CloningHistory';
import SequenceTab from '@molbench/ui/components/SequenceTab';
import AppAlerts from '@molbench/ui/components/AppAlerts';
import useCloningAlerts from '@molbench/ui/hooks/useCloningAlerts';
import { useSelector, shallowEqual } from 'react-redux';
import { supersededMaterialIds } from '@molbench/utils/projectMaterials';
import { currentMaterialDocument } from '@molbench/core/document/materialDocument';
import WorkbenchRegionErrorBoundary from './WorkbenchRegionErrorBoundary.tsx';
import SequenceDisplayToolbar from '../editor/SequenceDisplayToolbar.tsx';
import { useWorkbenchStatus } from './WorkbenchContext.tsx';
import { interactionView } from './workbenchPresentation.ts';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { sequenceSummary } from '@molbench/core/sequenceSummary';
import type { createWorkbenchStore } from '../store/createStore.ts';
import type { useWorkbench } from './WorkbenchContext.tsx';

type ShellValues = NonNullable<ReturnType<typeof useWorkbench>>;
type StoreState = ReturnType<ReturnType<typeof createWorkbenchStore>['getState']>;
type MaterialChoice = Pick<ReturnType<typeof sequenceSummary>, 'name'> & { id: NonNullable<ShellValues['state']>['project']['strategy']['sequences'][number]['id'] };
type WorkspaceProps = Pick<ShellValues, 'runtime' | 'projectSection' | 'setProjectSection' | 'activeDocument' | 'contextView' | 'contextRequest'> & {
  draftControls?: React.ReactNode;
  busy?: boolean;
  materialChoices: readonly MaterialChoice[];
  onSelectMaterial?: (id: MaterialChoice['id']) => unknown;
  materialSwitchReason?: string;
  contextNavigation?: ((onClose: () => void) => React.ReactNode) | null;
  designContext?: ((onClose: () => void) => React.ReactNode) | null;
  resultsContext?: ((onClose: () => void) => React.ReactNode) | null;
  referenceContext?: React.ReactNode;
  toolsContext?: React.ReactNode;
  documentKind?: 'project' | 'dna';
  documentName?: string | null;
  sequenceTools?: React.ComponentProps<typeof SequenceTab>['sequenceTools'];
  readOnly?: boolean;
  graphSourceId?: number;
  onGraphLocated?: () => void;
};

function WorkbenchProjectNameSetting() {
  const { busy } = interactionView(useWorkbenchStatus());
  return <ProjectNameSetting busy={busy} />;
}

function WorkbenchDisplayToolbar(props: React.ComponentProps<typeof SequenceDisplayToolbar>) {
  const { localBusy } = interactionView(useWorkbenchStatus());
  return <SequenceDisplayToolbar {...props} disabled={localBusy} />;
}

const canvasKeys = new WeakMap<object, string>();
let nextCanvasKey = 0;
const sessionCanvasKey = (session: ShellValues['runtime']['current']) => {
  if (!session) return null;
  if (!canvasKeys.has(session)) canvasKeys.set(session, 'session:' + ++nextCanvasKey);
  return canvasKeys.get(session);
};

function WorkbenchWorkspace({ runtime, projectSection, setProjectSection, activeDocument, draftControls, busy = false, materialChoices, onSelectMaterial, materialSwitchReason, contextNavigation, designContext, resultsContext, referenceContext, toolsContext, contextView, documentKind = 'project', sequenceTools, contextRequest, readOnly = false, graphSourceId, onGraphLocated }: WorkspaceProps) {
  const { t } = useTranslation('ui');
  const { getScheme } = useWorkbenchView();
  const scheme = getScheme();
  const sequences = useSelector((state: StoreState): ProjectSnapshotData['sequences'] => state.cloning.sequences);
  const selectedId = useSelector((state: StoreState) => state.cloning.mainSequenceId);
  const globalPrimerSettings = useSelector((state: StoreState): ProjectSnapshotData['globalPrimerSettings'] => state.cloning.globalPrimerSettings);
  const [contextOpen, setContextOpen] = useState(false);
  const [editorToolbarHost, setEditorToolbarHost] = useState<HTMLDivElement | null>(null);
  const [materialSelectOpen, setMaterialSelectOpen] = useState(false);
  const displayToolbar = React.useMemo(() => <WorkbenchDisplayToolbar />, []);
  const superseded = useSelector(({ cloning }: StoreState) => [...supersededMaterialIds(cloning)], shallowEqual);
  const choices = materialChoices.filter(sequence => !superseded.includes(sequence.id));
  const source = useCurrentEditorSource(), selectedData = source?.molecule;
  const selectedIsCurrent = choices.some(sequence => sequence.id === selectedId);
  // A retained baseline may still be viewed, but must not become a current material.
  const referenceMaterial = !selectedIsCurrent && superseded.includes(selectedId)
    && sequences.some(sequence => sequence.id === selectedId) && source?.sequenceId === selectedId ? selectedData : null;
  const { removeAlert } = useCloningAlerts();
  const project = documentKind === 'project';
  const inspecting = !project || projectSection === 'sequence';
  // Project-backed DNA tabs keep cloning context; independent molecule sessions do not.
  const independentDNA = runtime.current?.kind === 'molecule';
  const workspace = runtime.workspace;
  if (!workspace) throw new Error('Workbench workspace requires an initialized runtime');
  const activeView = workspace.documents.find(document => document.key === activeDocument);
  const material: ReturnType<typeof currentMaterialDocument> = runtime.current?.kind === 'project' ? currentMaterialDocument(
    activeView?.kind === 'project-node' ? activeView : { kind: 'project-node', sequenceId: selectedId },
    runtime.current.c.getState().project) : null;
  // A material's view binding survives draft promotion and confirmed content versions.
  const canvasIdentity = sessionCanvasKey(runtime.current) + ':' + (independentDNA ? activeDocument : material?.sequenceId ?? selectedId);
  const documentOwner = runtime.current;
  const previousOwner = React.useRef(documentOwner);
  React.useEffect(() => {
    if (previousOwner.current === documentOwner) return;
    previousOwner.current = documentOwner;
    // Material views share their owner's context; another owner only retains a pinned comparison.
    setContextOpen(open => open && !!referenceContext && (contextView === 'reference' || independentDNA));
  }, [documentOwner, referenceContext, contextView, independentDNA]);
  React.useEffect(() => {
    if (contextRequest) setContextOpen(true);
  }, [contextRequest]);
  // Content edits replace sequence DTOs, not the document's native viewport.
  // A new controller/session still resets failures even if it reuses numeric IDs.
  const contextual = contextNavigation || designContext || resultsContext || referenceContext || toolsContext;
  const closeContext = React.useCallback(() => setContextOpen(false), []);
  const designPanel = React.useMemo(() => designContext?.(closeContext), [designContext, closeContext]);
  const resultsPanel = React.useMemo(() => resultsContext?.(closeContext), [resultsContext, closeContext]);
  let settingsPanel: React.ReactNode;
  if (project && projectSection === 'settings') {
    if (!globalPrimerSettings) throw new Error('Project settings require validated primer settings');
    settingsPanel = <><WorkbenchProjectNameSetting /><SettingsTab settings={globalPrimerSettings} /></>;
  }
  return <div className="app-container workbench-native">
    <WorkbenchWorkspaceLayout
    documentKind={documentKind} contextOpen={contextOpen && !!contextual && !!contextView}
    navigation={project && !draftControls && <div className="workbench-view-toolbar">
      {project && <Tabs value={projectSection} onChange={(_, section) => {
        setProjectSection(section);
      }} variant="scrollable" scrollButtons="auto" aria-label={t('ui:internal_cloning_project_view')}>
        <CustomTab label={t('collab:scheme.dnaSection')} value="sequence" disabled={busy || !!draftControls} />
        <CustomTab label={t('ui:process_graph')} value="process" disabled={busy || !!draftControls} />
        <CustomTab label={t('ui:project_primer_library')} value="primers" disabled={busy || !!draftControls} />
        <CustomTab label={t('ui:description')} value="description" disabled={busy || !!draftControls} />
        <CustomTab label={t('ui:settings')} value="settings" disabled={busy || !!draftControls} />
      </Tabs>}
      {projectSection === 'sequence' && <Select size="small" className="workbench-material-select" displayEmpty value={selectedIsCurrent || referenceMaterial ? selectedId : ''} open={materialSelectOpen} onOpen={() => setMaterialSelectOpen(true)} onClose={() => setMaterialSelectOpen(false)} inputProps={{ 'aria-label': t('ui:current_material') }} SelectDisplayProps={{ 'aria-description': materialSwitchReason }} disabled={busy || !!draftControls || !choices.length || !onSelectMaterial} onChange={event => {
        if (!onSelectMaterial || typeof event.target.value !== 'number') throw new Error('Enabled material selection requires its target and handler');
        onSelectMaterial(event.target.value);
      }}>
        <MenuItem value="" disabled>{t('ui:select_material')}</MenuItem>
        {referenceMaterial && <MenuItem value={referenceMaterial.id} disabled>{t('ui:superseded_material', { name: referenceMaterial.name })}</MenuItem>}
        {choices.map(sequence => <MenuItem key={sequence.id} value={sequence.id}>{sequence.name || 'DNA ' + sequence.id}</MenuItem>)}
      </Select>}
      {projectSection === 'sequence' && scheme && scheme.pending.length > 0 && <Chip size="small" color="warning"
        label={t('collab:scheme.pending', { count: scheme.pending.length })}
        disabled={busy || !!draftControls} onClick={() => setProjectSection('process')} />}
      {projectSection === 'sequence' && scheme && scheme.kept?.length > 0 && <Chip size="small"
        label={t('collab:scheme.keptChip', { count: scheme.kept.length })}
        disabled={busy || !!draftControls} onClick={() => setProjectSection('process')} />}
    </div>}
    editorChrome={inspecting && <div className="workbench-editor-chrome" ref={setEditorToolbarHost} {...{ inert: busy ? '' : undefined }} />}
    notices={<AppAlerts reducerName="workbenchView" removeAlert={removeAlert} />}
    materials={project && projectSection === 'process' && <section className="workbench-diagram" aria-label={t('ui:materials_and_process_graph')} {...{ inert: busy || draftControls ? '' : undefined }}>
      <div className="workbench-graph-viewport"><CloningHistory locateSourceId={graphSourceId} onLocated={onGraphLocated} /></div>
    </section>}
    sequence={inspecting && <section className="workbench-sequence-document" aria-label={t('ui:sequence_editor')}>

      {draftControls}
      {selectedId != null || independentDNA ? <div className="main-sequence-editor" aria-busy={busy}><WorkbenchRegionErrorBoundary key={canvasIdentity} name={t("ui:sequence_editor")}><SequenceTab editorToolbarHost={editorToolbarHost} readOnly={readOnly} sequenceTools={sequenceTools} displayToolbar={displayToolbar} /></WorkbenchRegionErrorBoundary></div> : <div className="workbench-empty"><Typography>{t(choices.length ? 'ui:project_sequence_empty.choose' : 'ui:project_sequence_empty.noMaterials')}</Typography>
        {choices.length > 0 && <Button variant="contained" disabled={busy || !!draftControls} onClick={() => setMaterialSelectOpen(true)}>{t('ui:project_sequence_empty.select')}</Button>}
        <Button variant={choices.length ? 'text' : 'contained'} disabled={busy || !!draftControls} onClick={() => setProjectSection('process')}>{t(choices.length ? 'ui:project_sequence_empty.openGraph' : 'ui:project_sequence_empty.addFirst')}</Button>
      </div>}
    </section>}
    secondary={project && !['sequence', 'process'].includes(projectSection) && <>
      {projectSection === 'primers' && <PrimerList />}
      {projectSection === 'description' && <DescriptionEditor key={runtime.current?.key} alwaysEdit />}
      {settingsPanel}
    </>}
    contextNavigation={contextual ? contextNavigation?.(closeContext) : null} designContext={designPanel} resultsContext={resultsPanel} referenceContext={contextual ? referenceContext : null} toolsContext={contextual ? toolsContext : null} contextView={contextView}
  /></div>;
}

export default React.memo(WorkbenchWorkspace);
