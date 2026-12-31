import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Box, FormControlLabel, IconButton, List, ListItemButton, ListItemText, Stack, Switch, TextField, Tooltip, Typography } from '@mui/material';
import Close from '@mui/icons-material/Close';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import Tune from '@mui/icons-material/Tune';
import { useTranslation } from '@molbench/i18n';
import type { Annotation } from '@molbench/protocol/schema';
import LoadingState, { useDelayedProgress } from '../../components/LoadingState';
import { defaultFindState, type FindState } from '@molbench/core/editor/viewTypes';
import { toDisplay, type CoordinateContext } from '@molbench/protocol/coordinates';
import type { RequestedFacts } from '../../background/index.ts';


export interface FindBarState extends Omit<FindState,'isOpen'> { matchesTotal:number }
const {isOpen:_isOpen,...defaultFields}=defaultFindState;
export const defaultFindBarState:FindBarState={...defaultFields,matchesTotal:0};
export interface AnnotationSearchMatch { collection: string; annotation: Annotation; outsideEnzymeGroup?: boolean }
export interface FindBarProps {
  state: FindBarState;
  onChange: (patch: Partial<Omit<FindState,'isOpen'>>) => void;
  onMatchNumber: (index: number) => void;
  onPendingNavigation?: (step: number) => void;
  sequenceSearch?: RequestedFacts<unknown>;
  onClose: () => void;
  onFocusConsumed: () => void;
  mainFind?: 'query' | 'hit';
  preserveWhitespace?: boolean;
  allowEnzymeSearch?: boolean;
  enzymeSearchStatus?: { loading?: boolean; error?: string; retry?: () => void };
  annotationMatches?: readonly AnnotationSearchMatch[];
  context?: CoordinateContext;
  onAnnotationSelect?: (match: AnnotationSearchMatch) => void;
}

// The host owns matches, canonical selection and visibility. This control never reads a store.
export default function FindBar({ mainFind, state, onChange, onMatchNumber, onPendingNavigation, sequenceSearch, onClose, onFocusConsumed, annotationMatches = [], onAnnotationSelect, context, preserveWhitespace = false, allowEnzymeSearch = false, enzymeSearchStatus }: FindBarProps) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionsId = useId();
  const optionsButton = useRef<HTMLButtonElement>(null);
  const { matchesTotal, matchNumber, isInline } = state;
  const pending = sequenceSearch?.phase === 'pending';
  const failed = sequenceSearch?.phase === 'error';
  const searching = pending || failed;
  const showProgress = useDelayedProgress(pending);
  const annotationGroups = new Map<string, AnnotationSearchMatch[]>();
  for (const match of annotationMatches) {
    const group = annotationGroups.get(match.collection) || [];
    group.push(match); annotationGroups.set(match.collection, group);
  }
  useLayoutEffect(() => {
    if (!state.focusInput || !input.current) return;
    input.current.focus();
    input.current.select();
    onFocusConsumed();
  }, [state.focusInput, onFocusConsumed]);
  useEffect(() => {
    if (!searching && matchNumber !== 0 && (matchNumber >= matchesTotal || matchNumber < 0)) onChange({ matchNumber: 0 });
  }, [matchNumber, matchesTotal, onChange, searching]);
  const navigate = (step: number) => {
    if (pending) onPendingNavigation?.(step);
    else if (matchesTotal > 0) onMatchNumber(((matchNumber + step) % matchesTotal + matchesTotal) % matchesTotal);
  };
  const options = <Box sx={isInline ? { display: 'grid', gap: 1, alignItems: 'start', maxWidth: 720,
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 155px), 1fr))' } : { display: 'grid', gap: 1, width: 220, maxWidth: '100%' }}>
    <TextField select SelectProps={{ native: true }} label={t('ui:editorControls.searchMode')} value={state.dnaOrAA}
      onChange={event => onChange({ dnaOrAA: event.target.value === 'AA' ? 'AA' : 'DNA' })}>
      <option value="DNA">{t('ui:editorControls.dna')}</option><option value="AA">{t('ove:aminoAcids')}</option>
    </TextField>
    <TextField select SelectProps={{ native: true }} label={t('ui:editorControls.matchingMode')} value={state.ambiguousOrLiteral}
      onChange={event => onChange({ ambiguousOrLiteral: event.target.value === 'AMBIGUOUS' ? 'AMBIGUOUS' : 'LITERAL' })}>
      <option value="LITERAL">{t('ove:literal')}</option><option value="AMBIGUOUS">{t('ove:ambiguous')}</option>
    </TextField>
    <Tooltip title={t('ove:numberOfMismatchesAllowedWhenSearchingDNASequencesWithLiteralMatching')}>
      <TextField type="number" label={t('ove:mismatchesAllowed')} value={state.mismatchesAllowed}
        inputProps={{ min: 0, max: 10, step: 1 }} disabled={state.dnaOrAA !== 'DNA' || state.ambiguousOrLiteral !== 'LITERAL'}
        onChange={event => onChange({ mismatchesAllowed: Math.min(10, Math.max(0, Math.trunc(Number(event.target.value)) || 0)) })} />
    </Tooltip>
    <Tooltip title={matchesTotal > 1000 ? t('ove:findDisabled', { count: 1000 }) : ''}>
      <span><FormControlLabel label={t('ove:highlightAll')} control={<Switch checked={state.highlightAll} disabled={matchesTotal > 1000}
        onChange={(_, checked) => onChange({ highlightAll: checked })} />} /></span>
    </Tooltip>
    {allowEnzymeSearch && <FormControlLabel label={t('ove:searchAllEnzymes')} control={<Switch checked={!!state.searchAllEnzymes} onChange={(_, checked) => onChange({ searchAllEnzymes: checked })} />} />}
    <FormControlLabel label={t('ove:expanded')} control={<Switch checked={!isInline} onChange={(_, checked) => {
      setOptionsOpen(false); onChange({ isInline: !checked });
    }} />} />
  </Box>;
  return <Box role="search" aria-label={t('ove:sequenceSearch')} sx={{ p: 1, borderTop: '1px solid', borderColor: 'divider', bgcolor: 'background.paper', minWidth: 0 }}
    onKeyDownCapture={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      if (isInline && optionsOpen) {
        event.preventDefault();
        event.stopPropagation();
        setOptionsOpen(false);
        optionsButton.current?.focus();
      } else if (mainFind) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }}>
    <Stack direction={isInline ? 'column' : { xs: 'column', sm: 'row' }} spacing={1}>
      <Stack spacing={.5} sx={{ flex: 1, minWidth: 0 }}>
        <TextField label={t('ove:sequenceSearch')} inputRef={input} inputProps={{ 'data-main-find': mainFind }} fullWidth multiline={!isInline} minRows={isInline ? undefined : 4}
          value={state.searchText} onChange={event => onChange({ searchText: preserveWhitespace ? event.target.value : event.target.value.replace(/\s/g, '') })}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); navigate(event.shiftKey ? -1 : 1); }
            else if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
            else if (!mainFind && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') { event.preventDefault(); event.stopPropagation(); input.current?.select(); }
          }} />
        {failed ? <LoadingState variant="inline" layout="inline" error={t('ove:sequenceSearchFailed')} onRetry={sequenceSearch.retry} />
          : enzymeSearchStatus?.error ? <LoadingState variant="inline" layout="inline" error={enzymeSearchStatus.error} onRetry={enzymeSearchStatus.retry} />
            : enzymeSearchStatus?.loading ? <LoadingState variant="inline" layout="inline" label={t('ove:loadingEnzymes')} /> : null}
        {[...annotationGroups].map(([collection, matches]) => <Box key={collection}>
          <Typography variant="caption">{t('ove:annotationMatches', { count: matches.length, type: t('ove:' + collection), limit: matches.length > 10 ? t('ove:onlyShowingTen') : '' })}</Typography>
          <List dense sx={{ maxHeight: 180, overflowY: 'auto', py: 0 }}>
            {matches.slice(0, 10).map(match => <ListItemButton key={match.collection + ':' + match.annotation.id} disabled={!onAnnotationSelect}
              onClick={() => { onAnnotationSelect?.(match); onClose(); }}>
              <ListItemText primary={match.annotation.name} secondary={[match.outsideEnzymeGroup ? t('ove:outsideEnzymeGroup') : '', context ? (match.annotation.location?.parts || []).map(part => {
                const geometry = part.span ?? part.boundary;
                if (!geometry) return '';
                const range = toDisplay(geometry, context);
                return range.position === undefined ? range.start + '–' + range.end : String(range.position);
              }).filter(Boolean).join(', ') : ''].filter(Boolean).join(' · ')} />
            </ListItemButton>)}
          </List>
        </Box>)}
      </Stack>
      {!isInline && options}
      <Stack direction="row" alignItems="center" spacing={.5} sx={{ alignSelf: 'flex-start' }}>
        {isInline && <Tooltip title={t('ui:editorControls.searchOptions')}><IconButton aria-label={t('ui:editorControls.searchOptions')}
          ref={optionsButton} aria-expanded={optionsOpen} aria-controls={optionsOpen ? optionsId : undefined}
          onClick={() => setOptionsOpen(open => !open)}><Tune /></IconButton></Tooltip>}
        <Typography component="div" variant="caption" sx={{ minWidth: '10ch', textAlign: 'center', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
          {!searching && <span data-testid="sequence-search-position">{matchesTotal > 0 ? matchNumber + 1 : 0}/{matchesTotal}</span>}
          {pending && showProgress && !enzymeSearchStatus?.loading && !enzymeSearchStatus?.error &&
            <span role="status"><LoadingState variant="inline" layout="text" /></span>}
        </Typography>
        <Tooltip title={t('ove:previousSearchMatch')}><span><IconButton aria-label={t('ove:previousSearchMatch')} disabled={matchesTotal <= 0} onClick={() => navigate(-1)}><ExpandLess /></IconButton></span></Tooltip>
        <Tooltip title={t('ove:nextSearchMatch')}><span><IconButton aria-label={t('ove:nextSearchMatch')} disabled={matchesTotal <= 0} onClick={() => navigate(1)}><ExpandMore /></IconButton></span></Tooltip>
        <Tooltip title={t('ove:closeSequenceSearch')}><IconButton aria-label={t('ove:closeSequenceSearch')} onClick={onClose}><Close /></IconButton></Tooltip>
      </Stack>
    </Stack>
    {isInline && optionsOpen && <Box id={optionsId} role="group" aria-label={t('ui:editorControls.searchOptions')}
      sx={{ mt: 0.5, p: 1, borderTop: '1px solid', borderColor: 'divider', maxHeight: '28vh', overflowY: 'auto' }}>{options}</Box>}
  </Box>;
}
