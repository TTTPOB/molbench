import { Alert, Snackbar } from '@mui/material';
import { activateAnnotation, annotationTarget } from './annotationHit';
import React from 'react';
import annotationSearchSelector, { searchableTypes, annotationNameMatches } from '@molbench/utils/annotationSearchSelector';
import { useDocumentViewport } from '../components/WorkbenchViewContext';
import { useSequenceAnalysis, type SequenceAnalysis } from './SequenceAnalysisContext';
import FindBar, { type AnnotationSearchMatch } from './controls/FindBar';
import { useEditorSelection } from './useEditorSelection';
import { useFindNavigation } from './useFindNavigation';
import { defaultFindState, type FindState, type ViewSelection } from '@molbench/core/editor/viewTypes';
import type { SearchHit } from '@molbench/core/sequenceSearch';

import { cutsiteCounts } from '@molbench/core/editor/cutsites';
import { useBackgroundTask } from '../background/index.ts';
import { createCutsiteClient } from './backgroundRows/cutsiteClient.ts';
import { defaultEnzymeDisplayFilter, selectEnzymeNames } from '@molbench/utils/enzymeDisplayFilter';
import { useEnzymeGroups } from '@molbench/utils/enzymeGroups';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { useEnzymeCatalog } from '../providers/EnzymeCatalogContext';

type ReadyAnalysis = Extract<SequenceAnalysis, { phase: 'ready' }>;

function ReadyFindBar({ frame, returnFocus }: { frame: ReadyAnalysis; returnFocus: () => void }) {
  const owner = useDocumentViewport().getDocumentViewState();
  const { source, find, search } = frame;
  const { t } = useTranslation();
  const groups = useEnzymeGroups();
  const catalogState = useEnzymeCatalog();
  const { isOpen, searchText, searchAllEnzymes } = find;
  const { sequence, circular } = frame.analysis.content;
  const canSearchEnzymes = !source.molecule.isProtein && !source.molecule.isOligo && !source.molecule.noSequence;
  const enzymeQuery = isOpen && canSearchEnzymes && (searchAllEnzymes || frame.rowDisplay.cutsites) ? searchText.toLowerCase() : '';
  const { catalog } = frame;
  const fullSites = frame.cutsites.phase === 'ready' ? frame.cutsites.value : null;
  const allNames = React.useMemo(() => searchAllEnzymes && enzymeQuery && catalogState.phase === 'ready'
    ? catalog.entries.filter(enzyme => annotationNameMatches(enzyme.name, enzymeQuery)).map(enzyme => enzyme.name.toLowerCase()) : [],
  [searchAllEnzymes, enzymeQuery, catalog, catalogState.phase]);
  const needsExtra = frame.cutsites.phase === 'unrequested' && allNames.length > 0;
  const extraInput = React.useMemo(() => needsExtra ? { sequence, circular, catalog: catalog.byName, names: allNames } : null,
    [needsExtra, sequence, circular, catalog.byName, allNames]);
  const extra = useBackgroundTask(createCutsiteClient, extraInput);
  const facts = needsExtra ? extra : frame.cutsites;
  const needsSites = !searchAllEnzymes || allNames.length > 0;
  const sites = needsSites && facts.phase === 'ready' ? facts.value : null;
  const enzymeFailure = needsSites && facts.phase === 'error' ? facts : null;
  const filter = frame.display.restrictionEnzymes?.enzymeDisplayFilter ?? defaultEnzymeDisplayFilter;
  const filterDisplayedSites = !!enzymeQuery && !!frame.rowDisplay.cutsites;
  const displayedNames = React.useMemo(() => new Set(filterDisplayedSites && fullSites
    ? selectEnzymeNames(catalog.byName, cutsiteCounts(fullSites), filter, groups) : []),
  [filterDisplayedSites, fullSites, catalog.byName, filter, groups]);
  const enzymeMatches = React.useMemo<AnnotationSearchMatch[]>(() => {
    if (!enzymeQuery || !sites) return [];
    const byName = new Map<string, AnnotationSearchMatch[]>();
    const matches: AnnotationSearchMatch[] = [];
    for (const { enzyme: { name }, annotation, recognition } of sites) {
      const key = name.toLowerCase();
      const outsideEnzymeGroup = !displayedNames.has(key);
      if (!annotationNameMatches(name, enzymeQuery) || (!searchAllEnzymes && outsideEnzymeGroup)) continue;
      const match = { collection: 'cutsites', annotation: { ...annotation, location: recognition }, outsideEnzymeGroup };
      if (!searchAllEnzymes) matches.push(match);
      else {
        if (!byName.has(key)) byName.set(key, []);
        byName.get(key)?.push(match);
      }
    }
    // Name queries list enzymes in catalog order even when the main analysis supplies the sites.
    return searchAllEnzymes ? allNames.flatMap(name => byName.get(name) ?? []) : matches;
  }, [enzymeQuery, sites, searchAllEnzymes, displayedNames, allNames]);
  const matches = React.useMemo<AnnotationSearchMatch[]>(() => {
    const groups = annotationSearchSelector({ findTool: { isOpen, searchText }, sequenceData: source.molecule });
    return [...searchableTypes.flatMap((collection, index) => groups[index]?.map(annotation => ({ collection, annotation })) ?? []), ...enzymeMatches];
  }, [isOpen, searchText, source.molecule, enzymeMatches]);
  const write = React.useCallback((patch: Partial<FindState>) => {
    if (owner) owner.write('findTool', { ...(owner.read('findTool') ?? defaultFindState), ...patch }, 'user');
  }, [owner]);
  const { sequenceId, molecule: { isProtein, proteinSequence } } = source;
  const scope = React.useMemo(() => ({ owner, sequenceId, sequence, circular, isProtein, proteinSequence }),
    [owner, sequenceId, sequence, circular, isProtein, proteinSequence]);
  const select = React.useCallback((hit: SearchHit) => {
    if (!owner) return;
    const selection: ViewSelection = { sequenceId,
      location: { operator: 'join', parts: [{ span: hit.span, strand: hit.strand }] }, boundary: null, activeEnd: 'end' };
    owner.select(selection, 'user');
    owner.navigate(selection, { edge: 'start' });
  }, [owner, sequenceId]);
  const { matchesTotal, ...navigation } = useFindNavigation({ find, search, scope, write, select, reading: owner?.interactionVersion() });
  const hit = search.phase === 'ready' ? search.value.hits[find.matchNumber] : undefined;
  const selectedHit = useEditorSelection(selection => {
    if (!hit || selection?.sequenceId !== sequenceId || selection.location?.parts.length !== 1) return false;
    const part = selection.location.parts[0];
    return part.strand === hit.strand && part.span?.start === hit.span.start && part.span.end === hit.span.end;
  });
  const [notice, setNotice] = React.useState('');
  if (!owner) return null;
  return <>{find.isOpen && <FindBar {...navigation} sequenceSearch={search} allowEnzymeSearch={canSearchEnzymes} state={{ ...find, matchesTotal }} context={{ length: sequence.length, circular }}
    mainFind={selectedHit ? 'hit' : 'query'}
    onClose={() => { write({ isOpen: false }); returnFocus(); }}
    onFocusConsumed={() => owner.write('findTool', { ...(owner.read('findTool') ?? defaultFindState), focusInput: false }, 'projection')}
    enzymeSearchStatus={enzymeQuery ? { loading: catalogState.phase === 'loading' || (needsSites && facts.phase === 'pending'),
      error: catalogState.phase === 'error' ? errorDisplayMessage(catalogState.error) : enzymeFailure ? t('ove:enzymeNameSearchFailed', { message: errorDisplayMessage(enzymeFailure.error) }) : undefined,
      retry: catalogState.phase === 'error' ? catalogState.retry : enzymeFailure?.retry } : undefined}
    annotationMatches={matches} onAnnotationSelect={({ collection, annotation }) => {
      if (annotation.id == null) return;
      const paint = collection === 'primers' ? frame.analysis.primers.find(item => item.annotation.id === annotation.id)?.paint : undefined;
      activateAnnotation(owner, annotationTarget(source, collection, annotation), { paint, reportError: setNotice, navigation: { edge: 'start' } });
    }} />}
    <Snackbar open={!!notice} autoHideDuration={6000} onClose={() => setNotice('')}>
      <Alert severity="warning" onClose={() => setNotice('')}>{notice}</Alert>
    </Snackbar></>;
}

/** One frame-wide search control consumes the same facts and owner as every visible pane. */
export default function CanonicalFindBar({ returnFocus }: { returnFocus: () => void }) {
  const frame = useSequenceAnalysis();
  return frame.phase === 'ready' ? <ReadyFindBar frame={frame} returnFocus={returnFocus} /> : null;
}
