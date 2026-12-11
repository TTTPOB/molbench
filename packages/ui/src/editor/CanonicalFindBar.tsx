import React from 'react';
import annotationSearchSelector, { searchableTypes, annotationNameMatches } from '@molbench/utils/annotationSearchSelector';
import { useWorkbenchView } from '../components/WorkbenchViewContext';
import { useSequenceAnalysis, type SequenceAnalysis } from './SequenceAnalysisContext';
import FindBar, { type AnnotationSearchMatch } from './controls/FindBar';
import type { FindState, ViewSelection } from '@molbench/core/editor/viewTypes';

import { createCutsiteAnalysis, cutsiteCounts } from '@molbench/core/editor/cutsites';
import { defaultEnzymeDisplayFilter, selectEnzymeNames } from '@molbench/utils/enzymeDisplayFilter';
import { useEnzymeGroups } from '@molbench/utils/enzymeGroups';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { useEnzymeCatalog } from '../providers/EnzymeCatalogContext';

type ReadyAnalysis = Extract<SequenceAnalysis, { phase: 'ready' }>;

function ReadyFindBar({ frame }: { frame: ReadyAnalysis }) {
  const owner = useWorkbenchView().getDocumentViewState();
  const { source, find, search } = frame;
  const pendingNavigation = React.useRef(false);
  const { t } = useTranslation();
  const groups = useEnzymeGroups();
  const catalogState = useEnzymeCatalog();
  const [analyzeCuts, setAnalyzeCuts] = React.useState(() => createCutsiteAnalysis());
  const canSearchEnzymes = !source.molecule.isProtein && !source.molecule.isOligo && !source.molecule.noSequence;
  const enzymeQuery = find.isOpen && canSearchEnzymes && (find.searchAllEnzymes || frame.rowDisplay.cutsites) ? find.searchText : '';
  const enzymePhase = find.searchAllEnzymes ? catalogState.phase : frame.cutsites.phase;
  const filter = frame.display.restrictionEnzymes?.enzymeDisplayFilter ?? defaultEnzymeDisplayFilter;
  const displayedNames = React.useMemo(() => new Set(frame.rowDisplay.cutsites
    ? selectEnzymeNames(frame.catalog.byName, cutsiteCounts(frame.analysis.cutsites), filter, groups) : []),
  [frame.rowDisplay.cutsites, frame.catalog.byName, frame.analysis.cutsites, filter, groups]);
  const enzymeMatches = React.useMemo(() => {
    if (!enzymeQuery || enzymePhase !== 'ready') return { matches: [] as AnnotationSearchMatch[] };
    try {
      const sites = find.searchAllEnzymes
        ? analyzeCuts({ molecule: source.molecule, catalog: frame.catalog.byName,
          names: frame.catalog.entries.filter(enzyme => annotationNameMatches(enzyme.name, enzymeQuery)).map(enzyme => enzyme.name.toLowerCase()) })
        : frame.analysis.cutsites;
      return { matches: sites.filter(site => annotationNameMatches(site.enzyme.name, enzymeQuery)
        && (find.searchAllEnzymes || displayedNames.has(site.enzyme.name.toLowerCase()))).map(site => ({ collection: 'cutsites',
        annotation: { ...site.annotation, location: site.recognition }, outsideEnzymeGroup: !displayedNames.has(site.enzyme.name.toLowerCase()) })) };
    } catch (error) {
      // A failed name-only calculation must be visible rather than looking like zero matches.
      return { matches: [] as AnnotationSearchMatch[], error };
    }
  }, [enzymeQuery, enzymePhase, frame.analysis.cutsites, frame.catalog, source.molecule, find.searchAllEnzymes, displayedNames, analyzeCuts]);
  const matches = React.useMemo<AnnotationSearchMatch[]>(() => {
    const groups = annotationSearchSelector({ findTool: find, sequenceData: source.molecule });
    return [...searchableTypes.flatMap((collection, index) => groups[index]?.map(annotation => ({ collection, annotation })) ?? []), ...enzymeMatches.matches];
  }, [find, source.molecule, enzymeMatches.matches]);
  const selectMatch = React.useCallback((index: number) => {
    const hit = search.hits[index];
    if (owner && find.isOpen && hit) {
      const selection: ViewSelection = { sequenceId: source.sequenceId,
        location: { operator: 'join', parts: [{ span: hit.span, strand: hit.strand }] }, boundary: null, activeEnd: 'end' };
      owner.select(selection, 'user');
      owner.navigate(selection, { edge: 'start' });
    }
  }, [owner, find.isOpen, search.hits, source.sequenceId]);
  React.useEffect(() => {
    // Refreshed content facts must not take the caret back from an accepted input edit.
    if (!pendingNavigation.current) return;
    pendingNavigation.current = false;
    selectMatch(find.matchNumber);
  }, [selectMatch, find.matchNumber]);
  if (!owner || !find.isOpen) return null;
  const write = (patch: Partial<FindState>) => owner.write('findTool', { ...find, ...patch }, 'user');
  return <FindBar allowEnzymeSearch={canSearchEnzymes} state={{ ...find, matchesTotal: search.hits.length }} context={{ length: frame.analysis.content.sequence.length, circular: frame.analysis.content.circular }}
    onChange={patch => {
      const queryChanged = ('searchText' in patch && patch.searchText !== find.searchText) || ('dnaOrAA' in patch && patch.dnaOrAA !== find.dnaOrAA)
        || ('ambiguousOrLiteral' in patch && patch.ambiguousOrLiteral !== find.ambiguousOrLiteral) || ('mismatchesAllowed' in patch && patch.mismatchesAllowed !== find.mismatchesAllowed);
      if (queryChanged) pendingNavigation.current = true;
      write({ ...patch, ...(queryChanged ? { matchNumber: 0 } : {}) });
    }}
    onMatchNumber={matchNumber => {
      if (matchNumber === find.matchNumber) selectMatch(matchNumber);
      else { pendingNavigation.current = true; write({ matchNumber }); }
    }} onClose={() => write({ isOpen: false })}
    onFocusConsumed={() => owner.write('findTool', { ...find, focusInput: false }, 'projection')}
    enzymeSearchStatus={enzymeQuery ? { loading: enzymePhase !== 'ready' && enzymePhase !== 'error',
      error: catalogState.phase === 'error' ? errorDisplayMessage(catalogState.error) : enzymeMatches.error ? t('ove:enzymeNameSearchFailed', { message: errorDisplayMessage(enzymeMatches.error) }) : undefined,
      retry: () => { if (catalogState.phase === 'error') catalogState.retry(); else setAnalyzeCuts(() => createCutsiteAnalysis()); } } : undefined}
    annotationMatches={matches} onAnnotationSelect={({ collection, annotation }) => {
      if (annotation.id != null) {
        const selection: ViewSelection = { sequenceId: source.sequenceId, location: annotation.location, boundary: null };
        if (collection === 'cutsites') owner.select(selection, 'user');
        else owner.focusAnnotation({ sequenceId: source.sequenceId, collection, id: annotation.id }, { selection });
        owner.navigate(selection, { edge: 'start' });
      }
    }} />;
}

/** One frame-wide search control consumes the same facts and owner as every visible pane. */
export default function CanonicalFindBar() {
  const frame = useSequenceAnalysis();
  return frame.phase === 'ready' ? <ReadyFindBar frame={frame} /> : null;
}
