import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { Alert, Snackbar, Typography } from '@mui/material';
import { useEnzymeGroups } from '@molbench/utils/enzymeGroups';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { activateAnnotation } from '../annotationHit';
import { primerDetails } from '@molbench/core/editor/primerPresentation';
import { projectRowDisplay } from '@molbench/core/editor/display';
import { useDocumentViewport, useEditorChanges, useEditorSourceView, useSelectionActions } from '../../components/WorkbenchViewContext';
import { useSequenceAnalysis, type SequenceAnalysis } from '../SequenceAnalysisContext.tsx';
import { projectMapAnalysis } from './mapAnalysis.ts';
import { AGENT_SELECTION_COLOR } from '@molbench/ui/editor/selectionPalette';
import { useEditorContextMenu } from '../EditorContextMenu.tsx';
import CircularMapCanvas, { MapAnnotationTooltip } from './CircularMapCanvas.tsx';
import type { MapDisplay } from './mapAnalysis.ts';

interface Props { readonly width: number; readonly height: number; readonly paneId?: string; readonly readOnly?: boolean }
const subscribeEmpty = () => () => {};
const empty = {};

/** Main map reads its real canonical source and the one document/pane view owner. */
export default function MainCircularMap(props: Props) {
  const state = useSequenceAnalysis();
  return state.phase === 'ready' ? <BoundMap {...props} state={state} /> : null;
}

function BoundMap({ state, width, height, paneId = 'circular', readOnly }: Props & { state: Extract<SequenceAnalysis, { phase: 'ready' }> }) {
  const { source, analysis, catalog } = state;
  const { t } = useTranslation();
  const [notice, setNotice] = useState('');
  const groups = useEnzymeGroups();
  const view = useDocumentViewport().getDocumentViewState();
  const { getAgentSelection, getCurrentEditorSource } = useEditorSourceView();
  const { onCanonicalSelectionChange, onMaterialSelectionFinished, onSelectionPendingChange } = useSelectionActions();
  const { onEditorUndo, onEditorRedo } = useEditorChanges();
  const display: MapDisplay = state.display;
  const { features = true, primers = true, parts = true, featureTypesToHide = empty } = display.annotationVisibility ?? {};
  const { featureLengthsToHide, primerLengthsToHide, partLengthsToHide } = display;
  const mapVisibility = useMemo(() => projectRowDisplay({
    annotationVisibility: { features, primers, parts, featureTypesToHide },
    featureLengthsToHide, primerLengthsToHide, partLengthsToHide,
  }), [features, primers, parts, featureTypesToHide, featureLengthsToHide, primerLengthsToHide, partLengthsToHide]);
  const enzymeFilter = display.restrictionEnzymes?.enzymeDisplayFilter;
  const mapAnalysis = useMemo(() => projectMapAnalysis(analysis, enzymeFilter, mapVisibility, catalog.byName, groups), [analysis, enzymeFilter, mapVisibility, catalog.byName, groups]);
  const read = useMemo(() => ({
    selection: () => view?.read('selection') ?? null,
    focus: () => view?.read('focus'),
    camera: () => view?.read('camera', paneId) ?? empty,
    navigation: () => view?.read('navigation'),
    agent: getAgentSelection,
  }), [view, paneId, getAgentSelection]);
  const subscribe = view?.subscribe ?? subscribeEmpty;
  const selection = useSyncExternalStore(subscribe, read.selection, read.selection);
  const focus = useSyncExternalStore(subscribe, read.focus, read.focus);
  const camera = useSyncExternalStore(subscribe, read.camera, read.camera);
  const navigation = useSyncExternalStore(subscribe, read.navigation, read.navigation);
  const agent = useSyncExternalStore(subscribe, read.agent, read.agent);
  const getNavigation = useCallback(() => navigation && view?.pendingNavigation(paneId) === navigation ? navigation : null, [view, paneId, navigation]);
  const navigationApplied = useCallback((requestId: number) => view?.consumeNavigation(paneId, requestId), [view, paneId]);
  const selectedIds = useMemo(() => Object.fromEntries((focus?.items ?? []).map(item => [String(item.collection) + ':' + item.id, true])), [focus]);
  const selectionOverlays = useMemo(() => agent ? [{ selection: agent, color: AGENT_SELECTION_COLOR,
    className: agent.boundary ? 'molbench-agent-caret' : 'molbench-agent-selection',
    title: t(agent.boundary ? 'collab:sessionViewport.agentCaret' : 'collab:sessionViewport.agentSelection') }] : [], [agent, t]);
  const menu = useEditorContextMenu(() => {
    const current = getCurrentEditorSource();
    const visible = current?.sequenceId === source.sequenceId ? current : source;
    return { ...visible, selection: view?.read('selection') ?? null,
      readOnly: !!readOnly, copyOptions: state.display.copyOptions, linkView: 'circular' };
  });
  return <>
    <CircularMapCanvas molecule={source.molecule} sequenceId={source.sequenceId} width={width} height={height}
      paneId={paneId} getNavigation={getNavigation} onNavigationApplied={navigationApplied} display={display} camera={camera} selection={selection} selectionOverlays={selectionOverlays} selectedIds={selectedIds}
      analysis={mapAnalysis} analyze={false} analysisLayers={[state.rowDisplay.cutsites ? state.cutsites : undefined, state.rowDisplay.orfs ? state.orfs : undefined]} showControls
      sourceColors={display.showSourceColors && state.sourceColoring.status === 'ready' ? state.sourceColoring.runs : undefined}
      onInteractionStart={() => view?.beginInteraction()}
      onFragmentUnavailable={() => setNotice(t('ove:fragmentSelectionUnavailable'))}
      onSelectionChange={onCanonicalSelectionChange}
      onHeldNavigate={value => view?.navigate(value, { edge: 'active', sourcePaneId: paneId, heldSourceViewKind: 'circular' })}
      onSelectionFinished={value => onMaterialSelectionFinished(source.sequenceId, value)}
      onSelectionPendingChange={onSelectionPendingChange}
      onCameraChange={(value, intent) => view?.write('camera', value, intent, paneId)}
      onCopySelection={menu.copy} onAnnotationEdit={menu.editAnnotation}
      onUndo={onEditorUndo} onRedo={onEditorRedo}
      onAnnotationActivate={(hit, additive) => {
        if (!view) return;
        if (!hit) { view.focusAnnotation(null); return; }
        const selectionError = hit.selectionError;
        if (selectionError) { setNotice(selectionError); return; }
        if (hit.selection) activateAnnotation(view, hit, { selection: hit.selection, previousFocus: additive ? focus : null });
      }}
      onDeleteFocused={readOnly ? undefined : deleteSequence => { view?.deleteFocusedAnnotations(deleteSequence).catch(error => setNotice(errorDisplayMessage(error))); }}
      onContextMenu={({ boundary, ...context }) => menu.open({ ...context, boundary: { position: boundary } })}
      renderTooltip={hit => {
        const details = hit.ref.collection === 'primers' ? primerDetails(hit.annotation, mapAnalysis.primers.find(primer => primer.annotation.id === hit.ref.id)?.paint) : null;
        return <MapAnnotationTooltip hit={hit}>
          {details && <><Typography variant="body2">{details.calculationStatus}</Typography>
            {details.threePrimeText && <Typography variant="body2">{details.threePrimeText}</Typography>}</>}
        </MapAnnotationTooltip>;
      }} />
    {menu.element}
    <Snackbar open={!!notice} autoHideDuration={6000} onClose={(_, reason) => { if (reason !== 'clickaway') setNotice(''); }}><Alert severity="warning" onClose={() => setNotice('')}>{notice}</Alert></Snackbar>
  </>;
}
