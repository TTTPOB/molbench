import { useTranslation, errorDisplayMessage } from '@molbench/i18n';
import React from 'react';
import { digestFragmentSelection } from '@molbench/core/editor/fragmentSelection';
import { cutsiteCounts } from '@molbench/core/editor/cutsites';
import { useSequenceAnalysis } from '../editor/SequenceAnalysisContext';
import { defaultEnzymeDisplayFilter, selectEnzymeNames } from '@molbench/utils/enzymeDisplayFilter';
import { useEnzymeGroups } from '@molbench/utils/enzymeGroups';
import { copyElementImage } from '@molbench/utils/copyElementImage';
import DigestPanel from '../editor/DigestPanel';
import EditorStatusBar from '../editor/EditorStatusBar';
import { fragmentGeometry } from '@molbench/protocol/fragmentSelection';
import { splitSpan } from '@molbench/protocol/coordinates';
import { usePrimerDetailsEndpoints } from './primers/primer_details/usePrimerDetailsEndpoints';
import { useEditorContextMenu } from '../editor/EditorContextMenu';
import { useWorkbenchView } from './WorkbenchViewContext';
import type { EditorEditRequest, EditorSource, DocumentViewState } from '@molbench/core/editor/viewTypes';
import type { EditorShellProps } from '../editor/EditorShell';
import type { EditorViewPanel } from '../config/sequenceViewPanels';
import type { EditorContextSource } from '../editor/EditorContextMenu';
import type { PhysicalPrimersPanelProps } from './primers/PrimerDisplayContext';
import PrimerDisplayContext, { primerPaintMatchesTemplate } from './primers/PrimerDisplayContext';
import { primerPaintToOve } from './primers/primerBindingProjection';
import { mainEditorPanels, activateSequencePanel, activeSequencePanel, closeSequencePanel, closeSequencePane, splitSequencePanel, collapseSequencePanels,
  toggleSequencePanelFullscreen, openSequencePanel } from '../config/sequenceViewPanels';
import EditorPanelLabel from '../editor/EditorPanelLabel';
import EditorToolbar from '../editor/EditorToolbar';
import MainVisibilityControls from '../editor/controls/MainVisibilityControls';
import { MAIN_CHAR_WIDTH } from '../editor/row/mainRowMetrics';
import EditorShell from '../editor/EditorShell';
import EditorPaneTabs from '../editor/EditorPaneTabs';
import { Alert, Button, Checkbox, FormControlLabel, Tooltip } from '@mui/material';
import SequencePrintDialog from './printing/SequencePrintDialog';
import SequenceTextPreview from '../editor/properties/SequenceTextPreview';
import SequenceGeneralProperties from '../editor/properties/SequenceGeneralProperties';
import PropertiesPane from '../editor/properties/PropertiesPane';
import CutsiteProperties from '../editor/properties/CutsiteProperties';
import CutsiteFilterControl from '../editor/controls/CutsiteFilterControl';
import AuthoredAnnotationProperties from '../editor/properties/AuthoredAnnotationProperties';
import type { PropertyTableReadingState } from '../editor/properties/PropertyTable';
import TranslationProperties from '../editor/properties/TranslationProperties';
import OrfProperties from '../editor/properties/OrfProperties';
import EditSequenceNameDialog from './EditSequenceNameDialog';
import { DisplayMapView } from './SequenceDisplayPanel';
import CanonicalMainRow from '../editor/row/CanonicalMainRow';
import { MainSelectionActions } from '../editor/row/SelectionToolbar';
import CanonicalFindBar from '../editor/CanonicalFindBar';
import { defaultFindState } from '@molbench/core/editor/viewTypes';
import SequencingAlignmentPanel, { useSequencingReading, type SequencingReading } from './verification/SequencingAlignmentPanel';
import useAnnotatedCopy from '../hooks/useAnnotatedCopy';

type PropertyReading = { features: PropertyTableReadingState; primers: PropertyTableReadingState };
export type TabReading = { properties?: PropertyReading; sequencing: SequencingReading };

export interface MainSequenceEditorProps {
  tabReading?: TabReading;
  renderNavigation?: (split: boolean) => React.ReactNode;
  editorToolbarHost?: EditorShellProps['toolbarPortalTarget'];
  height?: EditorShellProps['height'];
  readOnly?: boolean;
  sequenceTools?: React.ReactElement | null;
  displayToolbar?: React.ReactElement | null;
}

type CanonicalSourceProps = Pick<EditorSource, 'molecule' | 'sequenceId'> & { readOnly: boolean };
type MainDigestProps = Omit<React.ComponentProps<typeof DigestPanel>, 'selectedSpan' | 'onFragmentContextMenu'>;
const noSites: Parameters<typeof cutsiteCounts>[0] = [];

function useMainSelection() {
  const { getDocumentViewState, getEditorSelection } = useWorkbenchView();
  const documentViewState = getDocumentViewState();
  const subscribe = React.useCallback((listener: Parameters<DocumentViewState["subscribe"]>[0]) => documentViewState?.subscribe(listener) ?? (() => {}), [documentViewState]);
  return React.useSyncExternalStore(subscribe, getEditorSelection, getEditorSelection);
}

// The native shell owns tab chrome; the canonical row measures only its content box.
function CanonicalSequencePanel({ id, tabHeight = 0, canonicalRowReadOnly, displayToolbar, baseSpacing }: Pick<React.ComponentProps<typeof CanonicalMainRow>, 'displayToolbar' | 'baseSpacing'> & { id: string; tabHeight?: number; canonicalRowReadOnly: boolean }) {
  return <div style={{ height: 'calc(100% - ' + tabHeight + 'px)', minHeight: 0, minWidth: 0 }}>
    <CanonicalMainRow paneId={id} readOnly={canonicalRowReadOnly} displayToolbar={displayToolbar} baseSpacing={baseSpacing} />
  </div>;
}
function CanonicalDigestPanel({ digestPanelProps, digestMenuSource, tabHeight = 0 }: { digestPanelProps: MainDigestProps | null; digestMenuSource: EditorContextSource | null; tabHeight?: number }) {
  const { getEditorSelection } = useWorkbenchView();
  const selection = useMainSelection();
  const selectedSpan = selection?.sequenceId === digestMenuSource?.sequenceId ? selection?.fragment&&digestMenuSource
    ? fragmentGeometry(selection.fragment,{length:digestMenuSource.molecule.sequence.length,circular:!!digestMenuSource.molecule.circular}).watson : selection?.location?.parts[0]?.span : null;
  const menu = useEditorContextMenu(() => {
    if (!digestMenuSource) throw new Error('Digest fragment menu requires its material source');
    return { ...digestMenuSource, selection: getEditorSelection() };
  });
  return digestPanelProps ? <div style={{ height: 'calc(100% - ' + tabHeight + 'px)', minHeight: 0 }}>
    <DigestPanel {...digestPanelProps} selectedSpan={selectedSpan} onFragmentContextMenu={(fragment, event) => {
      event.preventDefault(); menu.open({ hit: null, boundary: { position: fragment.span.start }, clientX: event.clientX, clientY: event.clientY });
    }} />{menu.element}
  </div> : null;
}

function CanonicalStatusBar({ molecule, sequenceId, readOnly }: CanonicalSourceProps) {
  const selection = useMainSelection();
  const { t } = useTranslation();
  const { getEditorSelection, getContinuingEditorInput } = useWorkbenchView();
  const { getPrimerDetails, globalPrimerSettings } = usePrimerDetailsEndpoints();
  const menu = useEditorContextMenu(() => ({ molecule, sequenceId, selection: getEditorSelection(), readOnly }));
  const context = { length: molecule.sequence.length, circular: !!molecule.circular };
  const currentSelection = selection?.sequenceId === sequenceId ? selection : null;
  const span = currentSelection?.location?.parts[0]?.span;
  const bases = span ? splitSpan(span, context).map(part => molecule.sequence.slice(part.start, part.end)).join('') : '';
  // Omitted project settings intentionally use primer_details' declared default conditions.
  const conditionsKey = JSON.stringify({ settings: globalPrimerSettings });
  const calculateTm = React.useCallback(async (selectedBases: string) => {
    const result = await getPrimerDetails(selectedBases);
    return result.melting_temperature_status === 'calculated' && Number.isFinite(result.melting_temperature) ? result.melting_temperature : null;
  }, [getPrimerDetails]);
  return <><EditorStatusBar context={context} selection={currentSelection} readOnly={readOnly && !getContinuingEditorInput(sequenceId)} bases={bases}
    conditionsKey={conditionsKey} calculateTm={calculateTm} onInverse={menu.selectInverse}
    inverseDisabledReason={context.length && !menu.canSelectInverse ? t('ui:editorStatus.inverseUnsupported') : undefined} />{menu.element}</>;
}

function CanonicalGeneralProperties({ molecule, sequenceId, readOnly }: CanonicalSourceProps) {
  const { getRecordEditorEdit } = useWorkbenchView();
  const recordEditorEdit = getRecordEditorEdit();
  const [renaming, setRenaming] = React.useState(false);
  const change = (event: EditorEditRequest["events"][number]) => {
    if (!recordEditorEdit) throw new Error('Editable Main properties require an edit port');
    return recordEditorEdit({ targetId: sequenceId, baseSequenceData: molecule, events: [event] });
  };
  return <>
    <SequenceGeneralProperties molecule={molecule} readOnly={readOnly || !recordEditorEdit} onRename={() => setRenaming(true)}
      onDescriptionChange={async description => change({ kind: 'properties', description })}
      onTopologyChange={async circular => change({ kind: 'topology', circular })} />
    {renaming && <EditSequenceNameDialog currentName={molecule.name ?? ''} onRename={async name => change({ kind: 'properties', name })} dialogOpen setDialogOpen={setRenaming} />}
  </>;
}

function PhysicalPrimersPanel({ physicalPrimersComponent: Panel, physicalPrimerDocumentKey, ...props }: PhysicalPrimersPanelProps & { physicalPrimersComponent?: React.ComponentType<PhysicalPrimersPanelProps>; physicalPrimerDocumentKey?: string }) {
  return Panel ? <Panel key={physicalPrimerDocumentKey} {...props} /> : null;
}

function MainSequenceEditor({ editorToolbarHost, renderNavigation, height = 800, readOnly = false, sequenceTools, displayToolbar, tabReading }: MainSequenceEditorProps) {
  const { MainSequenceAnalysisProvider } = useWorkbenchView();
  return <MainSequenceAnalysisProvider><MainEditorFrame {...{ editorToolbarHost, renderNavigation, height, readOnly, sequenceTools, displayToolbar, tabReading }} /></MainSequenceAnalysisProvider>;
}

function MainEditorFrame({ editorToolbarHost, renderNavigation, height, readOnly, sequenceTools, displayToolbar, tabReading }: MainSequenceEditorProps & { readOnly: boolean }) {
  const { t } = useTranslation('ui');
  const [fragmentNotice,setFragmentNotice]=React.useState(false);
  const { getCurrentEditorSource, getEditorSelection, onCanonicalSelectionChange, getDocumentViewState, requestDecision, getRecordEditorInput, onEditorUndo, onEditorRedo, canEditorUndo, canEditorRedo } = useWorkbenchView();
  const documentViewState = getDocumentViewState();
  const canEdit = !!getRecordEditorInput();

  const editorName = 'mainEditor';
  const paint = React.useContext(PrimerDisplayContext);
  const mainAnalysis = useSequenceAnalysis();
  const enzymeGroups = useEnzymeGroups();
  const subscribeView = React.useCallback((listener: Parameters<DocumentViewState["subscribe"]>[0]) => documentViewState?.subscribe(listener) ?? (() => {}), [documentViewState]);
  const readPanels = React.useCallback(() => documentViewState?.read('display').panelsShown ?? mainEditorPanels, [documentViewState]);
  const readFocus = React.useCallback(() => documentViewState?.read('focus'), [documentViewState]);
  const panelsShown = React.useSyncExternalStore(subscribeView, readPanels, readPanels);
  const focus = React.useSyncExternalStore(subscribeView, readFocus, readFocus);
  const readPropertyTab = React.useCallback(() => documentViewState?.read('propertiesTool')?.tabId, [documentViewState]);
  const propertyTab = React.useSyncExternalStore(subscribeView, readPropertyTab, readPropertyTab);
  React.useLayoutEffect(() => {
    if (!paint?.physicalPrimersPanel || !panelsShown?.length || !documentViewState) return;
    const name = t('ui:primers');
    const existing = panelsShown.flat().find(panel => panel.id === 'physicalPrimers');
    if (existing?.name === name) return;
    documentViewState.write('display', { panelsShown: panelsShown.map((group, index) => existing
      ? group.map(panel => panel.id === 'physicalPrimers' ? { ...panel, name } : panel)
      : index === 0 ? [...group, { id: 'physicalPrimers', name }] : group) }, 'projection');
  }, [paint?.physicalPrimersPanel, panelsShown, documentViewState, t]);
  const sequencingReading = useSequencingReading(tabReading?.sequencing);
  const currentSource = mainAnalysis.phase === 'ready' ? mainAnalysis.source : null;
  const previewMolecule = currentSource?.molecule;
  // UI callbacks and panel state do not change the native primer geometry.
  const projections = mainAnalysis.phase === 'ready' ? mainAnalysis.analysis.primerDisplayProjection : undefined;
  const sequence = previewMolecule?.sequence, circular = !!previewMolecule?.circular;
  const primerDisplayProjection = React.useMemo(() => typeof sequence === "string"
    ? primerPaintToOve(projections, { sequence, circular }) : undefined, [projections, sequence, circular]);
  // Main row display is workbench view state; consumers without it keep OVE's defaults.
  const { minBasesPerRow, maxBasesPerRow, rowFontSize } = paint || {};
  const topDivRef = React.useRef<HTMLDivElement>(null);
  const openFind = () => {
    if (!documentViewState) return;
    documentViewState.write('findTool', { ...(documentViewState.read('findTool') ?? defaultFindState), isOpen: true, focusInput: true }, 'user');
  };
  useAnnotatedCopy(() => {
    const source = getCurrentEditorSource();
    const selection = getEditorSelection();
    const copyOptions = documentViewState?.read('display').copyOptions;
    return source
      ? { molecule: source.molecule, span: selection?.sequenceId === source.sequenceId ? selection.location?.parts[0]?.span : null, fragment: selection?.sequenceId === source.sequenceId ? selection.fragment : undefined, copyOptions }
      : { molecule: undefined, span: null, copyOptions };
  }, { keyboard: true });
  const digestActive = panelsShown?.some(group => group.some(panel => panel.active && (panel.type || panel.id) === 'digestTool'));
  const requestAnalysis = mainAnalysis.phase === 'ready' ? mainAnalysis.requestAnalysis : null;
  React.useEffect(() => { if (digestActive) requestAnalysis?.('cutsites'); }, [digestActive, requestAnalysis]);
  const digestMolecule = digestActive && previewMolecule && mainAnalysis.phase === 'ready' && mainAnalysis.source.sequenceId === currentSource.sequenceId ? mainAnalysis.source.molecule : null;
  const digestFacts = mainAnalysis.phase === 'ready' ? mainAnalysis.cutsites : null;
  const digestCatalog = mainAnalysis.phase === 'ready' ? mainAnalysis.catalog : null;
  const digestSites = digestFacts?.phase === 'ready' ? digestFacts.value : noSites;
  const digestPhase = digestFacts?.phase === 'ready' ? 'ready' : digestFacts?.phase === 'error' ? 'error' : 'loading';
  const digestCounts = React.useMemo(() => cutsiteCounts(digestSites), [digestSites]);
  const digestDisplay = documentViewState?.read('display');
  const digestFilter = digestDisplay?.restrictionEnzymes?.enzymeDisplayFilter ?? defaultEnzymeDisplayFilter;
  const digestNames = React.useMemo(() => digestCatalog ? selectEnzymeNames(digestCatalog.byName, digestCounts, digestFilter, enzymeGroups) : [], [digestCatalog, digestCounts, digestFilter, enzymeGroups]);
  const selectDigestLocation = (sequenceId: EditorSource["sequenceId"], location: NonNullable<Parameters<typeof onCanonicalSelectionChange>[0]>["location"]) => onCanonicalSelectionChange({ sequenceId, location, boundary: null }, 'user');
  const digestPanelProps: MainDigestProps | null = digestMolecule && digestCatalog && currentSource && documentViewState ? {
    sites: digestSites, catalog: digestCatalog, phase: digestPhase,
    error: digestFacts?.phase === 'error' ? errorDisplayMessage(digestFacts.error) : undefined,
    retry: digestFacts?.phase === 'error' ? digestFacts.retry : () => requestAnalysis?.('cutsites'),
    filter: digestFilter, countsByName: digestCounts, visibleNames: digestNames,
    context: { length: digestMolecule.sequence.length, circular: !!digestMolecule.circular },
    onFilterChange: enzymeDisplayFilter => documentViewState.write('display', { restrictionEnzymes: { enzymeDisplayFilter } }, 'user'),
    partial: !!digestDisplay?.digestTool?.computePartialDigest,
    onPartialChange: computePartialDigest => documentViewState.write('display', { digestTool: { ...digestDisplay?.digestTool, computePartialDigest } }, 'user'),
    onSelectFragment: fragment => {
      const selection=digestFragmentSelection(currentSource.sequenceId,fragment,digestMolecule);
      if(selection){setFragmentNotice(false);onCanonicalSelectionChange(selection,'user');}
      else {selectDigestLocation(currentSource.sequenceId,{operator:'join',parts:[{span:fragment.span,strand:1}]});setFragmentNotice(true);}
    },
    onSelectSite: (site, boundary) => boundary ? onCanonicalSelectionChange({ sequenceId: currentSource.sequenceId, location: null, boundary }, 'user') : selectDigestLocation(currentSource.sequenceId, site.recognition),
    onCopyGel: copyElementImage, requestDecision,
  } : null;
  const selectedCutsiteId = focus?.items.find(item => item.sequenceId === currentSource?.sequenceId && item.collection === null)?.id;
  const cutsiteProperties: React.ComponentProps<typeof CutsiteProperties> | null = currentSource && documentViewState ? {
    filter: digestFilter, requestDecision,
    preferredEnzymes: digestDisplay?.preferredEnzymes,
    onPreferredEnzymesChange: preferredEnzymes => documentViewState.write('display', { preferredEnzymes }, 'user'),
    onFilterChange: enzymeDisplayFilter => documentViewState.write('display', { annotationVisibility: { cutsites: true, cutsitesInSequence: true }, restrictionEnzymes: { enzymeDisplayFilter } }, 'user'),
    selectedSiteId: typeof selectedCutsiteId === 'string' ? selectedCutsiteId : undefined,
    onSelectSite: (site, boundary) => documentViewState.focusAnnotation({ sequenceId: currentSource.sequenceId, collection: null, id: site.annotation.id },
      { selection: { sequenceId: currentSource.sequenceId, location: boundary ? null : site.recognition, boundary } }),
    onOpenDigest: () => documentViewState.write('display', { panelsShown: openSequencePanel(panelsShown, { id: 'digestTool', active: true, canClose: true }) }, 'user'),
  } : null;
  const tabPropertyReading = tabReading?.properties;
  const propertySequenceId = currentSource?.sequenceId;
  const propertyReading = React.useMemo<PropertyReading | undefined>(() => (
    tabPropertyReading ?? (documentViewState && propertySequenceId != null ? { features: {}, primers: {} } : undefined)
  ), [tabPropertyReading, documentViewState, propertySequenceId]);
  // Follow the visible category across pane moves, never revive checks from a previous visit.
  const propertiesVisible = panelsShown.some(group => group.some(panel => panel.id === 'properties' && panel.active));
  const propertyChecks = React.useMemo(() => propertiesVisible && propertyReading && (propertyTab === 'features' || propertyTab === 'primers') ? {} : undefined, [propertyReading, propertyTab, propertiesVisible]);
  const propertyTabs = [
    ...(currentSource ? [
      { id: 'general', title: t('ove:general'), content: <CanonicalGeneralProperties molecule={currentSource.molecule} sequenceId={currentSource.sequenceId} readOnly={readOnly} /> },
      { id: 'features', title: t('ove:features'), content: <AuthoredAnnotationProperties key={documentViewState?.documentKey} collection="features" readOnly={readOnly} readingState={propertyReading?.features} checks={propertyChecks} /> },
      ...(!currentSource.molecule.isProtein ? [
        { id: 'primers', title: t('ui:primerAnnotations'), content: <AuthoredAnnotationProperties key={documentViewState?.documentKey} collection="primers" readOnly={readOnly} readingState={propertyReading?.primers} checks={propertyChecks} /> },
        { id: 'translations', title: t('ove:translations'), content: <TranslationProperties readOnly={readOnly} /> },
      ] : []),
    ] : []),
    ...(cutsiteProperties && currentSource && !currentSource.molecule.isProtein ? [{ id: 'cutsites', title: t('ove:cutSites'), content: <CutsiteProperties {...cutsiteProperties} /> }] : []),
    ...(!previewMolecule?.isProtein ? [{ id: 'orfs', title: t('ove:annotationTypes.orfs'), content: <OrfProperties /> }] : []),
    ...(currentSource ? [{ id: 'sequenceText', title: t('ui:sequenceText.tab'), content: <SequenceTextPreview molecule={currentSource.molecule} /> }] : []),
  ];
  const digestMenuSource = digestMolecule && currentSource ? { molecule: digestMolecule, sequenceId: currentSource.sequenceId, copyOptions: digestDisplay?.copyOptions, readOnly: readOnly || !canEdit } : null;

  const writePanels = (panels: readonly (readonly EditorViewPanel[])[]) => {
    if (!documentViewState) return;
    return documentViewState.write('display', { panelsShown: panels.filter(group => group.length) }, 'user');
  };
  const activatePanel = (id: string) => writePanels(activateSequencePanel(panelsShown, id));
  const closePanel = (id: string) => writePanels(closeSequencePanel(panelsShown, id));
  const splitPanel = (id: string) => writePanels(splitSequencePanel(panelsShown, id));
  const collapsePanel = (id: string) => writePanels(collapseSequencePanels(panelsShown, id));
  const markActivePanel = (id: string) => { if (activeSequencePanel(panelsShown)?.id !== id) activatePanel(id); };
  const fullscreenPanel = (id: string) => writePanels(toggleSequencePanelFullscreen(panelsShown, id));
  const split = panelsShown.length > 1;
  const activePanel = activeSequencePanel(panelsShown);
  const renderTabs: EditorShellProps["renderTabs"] = (group, index) => <EditorPaneTabs panels={group} group={index} split={split}
    navigation={index === (fullscreenGroup >= 0 ? fullscreenGroup : panelsShown.length - 1) && renderNavigation?.(split)}
    focused={group.some(panel => panel === activePanel)}
    renderLabel={panel => <EditorPanelLabel id={panel.id} name={panel.name} fallback={panel.name || panel.id} />}
    onActivate={activatePanel} onClose={closePanel} onSplit={splitPanel} onCollapse={collapsePanel} onClosePane={() => writePanels(closeSequencePane(panelsShown, index))} onFullscreen={fullscreenPanel} />;
  const moveTab: EditorShellProps["onMoveTab"] = result => {
    const destination = result.destination;
    if (!destination) return;
    const sourceIndex = Number(result.source.droppableId.replace('editor-tabs-', ''));
    const destinationIndex = Number(destination.droppableId.replace('editor-tabs-', ''));
    const moving = panelsShown[sourceIndex][result.source.index];
    let next;
    if (sourceIndex === destinationIndex) {
      next = panelsShown.map((group, index) => {
        if (index !== sourceIndex) return group;
        const ordered = [...group];
        const [panel] = ordered.splice(result.source.index, 1); ordered.splice(destination.index, 0, panel);
        return ordered;
      });
    } else {
      next = [...panelsShown, ...(destinationIndex === panelsShown.length ? [[]] : [])].map((group, index) => {
        if (index === sourceIndex) return group.filter((_, position) => position !== result.source.index)
          .map((panel, position) => ({ ...panel, ...(moving.active && position === 0 ? { active: true } : {}) }));
        if (index !== destinationIndex) return group;
        const target = [...group];
        target.splice(destination.index, 0, moving); return target;
      });
    }
    writePanels(activateSequencePanel(next, moving.id));
  };
  const rail = displayToolbar && React.cloneElement(displayToolbar, {
    filterControl: cutsiteProperties && digestCatalog && currentSource && <CutsiteFilterControl {...cutsiteProperties} compact catalog={digestCatalog} phase={digestPhase}
      error={digestFacts?.phase === 'error' ? errorDisplayMessage(digestFacts.error) : undefined}
      retry={digestFacts?.phase === 'error' ? digestFacts.retry : () => requestAnalysis?.('cutsites')}
      sequenceDisplayOptions={mainAnalysis.phase === 'ready' && <Tooltip title={!mainAnalysis.rowDisplay.cutsites ? t('editorControls:enableLayerFirst', { layer: t('collab:sequenceDisplay.cutsites') }) : ''}><span>
        <FormControlLabel label={t('editorControls:cutsitesInSequence')} control={<Checkbox size="small" checked={mainAnalysis.rowDisplay.cutsitesInSequence !== false} disabled={!mainAnalysis.rowDisplay.cutsites}
          onChange={(_, cutsitesInSequence) => documentViewState?.write('display', { annotationVisibility: { cutsitesInSequence } }, 'user')} />} />
      </span></Tooltip>}
      onRequest={() => requestAnalysis?.('cutsites')} countsByName={digestCounts} visibleNames={digestNames} groups={enzymeGroups}
      sites={digestSites} coordinateContext={{ length: currentSource.molecule.sequence.length, circular: !!currentSource.molecule.circular }} />,
    displaySettings: <MainVisibilityControls readOnly={readOnly || !canEdit} />,
  });
  const renderPanel: EditorShellProps["renderPanel"] = panel => {
    switch (panel.type || panel.id) {
      case 'sequence': return <CanonicalSequencePanel id={panel.id} canonicalRowReadOnly={readOnly || !canEdit} displayToolbar={rail} baseSpacing={mainAnalysis.phase === 'ready' && typeof mainAnalysis.display.charWidth === 'number' ? mainAnalysis.display.charWidth : MAIN_CHAR_WIDTH} />;
      case 'map': return <DisplayMapView {...panel} readOnly={readOnly || !canEdit} editorName={editorName} displayToolbar={rail} primerDisplayProjection={primerDisplayProjection} minBasesPerRow={minBasesPerRow} maxBasesPerRow={maxBasesPerRow} rowFontSize={rowFontSize} />;
      case 'properties': return <PropertiesPane tabs={propertyTabs} selectedId={propertyTab} onSelect={id => {
        if (!documentViewState) return;
        documentViewState.write('propertiesTool', { ...documentViewState.read('propertiesTool'), tabId: id }, 'user');
      }} />;
      case 'sequencing': return <SequencingAlignmentPanel reading={sequencingReading} />;
      case 'digestTool': return <CanonicalDigestPanel digestPanelProps={digestPanelProps} digestMenuSource={digestMenuSource} />;
      case 'physicalPrimers': return paint?.physicalPrimersPanel ? <PhysicalPrimersPanel editorName={editorName} readOnly={readOnly} physicalPrimersComponent={paint.physicalPrimersPanel} physicalPrimerDocumentKey={paint.physicalPrimerDocumentKey} physicalPrimerVisibility={paint.physicalPrimerVisibility} dnaName={paint.documentName} onDeleteAnnotations={paint.onDeleteAnnotations} /> : <div>{t('ove:noPanel')}</div>;
      default: return <div>{t('ove:noPanel')}</div>;
    }
  };
  const fullscreenGroup = panelsShown.findIndex(group => group.some(panel => panel.fullScreen));
  const recoverDrawingPanel = () => {
    const visibleGroups = fullscreenGroup < 0 ? panelsShown : [panelsShown[fullscreenGroup]];
    const drawing = activeSequencePanel(visibleGroups.map(group => group.filter(panel => {
      const type = panel.type || panel.id;
      return type === 'sequence' || type === 'map';
    })));
    if (drawing) return drawing.id;
    writePanels(openSequencePanel(panelsShown, { id: 'sequence' }));
    return 'sequence';
  };
  const annotationDialogs = useEditorContextMenu(() => {
    const source = getCurrentEditorSource();
    if (!source) throw new Error(t('collab:sequenceToolCommands.synchronizing'));
    return { ...source, selection: documentViewState?.read('selection'), readOnly: readOnly || !canEdit };
  });
  const [printOpen, setPrintOpen] = React.useState(false);
  const toolbar = <EditorToolbar
    tabs={(!editorToolbarHost || fullscreenGroup >= 0) && !split && sequenceTools && <div className="ve-toolbar-view-tabs">{renderTabs(panelsShown[0] ?? [], 0)}</div>}
    commands={sequenceTools && React.cloneElement(sequenceTools, { readOnly: readOnly || !canEdit, onFind: openFind, panelsShown,
      onPanelsChange: (panels: readonly (readonly EditorViewPanel[])[]) => documentViewState?.write('display', { panelsShown: panels }, 'user'),
      onNewFeature: () => annotationDialogs.createAnnotation('features'), onNewPrimer: () => annotationDialogs.createAnnotation('primers'),
      onPrint: () => setPrintOpen(true) })}
    controls={null}
    history={(!editorToolbarHost || fullscreenGroup >= 0) ? { onUndo: onEditorUndo, onRedo: onEditorRedo, canUndo: canEditorUndo(), canRedo: canEditorRedo() } : undefined}
    />;
  const notices = paint && primerPaintMatchesTemplate(paint, currentSource?.sequenceId, previewMolecule) && paint.query && <Alert severity="info" action={<Button size="small" onClick={paint.clearQuery}>{t('ui:clear_temporary_query')}</Button>}>
    {t('ui:temporary_primer_query', { name: paint.query.name, count: paint.query.count })
      + (paint.query.hiddenCount > 0 ? t('ui:hidden_primer_sites', { count: paint.query.hiddenCount, tm: paint.minimumDisplayedTm ?? 40 }) : '')
      + (paint.query.failures > 0 ? t('ui:unavailable_primer_results', { count: paint.query.failures }) : '')}
  </Alert>;
  return <MainSelectionActions rootRef={topDivRef} recoverDrawingPanel={recoverDrawingPanel} readOnly={readOnly || !canEdit}>
    <EditorShell editorName={editorName} height={height} containerRef={topDivRef} panels={panelsShown} compactTabs={!!sequenceTools && (!editorToolbarHost || fullscreenGroup >= 0)} selectionDock
      toolbar={toolbar} toolbarPortalTarget={editorToolbarHost} notices={<>{fragmentNotice&&<Alert severity="warning" onClose={()=>setFragmentNotice(false)}>{t('ove:fragmentSelectionUnavailable')}</Alert>}{notices}</>} renderTabs={renderTabs} renderPanel={renderPanel}
      onActivatePanel={markActivePanel} onMoveTab={moveTab} onResize={fractions => writePanels(panelsShown.map((group, index) => group.map(panel => ({ ...panel, flex: fractions[index] }))))}
      splitterLabel={t('ui:editorShell.resizePane')}
      footer={<><CanonicalFindBar />{currentSource && typeof currentSource.molecule.sequence === 'string' && <CanonicalStatusBar molecule={currentSource.molecule} sequenceId={currentSource.sequenceId} readOnly={readOnly || !canEdit} />}</>} />
    {annotationDialogs.element}
    {printOpen && <SequencePrintDialog editorName={editorName} hideModal={() => setPrintOpen(false)} />}
  </MainSelectionActions>;
}
export default React.memo(MainSequenceEditor);
