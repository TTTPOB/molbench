import type { WorkbenchDocumentRuntime } from '../session/createRuntime.ts';
import { useTranslation } from '@molbench/i18n';
import { useCurrentEditorSource } from '../editor/useCurrentEditorSource.ts';
import React, { useState } from 'react';
import { Button, Chip, Menu, MenuItem, Select, Typography, useMediaQuery } from '@mui/material';
import DescriptionEditor from '@molbench/ui/components/DescriptionEditor';
import PrimerList from '@molbench/ui/components/primers/PrimerList';
import SettingsTab from '@molbench/ui/components/settings/SettingsTab';
import ArrowDropDown from '@mui/icons-material/ArrowDropDown';
import EntityTypeIcon from '@molbench/ui/components/EntityTypeIcon';
import { EditorCommandsHost } from './WorkbenchLayout.tsx';
import WorkbenchWorkspaceLayout from './WorkbenchWorkspaceLayout.tsx';
import { useProjectSelector, useProjectView } from '@molbench/ui/components/WorkbenchViewContext';
import ProjectNameSetting from '../operations/ProjectNameSetting.tsx';
import CloningHistory from '@molbench/ui/components/CloningHistory';
import SequenceTab from '@molbench/ui/components/SequenceTab';
import AppAlerts from '@molbench/ui/components/AppAlerts';
import useCloningAlerts from '@molbench/ui/hooks/useCloningAlerts';
import { shallowEqual } from 'react-redux';
import { supersededMaterialIds } from '@molbench/utils/projectMaterials';
import type { PublishedView } from '../session/viewIdentity.ts';
import WorkbenchRegionErrorBoundary from './WorkbenchRegionErrorBoundary.tsx';
import SequenceDisplayToolbar from '../editor/SequenceDisplayToolbar.tsx';
import { useWorkbenchStatus } from './WorkbenchContext.tsx';
import { useBrowserPreference } from '../preferences/browserPreferences.ts';
import { interactionView } from './workbenchPresentation.ts';
import type { MaterialRow } from './tabPaths.ts';
import type { useWorkbench } from './WorkbenchContext.tsx';

type ShellValues = NonNullable<ReturnType<typeof useWorkbench>>;
type MaterialChoice = Pick<MaterialRow, 'id' | 'name' | 'choicePrefix'>;
type WorkspaceProps = Pick<ShellValues, 'projectSection' | 'setProjectSection' | 'contextPanel'> & {
  contextView: ShellValues['contextPanel']['view'];
  target: PublishedView<WorkbenchDocumentRuntime>;
  draftControls?: React.ReactNode;
  busy?: boolean;
  materialChoices: readonly MaterialChoice[];
  onSelectMaterial?: (id: MaterialChoice['id']) => unknown;
  materialSwitchReason?: string;
  contextNavigation?: React.ComponentProps<typeof WorkbenchWorkspaceLayout>['contextNavigation'];
  designContext?: React.ReactNode;
  resultsContext?: React.ReactNode;
  toolsContext?: React.ReactNode;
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

export function ProjectNavigation({ projectSection, setProjectSection, busy, activeControlRef }: Pick<WorkspaceProps, 'projectSection' | 'setProjectSection' | 'busy'> & { activeControlRef?: React.Ref<HTMLButtonElement> }) {
  const { t, i18n } = useTranslation('ui');
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const pages = [
    ['process', t('ui:process_graph')],
    ['sequence', t('collab:scheme.dnaSection')],
    ['primers', t('ui:project_primer_library')],
    ['description', t('ui:project_description')],
    ['settings', t('ui:navigationScope.settings')],
  ] as const;
  const current = pages.find(([section]) => section === projectSection)?.[1];
  const chinese = i18n.resolvedLanguage === 'zh';
  // With the file list collapsed the project name shares this row with the page switcher.
  const [filesVisible] = useBrowserPreference('filesVisible');
  const fullWidth = (chinese ? 1090 : 1440) + (filesVisible ? 0 : 160);
  const compact = useMediaQuery(`(max-width: ${fullWidth - 1}px)`);
  return <nav className="workbench-view-toolbar" aria-label={t('ui:internal_cloning_project_view')}>
    <EntityTypeIcon type="project" fontSize="inherit" />
    {compact ? <>
      <Button ref={activeControlRef} size="small" disabled={busy} aria-current="page" aria-haspopup="menu" aria-expanded={!!anchor}
        endIcon={<ArrowDropDown />} onClick={event => setAnchor(event.currentTarget)}>
        {current}
      </Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {pages.map(([section, label]) => <MenuItem key={section} selected={section === projectSection} disabled={busy}
          onClick={() => { setAnchor(null); setProjectSection(section); }}>{label}</MenuItem>)}
      </Menu>
    </> : <>
      {pages.map(([section, label]) => <Button ref={projectSection === section ? activeControlRef : undefined} key={section} size="small" disabled={busy}
        aria-current={projectSection === section ? 'page' : undefined} onClick={() => setProjectSection(section)}>{label}</Button>)}
    </>}
  </nav>;
}

function WorkbenchWorkspace({ target, projectSection, setProjectSection, draftControls, busy = false, materialChoices, onSelectMaterial, materialSwitchReason, contextNavigation, designContext, resultsContext, toolsContext, contextView, sequenceTools, contextPanel, readOnly = false, graphSourceId, onGraphLocated }: WorkspaceProps) {
  const { t } = useTranslation('ui');
  const { getScheme } = useProjectView();
  const scheme = getScheme();
  const sequences = useProjectSelector(cloning => cloning.sequences);
  const { owner: documentOwner, view: activeView, independentDNA, layoutKind: documentKind, sequenceId: selectedId } = target;
  const globalPrimerSettings = useProjectSelector(cloning => cloning.globalPrimerSettings);
  const commands = React.useContext(EditorCommandsHost);
  const [materialSelectOpen, setMaterialSelectOpen] = useState(false);
  const displayToolbar = React.useMemo(() => <WorkbenchDisplayToolbar />, []);
  const superseded = useProjectSelector(cloning => [...supersededMaterialIds(cloning)], shallowEqual);
  const choices = materialChoices.filter(sequence => !superseded.includes(sequence.id));
  const source = useCurrentEditorSource(), selectedData = source?.molecule;
  const currentChoice = choices.find(sequence => sequence.id === selectedId);
  // A retained baseline may still be viewed, but must not become a current material.
  const referenceMaterial = !currentChoice && selectedId != null && superseded.includes(selectedId)
    && sequences.some(sequence => sequence.id === selectedId) && source?.sequenceId === selectedId ? selectedData : null;
  const { removeAlert } = useCloningAlerts();
  const project = documentKind === 'project';
  const inspecting = !project || projectSection === 'sequence';
  // A material's view binding survives draft promotion and confirmed content versions.
  const canvasIdentity = sessionCanvasKey(documentOwner) + ':' + (independentDNA ? target.viewKey : selectedId);
  // Content edits replace sequence DTOs, not the document's native viewport.
  // A new controller/session still resets failures even if it reuses numeric IDs.
  let settingsPanel: React.ReactNode;
  if (project && projectSection === 'settings') {
    if (!globalPrimerSettings) throw new Error('Project settings require validated primer settings');
    settingsPanel = <React.Fragment key={sessionCanvasKey(documentOwner)}>
      <WorkbenchProjectNameSetting />
      <SettingsTab owner={documentOwner ?? undefined} settings={globalPrimerSettings} />
    </React.Fragment>;
  }
  const hasEditor = selectedId != null || independentDNA;
  const materialName = referenceMaterial ? t('ui:superseded_material', { name: referenceMaterial.name })
    : currentChoice?.name || activeView.name || t('collab:workbenchShell.unnamedMoleculeDocument');
  const identity = <span className="workbench-material-identity" title={materialName}>
    {!independentDNA && <span>#{selectedId}</span>} {materialName}
  </span>;
  const materialPicker = !project ? <div className="workbench-material-links">{identity}</div>
    : project && projectSection === 'sequence' && <div className="workbench-material-links">
      <Select size="small" variant="standard" disableUnderline className="workbench-material-select" displayEmpty
        renderValue={() => currentChoice || referenceMaterial ? identity : t('ui:select_material')}
        value={currentChoice || referenceMaterial ? selectedId : ''}
        {...(!hasEditor && { open: materialSelectOpen, onOpen: () => setMaterialSelectOpen(true), onClose: () => setMaterialSelectOpen(false) })}
        inputProps={{ 'aria-label': t('ui:current_material') }} SelectDisplayProps={{ 'aria-description': materialSwitchReason }}
        disabled={busy || !choices.length || !onSelectMaterial} onChange={event => {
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
      {scheme && scheme.pending.length > 0 && <Chip size="small" color="warning"
        label={t('collab:scheme.pending', { count: scheme.pending.length })}
        disabled={busy} onClick={() => setProjectSection('process')} />}
      {scheme && scheme.kept?.length > 0 && <Chip size="small"
        label={t('collab:scheme.keptChip', { count: scheme.kept.length })}
        disabled={busy} onClick={() => setProjectSection('process')} />}
    </div>;
  return <div className="app-container workbench-native">
    <WorkbenchWorkspaceLayout
    documentKind={documentKind} focusRequest={contextPanel.focus}
    navigation={!hasEditor && materialPicker}
    notices={<AppAlerts reducerName="workbenchView" removeAlert={removeAlert} />}
    materials={project && projectSection === 'process' && <section className="workbench-diagram" aria-label={t('ui:materials_and_process_graph')} {...{ inert: busy ? '' : undefined }}>
      <div className="workbench-graph-viewport"><CloningHistory locateSourceId={graphSourceId} onLocated={onGraphLocated} /></div>
    </section>}
    sequence={inspecting && <section className="workbench-sequence-document" aria-label={t('ui:sequence_editor')}>

      {!project && draftControls}
      {hasEditor ? <div className="main-sequence-editor" aria-busy={busy}><WorkbenchRegionErrorBoundary key={canvasIdentity} name={t("ui:sequence_editor")}><SequenceTab renderNavigation={materialPicker ? () => materialPicker : undefined} tabReading={activeView?.tabReading} editorToolbarHost={commands} readOnly={readOnly} sequenceTools={sequenceTools} displayToolbar={displayToolbar} /></WorkbenchRegionErrorBoundary></div> : <div className="workbench-empty"><Typography>{t(choices.length ? 'ui:project_sequence_empty.choose' : 'ui:project_sequence_empty.noMaterials')}</Typography>
        {choices.length > 0 && <Button variant="contained" disabled={busy} onClick={() => setMaterialSelectOpen(true)}>{t('ui:project_sequence_empty.select')}</Button>}
        <Button variant={choices.length ? 'text' : 'contained'} disabled={busy} onClick={() => setProjectSection('process')}>{t(choices.length ? 'ui:project_sequence_empty.openGraph' : 'ui:project_sequence_empty.addFirst')}</Button>
      </div>}
    </section>}
    secondary={project && !['sequence', 'process'].includes(projectSection) && <>
      {projectSection === 'primers' && <PrimerList />}
      {projectSection === 'description' && <DescriptionEditor key={documentOwner.key} readOnlyReason={draftControls ? t('collab:shared.resolveDraft')
        : documentOwner.c.getState().preview?.status === 'ready' ? t('ui:project_description_review_pending') : undefined} />}
      {settingsPanel}
    </>}
    contextNavigation={contextNavigation} designContext={designContext} resultsContext={resultsContext} toolsContext={toolsContext} contextView={contextView}
  /></div>;
}

export default React.memo(WorkbenchWorkspace);
