import { useTranslation } from '@molbench/i18n';
import { useCurrentEditorSource } from '../editor/useCurrentEditorSource.ts';
import React, { useState } from 'react';
import { Button, Chip, FormControl, InputLabel, Menu, MenuItem, Select, Typography, useMediaQuery } from '@mui/material';
import DescriptionEditor from '@molbench/ui/components/DescriptionEditor';
import PrimerList from '@molbench/ui/components/primers/PrimerList';
import SettingsTab from '@molbench/ui/components/settings/SettingsTab';
import ArrowDropDown from '@mui/icons-material/ArrowDropDown';
import { EditorCommandsHost } from './WorkbenchLayout.tsx';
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
import type { MaterialRow } from './tabPaths.ts';
import type { createWorkbenchStore } from '../store/createStore.ts';
import type { useWorkbench } from './WorkbenchContext.tsx';

type ShellValues = NonNullable<ReturnType<typeof useWorkbench>>;
type StoreState = ReturnType<ReturnType<typeof createWorkbenchStore>['getState']>;
type MaterialChoice = Pick<MaterialRow, 'id' | 'name' | 'choicePrefix'>;
type WorkspaceProps = Pick<ShellValues, 'runtime' | 'projectSection' | 'setProjectSection' | 'activeDocument' | 'contextView' | 'contextRequest'> & {
  draftControls?: React.ReactNode;
  busy?: boolean;
  materialChoices: readonly MaterialChoice[];
  onSelectMaterial?: (id: MaterialChoice['id']) => unknown;
  materialSwitchReason?: string;
  contextNavigation?: ((onClose: () => void) => React.ComponentProps<typeof WorkbenchWorkspaceLayout>['contextNavigation']) | null;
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

export function ProjectNavigation({ projectSection, setProjectSection, busy }: Pick<WorkspaceProps, 'projectSection' | 'setProjectSection' | 'busy'>) {
  const { t, i18n } = useTranslation('ui');
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const pages = [
    ['process', t('ui:process_graph')],
    ['sequence', t('collab:scheme.dnaSection')],
    ['primers', t('ui:project_primer_library')],
    ['description', t('ui:description')],
    ['settings', t('ui:navigationScope.settings')],
  ] as const;
  const current = pages.find(([section]) => section === projectSection)?.[1];
  const project = t('ui:navigationScope.project');
  const chinese = i18n.resolvedLanguage === 'zh';
  // Reserve the editor commands even on pages without a canvas, so switching pages preserves focus.
  const compact = useMediaQuery(chinese ? '(max-width: 1089px)' : '(max-width: 1439px)');
  return <nav className="workbench-view-toolbar" aria-label={t('ui:internal_cloning_project_view')}>
    {compact ? <>
      <Button size="small" disabled={busy} aria-current="page" aria-haspopup="menu" aria-expanded={!!anchor}
        endIcon={<ArrowDropDown />} onClick={event => setAnchor(event.currentTarget)}>
        <span className="workbench-project-label">{project}</span><span className="workbench-project-current">{current}</span>
      </Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {pages.map(([section, label]) => <MenuItem key={section} selected={section === projectSection} disabled={busy}
          onClick={() => { setAnchor(null); setProjectSection(section); }}>{label}</MenuItem>)}
      </Menu>
    </> : <>
      <span className="workbench-project-label">{project}</span>
      {pages.map(([section, label]) => <Button key={section} size="small" disabled={busy}
        aria-current={projectSection === section ? 'page' : undefined} onClick={() => setProjectSection(section)}>{label}</Button>)}
    </>}
  </nav>;
}

function WorkbenchWorkspace({ runtime, projectSection, setProjectSection, activeDocument, draftControls, busy = false, materialChoices, onSelectMaterial, materialSwitchReason, contextNavigation, designContext, resultsContext, referenceContext, toolsContext, contextView, documentKind = 'project', sequenceTools, contextRequest, readOnly = false, graphSourceId, onGraphLocated }: WorkspaceProps) {
  const { t } = useTranslation('ui');
  const { getScheme } = useWorkbenchView();
  const scheme = getScheme();
  const sequences = useSelector((state: StoreState): ProjectSnapshotData['sequences'] => state.cloning.sequences);
  const selectedId = useSelector((state: StoreState) => state.cloning.mainSequenceId);
  const globalPrimerSettings = useSelector((state: StoreState): ProjectSnapshotData['globalPrimerSettings'] => state.cloning.globalPrimerSettings);
  const [contextOpen, setContextOpen] = useState(false);
  const commands = React.useContext(EditorCommandsHost);
  const [materialSelectOpen, setMaterialSelectOpen] = useState(false);
  const displayToolbar = React.useMemo(() => <WorkbenchDisplayToolbar />, []);
  const superseded = useSelector(({ cloning }: StoreState) => [...supersededMaterialIds(cloning)], shallowEqual);
  const choices = materialChoices.filter(sequence => !superseded.includes(sequence.id));
  const source = useCurrentEditorSource(), selectedData = source?.molecule;
  const currentChoice = choices.find(sequence => sequence.id === selectedId);
  // A retained baseline may still be viewed, but must not become a current material.
  const referenceMaterial = !currentChoice && superseded.includes(selectedId)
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
  React.useEffect(() => {
    if (!contextOpen || !contextRequest) return;
    const panel = document.getElementById('workbench-context-design');
    if (panel && !panel.hidden && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  }, [contextOpen, contextRequest]);
  // Content edits replace sequence DTOs, not the document's native viewport.
  // A new controller/session still resets failures even if it reuses numeric IDs.
  const contextual = contextNavigation || designContext || resultsContext || referenceContext || toolsContext;
  const closeContext = React.useCallback(() => setContextOpen(false), []);
  const designPanel = React.useMemo(() => designContext?.(closeContext), [designContext, closeContext]);
  const resultsPanel = React.useMemo(() => resultsContext?.(closeContext), [resultsContext, closeContext]);
  let settingsPanel: React.ReactNode;
  if (project && projectSection === 'settings') {
    if (!globalPrimerSettings) throw new Error('Project settings require validated primer settings');
    settingsPanel = <React.Fragment key={sessionCanvasKey(documentOwner)}>
      <WorkbenchProjectNameSetting />
      <SettingsTab owner={documentOwner ?? undefined} settings={globalPrimerSettings} />
    </React.Fragment>;
  }
  const hasEditor = selectedId != null || independentDNA;
  const materialPicker = project && projectSection === 'sequence' && <div className="workbench-material-links">
        <FormControl size="small" fullWidth>
          <InputLabel shrink>{t('ui:current_material')}</InputLabel>
        <Select size="small" className="workbench-material-select" displayEmpty
          renderValue={() => referenceMaterial ? t('ui:superseded_material', { name: referenceMaterial.name })
            : currentChoice ? (currentChoice.choicePrefix ?? '') + currentChoice.name : t('ui:select_material')}
          value={currentChoice || referenceMaterial ? selectedId : ''} open={materialSelectOpen} onOpen={() => setMaterialSelectOpen(true)} onClose={() => setMaterialSelectOpen(false)} inputProps={{ 'aria-label': t('ui:current_material') }} SelectDisplayProps={{ 'aria-description': materialSwitchReason }} disabled={busy || !choices.length || !onSelectMaterial} onChange={event => {
          if (!onSelectMaterial || typeof event.target.value !== 'number') throw new Error('Enabled material selection requires its target and handler');
          onSelectMaterial(event.target.value);
        }}>
          <MenuItem value="" disabled>{t('ui:select_material')}</MenuItem>
          {referenceMaterial && <MenuItem value={referenceMaterial.id} disabled>{t('ui:superseded_material', { name: referenceMaterial.name })}</MenuItem>}
          {choices.map(sequence => <MenuItem key={sequence.id} value={sequence.id}
            aria-label={(sequence.choicePrefix ?? '') + sequence.name} aria-description={sequence.choicePrefix ? undefined : '#' + sequence.id}>
            #{sequence.id} {sequence.name}
          </MenuItem>)}
        </Select>
        </FormControl>
      {scheme && scheme.pending.length > 0 && <Chip size="small" color="warning"
        label={t('collab:scheme.pending', { count: scheme.pending.length })}
        disabled={busy} onClick={() => setProjectSection('process')} />}
      {scheme && scheme.kept?.length > 0 && <Chip size="small"
        label={t('collab:scheme.keptChip', { count: scheme.kept.length })}
        disabled={busy} onClick={() => setProjectSection('process')} />}
    </div>;
  return <div className="app-container workbench-native">
    <WorkbenchWorkspaceLayout
    documentKind={documentKind} contextOpen={contextOpen && !!contextual && !!contextView}
    navigation={!hasEditor && materialPicker}
    notices={<AppAlerts reducerName="workbenchView" removeAlert={removeAlert} />}
    materials={project && projectSection === 'process' && <section className="workbench-diagram" aria-label={t('ui:materials_and_process_graph')} {...{ inert: busy ? '' : undefined }}>
      <div className="workbench-graph-viewport"><CloningHistory locateSourceId={graphSourceId} onLocated={onGraphLocated} /></div>
    </section>}
    sequence={inspecting && <section className="workbench-sequence-document" aria-label={t('ui:sequence_editor')}>

      {!project && draftControls}
      {hasEditor ? <div className="main-sequence-editor" aria-busy={busy}><WorkbenchRegionErrorBoundary key={canvasIdentity} name={t("ui:sequence_editor")}><SequenceTab renderNavigation={project ? () => materialPicker : undefined} tabReading={activeView?.tabReading} editorToolbarHost={commands} readOnly={readOnly} sequenceTools={sequenceTools} displayToolbar={displayToolbar} /></WorkbenchRegionErrorBoundary></div> : <div className="workbench-empty"><Typography>{t(choices.length ? 'ui:project_sequence_empty.choose' : 'ui:project_sequence_empty.noMaterials')}</Typography>
        {choices.length > 0 && <Button variant="contained" disabled={busy} onClick={() => setMaterialSelectOpen(true)}>{t('ui:project_sequence_empty.select')}</Button>}
        <Button variant={choices.length ? 'text' : 'contained'} disabled={busy} onClick={() => setProjectSection('process')}>{t(choices.length ? 'ui:project_sequence_empty.openGraph' : 'ui:project_sequence_empty.addFirst')}</Button>
      </div>}
    </section>}
    secondary={project && !['sequence', 'process'].includes(projectSection) && <>
      {projectSection === 'primers' && <PrimerList />}
      {projectSection === 'description' && <DescriptionEditor key={runtime.current?.key} readOnlyReason={draftControls ? t('collab:shared.resolveDraft')
        : runtime.current?.c.getState().preview?.status === 'ready' ? t('ui:project_description_review_pending') : undefined} />}
      {settingsPanel}
    </>}
    contextNavigation={contextual ? contextNavigation?.(closeContext) : null} designContext={designPanel} resultsContext={resultsPanel} referenceContext={contextual ? referenceContext : null} toolsContext={contextual ? toolsContext : null} contextView={contextView}
  /></div>;
}

export default React.memo(WorkbenchWorkspace);
