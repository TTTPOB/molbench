import React from 'react';
import { createEffectiveContent } from '@molbench/core/editor/effectiveContent';
import { createRowAnalysis } from '@molbench/core/editor/analysis';
import { createSearchAnalysis } from '@molbench/core/editor/search';
import { defaultFindState, type DocumentViewState, type DisplaySettings, type FindState } from '@molbench/core/editor/viewTypes';
import SequenceAnalysisContext, { type AnalysisDemand, type RequestedFacts, type SequenceAnalysis } from '@molbench/ui/editor/SequenceAnalysisContext';
import type { Analysis } from '@molbench/core/editor/types';
import { useSourceColoring } from '@molbench/ui/editor/sourceColoring';
import { useWorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import type { WorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
type DocumentSource = NonNullable<ReturnType<WorkbenchView['getCurrentEditorSource']>>;
import PrimerDisplayContext, { primerPaintMatchesTemplate } from '@molbench/ui/components/primers/PrimerDisplayContext';
import { useEnzymeCatalog } from "@molbench/ui/providers/EnzymeCatalogContext";
import { projectRowDisplay } from '@molbench/core/editor/display';

const unavailable: SequenceAnalysis = { phase: 'unavailable' };

/** The application supplies the effective draft source and the existing document owner, not a native drawing DTO. */
export default function MainSequenceAnalysisProvider({ children }: React.PropsWithChildren) {
  const { getDocumentViewState, getCurrentEditorSource, subscribeEditorSource } = useWorkbenchView();
  const currentOwner = getDocumentViewState();
  const subscribeOwner = React.useCallback((listener: () => void) => {
    const unsubscribeView = currentOwner?.subscribe(listener), unsubscribeSource = subscribeEditorSource(listener);
    return () => { unsubscribeView?.(); unsubscribeSource(); };
  }, [currentOwner, subscribeEditorSource]);
  const owner = React.useSyncExternalStore(subscribeOwner, getDocumentViewState, getDocumentViewState);
  return owner && getCurrentEditorSource
    ? <OwnedSequenceAnalysis owner={owner} getSource={getCurrentEditorSource} subscribeSource={subscribeEditorSource}>{children}</OwnedSequenceAnalysis>
    : <SequenceAnalysisContext.Provider value={unavailable}>{children}</SequenceAnalysisContext.Provider>;
}

function OwnedSequenceAnalysis({ owner, getSource, subscribeSource, children }: React.PropsWithChildren<{ owner: DocumentViewState; getSource: () => DocumentSource | null; subscribeSource: (listener: () => void) => () => void }>) {
  const subscribe = React.useCallback((listener: () => void) => {
    const unsubscribeView = owner.subscribe(listener), unsubscribeSource = subscribeSource(listener);
    return () => { unsubscribeView(); unsubscribeSource(); };
  }, [owner, subscribeSource]);
  const readInputs = React.useMemo(() => {
    let previous: { current: DocumentSource | null; display: DisplaySettings; find: FindState } | undefined;
    return () => {
      const current = getSource(), display = owner.read('display'), find = owner.read('findTool') ?? defaultFindState;
      if (!previous || previous.current?.sequenceId !== current?.sequenceId || previous.current?.molecule !== current?.molecule || previous.display !== display || previous.find !== find) previous = { current, display, find };
      return previous;
    };
  }, [owner, getSource]);
  const { current, display, find } = React.useSyncExternalStore(subscribe, readInputs, readInputs);
  const sequenceId = current?.sequenceId, molecule = current?.molecule;
  const source = React.useMemo<DocumentSource|null>(() => sequenceId === undefined || molecule === undefined ? null : { sequenceId, molecule }, [sequenceId, molecule]);
  const sourceColoring = useSourceColoring(source);
  const search=React.useMemo(()=>({searchText:find.searchText,dnaOrAA:find.dnaOrAA,ambiguousOrLiteral:find.ambiguousOrLiteral,mismatchesAllowed:find.mismatchesAllowed}),[find.searchText,find.dnaOrAA,find.ambiguousOrLiteral,find.mismatchesAllowed]);
  const paint = React.useContext(PrimerDisplayContext);
  const catalogState: ReturnType<typeof useEnzymeCatalog> & { error?: unknown } = useEnzymeCatalog();
  const [requested, setRequested] = React.useState({ cutsites: false, orfs: false });
  const requestAnalysis = React.useCallback((demand: AnalysisDemand) => setRequested(value => value[demand] ? value : { ...value, [demand]: true }), []);
  const { annotationVisibility, preferredEnzymes, annotationLabelVisibility, featureLengthsToHide,
    primerLengthsToHide, partLengthsToHide, uppercaseSequenceMapFont, aaColorType } = display;
  const rowDisplay = React.useMemo(() => projectRowDisplay({ annotationVisibility, preferredEnzymes, annotationLabelVisibility,
    featureLengthsToHide, primerLengthsToHide, partLengthsToHide, uppercaseSequenceMapFont, aaColorType }),
  [annotationVisibility, preferredEnzymes, annotationLabelVisibility, featureLengthsToHide,
    primerLengthsToHide, partLengthsToHide, uppercaseSequenceMapFont, aaColorType]);

  const cutsRequested = requested.cutsites || rowDisplay.cutsites === true;
  const orfsRequested = requested.orfs || rowDisplay.orfs === true || rowDisplay.orfTranslations === true;
  React.useEffect(() => {
    if (cutsRequested) requestAnalysis('cutsites');
    if (orfsRequested) requestAnalysis('orfs');
  }, [cutsRequested, orfsRequested, requestAnalysis]);
  const frameVisibility = display.frameTranslations;
  const frameKey = frameVisibility && typeof frameVisibility === 'object'
    ? Object.entries(frameVisibility).filter(([, active]) => active === true).map(([frame]) => Number(frame)).join(',') : '';
  const minimumSize = typeof display.minimumOrfSize === 'number' ? display.minimumOrfSize : 300;
  const additionalStartCodons = display.useAdditionalOrfStartCodons === true;
  const frames = React.useMemo(() => frameKey ? frameKey.split(',').map(Number) : [], [frameKey]);
  const orfSettings = React.useMemo(() => ({ minimumSize, additionalStartCodons }), [minimumSize, additionalStartCodons]);
  const settings = React.useMemo(() => ({ frames, orfs: orfsRequested ? orfSettings : undefined,
    catalog: cutsRequested && catalogState.phase === 'ready' ? catalogState.catalog.byName : undefined }),
  [frames, orfsRequested, orfSettings, cutsRequested, catalogState.phase, catalogState.catalog.byName]);
  const derive = React.useMemo(() => createEffectiveContent(), []), analyze = React.useMemo(() => createRowAnalysis(), []);
  const content = React.useMemo(() => molecule ? derive(molecule) : null, [derive, molecule]);
  // External-store DNA can advance before its parent publishes matching primer paint.
  const projections = primerPaintMatchesTemplate(paint, sequenceId, molecule) ? paint?.projections : undefined;
  const analysis = React.useMemo(() => content ? analyze(content, undefined, projections, settings) : null, [analyze, content, projections, settings]);
  const deriveSearch=React.useMemo(()=>createSearchAnalysis(),[]);
  const sequence=content?.sequence,circular=content?.circular,isProtein=content?.molecule.isProtein,proteinSequence=content?.molecule.proteinSequence;
  const searchInput=React.useMemo(()=>sequence===undefined||circular===undefined?null:{sequence,circular,isProtein,proteinSequence},[sequence,circular,isProtein,proteinSequence]);
  const searchFacts=React.useMemo(()=>searchInput?deriveSearch(searchInput,search):null,[deriveSearch,searchInput,search]);
  let value: SequenceAnalysis = unavailable;
  if (source && analysis && searchFacts) {
    const cutsites: RequestedFacts<Analysis['cutsites']> = !cutsRequested ? { phase: 'unrequested' }
      : catalogState.phase === 'ready' ? { phase: 'ready', value: analysis.cutsites }
      : catalogState.phase === 'error' ? { phase: 'error', error: catalogState.error, retry: catalogState.retry } : { phase: 'pending' };
    value = { phase: 'ready', source, analysis, display, rowDisplay, frames, orfSettings, find, search:searchFacts, catalog: catalogState.catalog, cutsites, sourceColoring,
      orfs: orfsRequested ? { phase: 'ready', value: analysis.orfs } : { phase: 'unrequested' }, requestAnalysis };
  }
  return <SequenceAnalysisContext.Provider value={value}>{children}</SequenceAnalysisContext.Provider>;
}
