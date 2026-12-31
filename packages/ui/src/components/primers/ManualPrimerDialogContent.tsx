import { DirectionField } from '../form/DirectionField';
import { ReverseComplementIcon } from '../OperationTypeIcon';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { t, useTranslation } from '@molbench/i18n';
import useLatestCallback from '../../hooks/useLatestCallback.ts';
import React from 'react';
import ChevronRight from '@mui/icons-material/ChevronRight';
import ExpandMore from '@mui/icons-material/ExpandMore';
import { useEnzymeCatalog } from "../../providers/EnzymeCatalogContext";
import { useEnzymeGroups } from '@molbench/utils/enzymeGroups';
import { enzymeDisplayPresets, selectEnzymeNames } from '@molbench/utils/enzymeDisplayFilter';
import { Alert, Box, Button, Checkbox, Chip, FormControlLabel, InputLabel, Popover, Stack, TextField, Typography } from '@mui/material';
import type { TextFieldProps } from '@mui/material';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { fromDisplay, splitSpan, validateSpan, contiguousSpan } from '@molbench/protocol/coordinates';
import { normalizeSequenceData, normalizeEditEvent } from '@molbench/core/document/sequenceData';
import { applyCanonicalSequenceEdit } from '@molbench/utils/canonicalSequenceEdits';
import { useProjectSelector, usePrimerTools, useProjectView, type PrimerTools } from '../WorkbenchViewContext';
import type { Annotation, Annotations, Primer, BindingEvidence } from '@molbench/protocol/schema';
import type { Refine } from '@molbench/core/document/shared';
import type { EnzymeDisplayFilter } from '@molbench/utils/enzymeDisplayFilter';
import { annotationList } from '@molbench/core/document/sequenceDataAnnotations';

type ComparisonInput = Parameters<typeof usePrimerComparisonCounts>[0];
type PreviewProps = React.ComponentProps<typeof PrimerBindingPreview>;
type InitialValues = Refine<Annotation, { oligoFeatures?: Annotations | null }> & Partial<Pick<Primer, 'sequence'>> & {
  editKey?: string; primerEditKey?: Annotation['primerEditKey']; originalPrimerId?: Primer['id']; start?: number; end?: number; forward?: boolean;
};
export interface ManualPrimerDialogContentProps {
  editing?: boolean;
  initialValues?: InitialValues; sequenceData: PreviewProps['sequenceData'] & { id: Parameters<NonNullable<ReturnType<PrimerTools['getRecordPrimerEdit']>>>[0]['targetId'] }; readOnly?: boolean; hideModal?: () => void;
  onSearch?: ReturnType<PrimerTools['getSearchPrimerBindings']>; onSave?: (request: Parameters<NonNullable<ReturnType<PrimerTools['getRecordPrimerEdit']>>>[0]) => Promise<unknown>;
  onInspect?: PreviewProps['onInspect']; onQueryInvalidate?: PrimerTools['clearPrimerQuery'];
  saveNotice?: React.ReactNode; saveLabel?: React.ReactNode; saveOnlyLabel?: React.ReactNode; onSavingChange?: (saving: boolean) => void;
  pcrContext?: ComparisonInput['pcrContext']; onCalculateProduct?: ComparisonInput['calculateProduct'];
}
interface ParameterInputs {
  minimum3PrimeMatch: number | string; minimum5PrimeMatch: number | string | null;
  allowIsolatedMismatch: boolean; minTm: number | string; settings: Record<string, unknown>;
}
type SearchState = { key: string | null; result: BindingEvidence | null; phase: string };

import { referencedPrimer } from '@molbench/utils/manualPrimer';
import { primerRestrictionSiteTitle } from '@molbench/utils/primerRestrictionSites';
import ManualPrimerExtensions from './ManualPrimerExtensions';
import PrimerSequenceTools, { replacePrimerInputText } from './PrimerSequenceTools';
import PrimerEnzymeSelector from './PrimerEnzymeSelector.tsx';
import usePrimerComparisonCounts from './usePrimerComparisonCounts';
import usePrimerOligoSites from './usePrimerOligoSites';
import type { PrimerRestrictionSite } from './primerRestrictionTasks.ts';
import LoadingState from '../LoadingState';
import EnzymeTooltip from '../form/EnzymeTooltip';
import PrimerBindingPreview from './PrimerBindingPreview';
import { primerRestrictionColor } from './PrimerRestrictionOverlay';
import ThermodynamicSource from './primer_details/ThermodynamicSource';

const noteRows = (notes: Annotation['notes']) => Object.entries(notes || {}).flatMap(([key, values]) => (Array.isArray(values) ? values : [values]).map((value: unknown) => ({ key, value: String(value) })));
const notesFromRows = (rows: ReturnType<typeof noteRows>) => rows.reduce<Record<string, string[]>>((notes, row) => {
  if (row.key.trim()) (notes[row.key.trim()] ||= []).push(row.value);
  return notes;
}, {});
const validBases = (bases: string) => !!bases && dnaNonEmpty.test(bases);
const emptyCounts: Record<string, number> = {};
const noRestrictionSites: readonly PrimerRestrictionSite[] = [];
const getPreviewMessages = (): Partial<Record<string, readonly [string, string]>> => ({
  pending: [t('ui:calculating_binding'), t('ui:checking_the_current_template_results_update_automatically_on_completion')],
  nohit: [t('ui:no_binding_detected'), t('ui:adjust_the_primer_or_detection_parameters_or_choose_save_primer_only_below')],
  unsupported: [t('ui:current_input_is_unsupported'), t('ui:expand_detection_parameters_for_details_or_choose_save_primer_only_below')],
  unknown: [t('ui:binding_cannot_be_confirmed'), t('ui:check_the_template_and_detection_parameters_or_choose_save_primer_only_below')],
  error: [t('ui:binding_calculation_incomplete'), t('ui:retry_below_or_choose_save_primer_only')],
});
const Disclosure = ({ title, children }: React.PropsWithChildren<{ title: string }>) => {
  const [open, setOpen] = React.useState(false);
  return <Box sx={{ display: 'contents' }}>
    <Button size="small" aria-expanded={open} onClick={() => setOpen(!open)} sx={{ px: 0, gridRow: { xs: 'auto', sm: 1 }, justifySelf: 'start', textAlign: 'left', '& svg': { flexShrink: 0 } }}>{open ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}<span>{title}</span></Button>
    {open && <Box sx={{ py: 1, gridColumn: '1 / -1' }}>{children}</Box>}
  </Box>;
};

function DetectionNumberField({ label, fieldWidth, inputProps, ...props }: TextFieldProps & { label: string; fieldWidth: number }) {
  const id = React.useId();
  return <Box sx={{ width: fieldWidth, maxWidth: '100%' }}>
    <InputLabel htmlFor={id} disabled={props.disabled} sx={{ position: 'static', transform: 'none', whiteSpace: 'normal', fontSize: 12, lineHeight: '16px', mb: .5 }}>{label}</InputLabel>
    <TextField {...props} id={id} size="small" type="number" fullWidth inputProps={{ ...inputProps, style: { ...inputProps?.style, textAlign: 'right' } }} />
  </Box>;
}

// The physical oligo and shared draft identity stay independent of the viewed hit.
export function ManualPrimerDialogContent({ editing, initialValues = {}, sequenceData, readOnly = false, hideModal, onSearch, onSave, onInspect, onQueryInvalidate, saveNotice, saveLabel, saveOnlyLabel, onSavingChange, pcrContext, onCalculateProduct }: ManualPrimerDialogContentProps) {
  const { t } = useTranslation('ui');
  const callbacks = usePrimerTools();
  const { getHasDraft } = useProjectView();
  const { catalog, phase: catalogPhase } = useEnzymeCatalog();
  if (getHasDraft()) saveNotice ??= t('ui:save_to_the_shared_draft_takes_effect_on_confirmation');
  saveLabel ??= t('ui:save_primer');
  saveOnlyLabel ??= t('ui:save_primer_only');
  const bank = useProjectSelector(cloning => cloning.primers);
  const reference = referencedPrimer(initialValues, bank);
  const sources = useProjectSelector(cloning => cloning.sources);
  const [editKey] = React.useState(() => initialValues.editKey || initialValues.primerEditKey || (reference ? `primer:${reference.id}` : initialValues.id ? `annotation:${initialValues.id}` : `manual:${crypto.randomUUID()}`));
  const [name, setName] = React.useState(initialValues.name || reference?.name || '');
  const creating = !editing && !readOnly && initialValues.id == null && initialValues.primerId == null && initialValues.originalPrimerId == null;
  const [forward, setForward] = React.useState(() => initialValues.forward ?? (initialValues.strand !== -1));
  const [seed] = React.useState(() => {
    const { start, end } = initialValues;
    if (typeof start !== 'number' || typeof end !== 'number' || !Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < 1) return '';
    const context = { length: sequenceData.sequence.length, circular: !!sequenceData.circular };
    const span = fromDisplay({ start, end }, context);
    return splitSpan(validateSpan(span, context), context).map(span => sequenceData.sequence.slice(span.start, span.end)).join('');
  });
  const [bases, setBases] = React.useState(() => initialValues.sequence ?? initialValues.bases ?? reference?.sequence ?? (forward ? seed : getReverseComplementSequenceString(seed)));
  const sequenceInput = React.useRef<HTMLTextAreaElement>(null);
  const sequenceInputId = React.useId();
  const [primerCaret, setPrimerCaret] = React.useState<number | null>(null);
  const [inputSelection, setInputSelection] = React.useState({ start: 0, end: 0 });
  const [insertAnchor, setInsertAnchor] = React.useState<HTMLElement | null>(null);
  const [selectedEnzyme, setSelectedEnzyme] = React.useState<string | null>(null);
  const [showRestrictionSites, setShowRestrictionSites] = React.useState(true);
  const [enzymeDisplayAnchor, setEnzymeDisplayAnchor] = React.useState<HTMLElement | null>(null);
  const groups = useEnzymeGroups();
  const [enzymeFilter, setEnzymeFilter] = React.useState<EnzymeDisplayFilter>(() => ({ ...enzymeDisplayPresets.all, source: 'specified', names: [...new Set(annotationList(initialValues.oligoFeatures ?? []).flatMap(feature => feature.type === 'restriction_site' && typeof feature.name === 'string' ? [feature.name] : []))] }));
  const directEnzymes = enzymeFilter.source === 'specified' && enzymeFilter.count.min == null && enzymeFilter.count.max == null;
  const analyzeCatalog = !!enzymeDisplayAnchor || !directEnzymes;
  const comparison = usePrimerComparisonCounts({ enabled: !!enzymeDisplayAnchor && catalogPhase === 'ready', sequenceData, bases,
    editedPrimerId: initialValues.originalPrimerId ?? reference?.id, sources, primers: bank, pcrContext,
    currentSourceId: callbacks.getPrimerEnzymeSourceId(), currentPair: callbacks.getPrimerEnzymePair(),
    calculateProduct: onCalculateProduct || callbacks.calculatePrimerEnzymeProduct, catalog });
  const oligoNames = analyzeCatalog ? undefined : enzymeFilter.names;
  const oligo = usePrimerOligoSites(catalogPhase === 'ready' && validBases(bases) ? bases : null, catalog, oligoNames);
  const oligoFacts = oligo.phase === 'ready' ? oligo.value : null;
  const countsByName = oligoFacts?.counts ?? (oligo.phase === 'unrequested' ? emptyCounts : undefined);
  const shownEnzymes = React.useMemo(() => directEnzymes ? enzymeFilter.names : countsByName
    ? selectEnzymeNames(catalog.byName, countsByName, enzymeFilter, groups).map(name => catalog.byName[name].name) : [],
  [directEnzymes, enzymeFilter, catalog, countsByName, groups]);
  const setShownEnzymes = (update: React.SetStateAction<string[]>) => setEnzymeFilter({ ...enzymeDisplayPresets.all, source: 'specified', names: typeof update === 'function' ? update(shownEnzymes) : update });
  const restrictionSites = React.useMemo(() => {
    if (!oligoFacts) return noRestrictionSites;
    const names = new Set(shownEnzymes.map(name => name.toLowerCase()));
    return oligoFacts.sites.filter(site => names.has(site.name.toLowerCase()));
  }, [oligoFacts, shownEnzymes]);
  const enzymeSummary = (enzyme: string) => {
    if (catalogPhase !== 'ready') return t(catalogPhase === 'loading' ? 'ui:retrieving_enzymes' : 'ui:could_not_retrieve_enzymes_from_server');
    if (!validBases(bases)) return t('ui:enzyme_waiting_for_primer', { enzyme });
    if (!oligoFacts) return t(oligo.phase === 'error' ? 'common:loadingState.calculationFailed' : 'common:loadingState.loading');
    const sites = restrictionSites.filter(site => site.name.toLowerCase() === enzyme.toLowerCase());
    return sites.length ? sites.map(primerRestrictionSiteTitle).join('\n') : t('ui:enzyme_no_recognition_site', { enzyme: enzyme });
  };
  const insertedCaret = React.useRef<number | null>(null);
  // This input deliberately rejects whitespace instead of normalizing it. For
  // valid IUPAC input, character offsets are physical 5′→3′ insertion boundaries.
  const readPrimerCaret = (event: React.SyntheticEvent) => {
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    const { selectionStart: start, selectionEnd: end, selectionDirection } = event.target;
    setInputSelection({ start, end });
    setPrimerCaret(selectionDirection === 'backward' ? start : end);
  };
  const locatePrimerCaret = (boundary: number) => {
    const input = sequenceInput.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.setSelectionRange(boundary, boundary);
    setPrimerCaret(boundary); setInputSelection({ start: boundary, end: boundary });
  };
  const finishInsertion = () => {
    if (insertedCaret.current === null) { sequenceInput.current?.focus({ preventScroll: true }); return; }
    const boundary = insertedCaret.current; insertedCaret.current = null;
    locatePrimerCaret(boundary);
  };
  const [notes, setNotes] = React.useState(() => noteRows(initialValues.notes ?? reference?.notes));
  const [oligoFeatures, setOligoFeatures] = React.useState(() => annotationList(initialValues.oligoFeatures ?? []));
  const globalSettings = useProjectSelector(cloning => cloning.globalPrimerSettings);
  const [parameters, setParameters] = React.useState<ParameterInputs>(() => ({
    minimum3PrimeMatch: initialValues.bindingSearch?.algorithm?.minimum_3prime_match ?? 10,
    allowIsolatedMismatch: initialValues.bindingSearch?.algorithm?.allow_isolated_mismatch ?? true,
    minimum5PrimeMatch: initialValues.bindingSearch ? initialValues.bindingSearch.algorithm.minimum_5prime_match : 15,
    minTm: initialValues.bindingSearch?.algorithm?.min_tm ?? 40,
    settings: { primer_dna_conc: 50, primer_salt_monovalent: 50, primer_salt_divalent: 1.5, primer_dntp_conc: .6,
      ...Object.fromEntries(['primer_dna_conc', 'primer_salt_monovalent', 'primer_salt_divalent', 'primer_dntp_conc'].filter(key => globalSettings?.[key] !== undefined).map(key => [key, globalSettings?.[key]])),
      ...Object.fromEntries(['primer_dna_conc', 'primer_salt_monovalent', 'primer_salt_divalent', 'primer_dntp_conc'].filter(key => initialValues.bindingSearch?.candidates?.[0]?.thermodynamics.effective_settings?.[key] !== undefined).map(key => [key, initialValues.bindingSearch?.candidates[0]?.thermodynamics.effective_settings?.[key]])) },
  }));
  const [result, setResult] = React.useState<BindingEvidence | null>(null);
  const [phase, setPhase] = React.useState('uncomputed');
  const [error, setError] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const requestId = React.useRef(0);
  const current = React.useRef({ bases, ...parameters });
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const validParameters = (input: ParameterInputs) => Number.isInteger(Number(input.minimum3PrimeMatch)) && Number(input.minimum3PrimeMatch) > 0
    && (input.minimum5PrimeMatch === null || (Number.isInteger(Number(input.minimum5PrimeMatch)) && Number(input.minimum5PrimeMatch) > 0))
    && input.minTm !== '' && Number.isFinite(Number(input.minTm))
    && Object.values(input.settings).every(value => value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0)
    && Number(input.settings.primer_dna_conc) > 0;
  const searchState = React.useRef<SearchState>({ key: null, result: null, phase: 'uncomputed' });
  const templateKey = JSON.stringify([sequenceData.id, sequenceData.sequence, sequenceData.circular,
    sequenceData.overhang_crick_3prime ?? 0, sequenceData.overhang_watson_3prime ?? 0]);
  const invalidate = () => {
    (onQueryInvalidate || callbacks.clearPrimerQuery)?.();
    if (timer.current !== null) clearTimeout(timer.current);
    requestId.current += 1;
    searchState.current = { key: null, result: null, phase: 'stale' };
    setResult(null); setError(''); setPhase('stale');
  };
  const compute = async (refresh = false) => {
    if (refresh === true) (onQueryInvalidate || callbacks.clearPrimerQuery)?.();
    if (timer.current !== null) clearTimeout(timer.current);
    const input = current.current;
    if (!validBases(input.bases) || !validParameters(input)) return;
    const options = { minimum3PrimeMatch: Number(input.minimum3PrimeMatch), allowIsolatedMismatch: input.allowIsolatedMismatch,
      minimum5PrimeMatch: input.minimum5PrimeMatch === null ? null : Number(input.minimum5PrimeMatch), minTm: Number(input.minTm),
      settings: Object.fromEntries(Object.entries(input.settings).map(([key, value]) => [key, Number(value)])) };
    const key = JSON.stringify([templateKey, input.bases, options]);
    if (refresh !== true && searchState.current.key === key && searchState.current.phase !== 'error') return;
    const id = ++requestId.current;
    searchState.current = { key, result: null, phase: 'pending' };
    setResult(null); setError(''); setPhase('pending');
    try {
      const search = onSearch || callbacks.getSearchPrimerBindings();
      if (!search) throw new Error(t('ui:shared_binding_calculation_is_not_connected'));
      const response = await search({ sequenceId: sequenceData.id, primer: input.bases, ...options });
      if (id !== requestId.current) return;
      searchState.current = { key, result: response, phase: response.status };
      setResult(response); setPhase(response.status);
    } catch (cause) {
      if (id !== requestId.current) return;
      searchState.current = { key, result: null, phase: 'error' };
      setPhase('error'); setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const globalSettingsKey = JSON.stringify(globalSettings);
  const previousGlobalSettings = React.useRef(globalSettingsKey);
  // Template/settings keys trigger work, not ordinary callback prop changes.
  const refreshTemplate = useLatestCallback(() => { invalidate(); compute(); });
  React.useLayoutEffect(() => { refreshTemplate(); }, [templateKey, refreshTemplate]);
  const refreshSettings = useLatestCallback(() => {
    if (previousGlobalSettings.current === globalSettingsKey) return;
    previousGlobalSettings.current = globalSettingsKey;
    const settings = { ...current.current.settings, ...Object.fromEntries(Object.keys(current.current.settings).filter(key => globalSettings?.[key] !== undefined).map(key => [key, globalSettings?.[key]])) };
    current.current = { ...current.current, settings };
    setParameters(previous => ({ ...previous, settings })); invalidate(); compute();
  });
  React.useLayoutEffect(() => { refreshSettings(); }, [globalSettingsKey, refreshSettings]);
  const clearClosedQuery = useLatestCallback(() => {
    if (!readOnly) (onQueryInvalidate || callbacks.clearPrimerQuery)?.();
  });
  React.useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current); requestId.current += 1; clearClosedQuery();
  }, [clearClosedQuery]);
  const updateParameters = (change: Partial<ParameterInputs>) => {
    const next = { ...parameters, ...change };
    current.current = { ...current.current, ...next }; setParameters(next); invalidate();
    timer.current = setTimeout(compute, 300);
  };
  const changeBases = (value: string, calculate = false) => {
    current.current = { ...current.current, bases: value }; setBases(value); invalidate();
    setPrimerCaret(previous => previous === null ? null : Math.min(previous, value.length));
    setInputSelection(previous => ({ start: Math.min(previous.start, value.length), end: Math.min(previous.end, value.length) }));
    if (calculate) compute();
    else timer.current = setTimeout(compute, 300);
  };
  const visibleFeatures = oligoFeatures.filter(feature => {
    if (typeof feature.sequence !== 'string' || !feature.location) return true;
    // Metadata retains its saved axis while the text changes; document input already checked bounds.
    const span = contiguousSpan(feature.location, { length: Number.MAX_SAFE_INTEGER, circular: false });
    return !span || bases.slice(span.start, span.end).toUpperCase() === feature.sequence.toUpperCase();
  });
  const insertAtCaret = ({ sequence, features }: { sequence: string; features: Annotation[] }) => {
    const insertedEnzymes = features.flatMap(feature => feature.type === 'restriction_site' && typeof feature.name === 'string' ? [feature.name] : []);
    const start = Math.min(inputSelection.start, bases.length), end = Math.min(inputSelection.end, bases.length);
    const edit = applyCanonicalSequenceEdit(normalizeSequenceData({ sequence: bases, circular: false, features: visibleFeatures }), normalizeEditEvent({
      kind: 'splice', ...(start === end ? { boundary: { position: start } } : { span: { start, end } }),
      insert: normalizeSequenceData({ sequence, circular: false, features }),
    }), { mode: 'normalize' });
    const input = sequenceInput.current;
    if (!input || !replacePrimerInputText(input, start, end, sequence)) {
      setError(t('ui:primerSelection.editFailed'));
      return;
    }
    // Only an explicit list can be extended. A preset must still derive its names from the updated input.
    if (directEnzymes && insertedEnzymes.length) setShownEnzymes(previous => [...new Set([...previous, ...insertedEnzymes])]);
    setOligoFeatures(annotationList(edit.sequenceData.features));
    insertedCaret.current = start + sequence.length;
    setInsertAnchor(null);
  };
  // Keep the creation choice in sync with native undo/redo, not with binding hits.
  const directionEdits = React.useRef<{ before: string; after: string; forward: boolean }[]>([]);
  const directionCursor = React.useRef(0);
  const changeSequence = (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const value = event.target.value;
    const type = (event.nativeEvent as InputEvent).inputType;
    const cursor = directionCursor.current;
    if (type === 'historyUndo') {
      const edit = directionEdits.current[cursor - 1];
      if (edit && bases === edit.after && value === edit.before) {
        directionCursor.current--; setForward(!edit.forward);
      }
    } else if (type === 'historyRedo') {
      const edit = directionEdits.current[cursor];
      if (edit && bases === edit.before && value === edit.after) {
        directionCursor.current++; setForward(edit.forward);
      }
    } else directionEdits.current.length = cursor;
    changeBases(value); readPrimerCaret(event);
  };
  const reverseInput = () => {
    const input = sequenceInput.current;
    const after = bases ? getReverseComplementSequenceString(bases) : '';
    if (after !== bases) {
      if (!input || !replacePrimerInputText(input, 0, bases.length, after)) {
        setError(t('ui:primerSelection.editFailed')); return;
      }
      if (creating) {
        directionEdits.current.push({ before: bases, after, forward: !forward });
        directionCursor.current++;
        locatePrimerCaret(after.length);
      }
    }
    if (creating) setForward(!forward);
  };
  const validOligo = validBases(bases);
  const locked = !!readOnly || saving;
  const queryLocked = saving;
  const canAttach = result?.status === 'hits' && result.candidates.some(candidate => candidate.renderable);
  const canSaveOnly = ['nohit', 'unsupported', 'unknown', 'error'].includes(phase) || (phase === 'hits' && !canAttach);
  const save = async (attach: boolean) => {
    if (readOnly) return;
    // A blur triggered by clicking Save must not submit the previous binding result.
    const latest = searchState.current;
    if (['stale', 'pending', 'uncomputed'].includes(latest.phase) || (attach && !latest.result?.candidates?.some(candidate => candidate.renderable))) return;
    setError('');
    if (!name.trim()) { setError(t('ui:enter_a_primer_name')); return; }
    if (!validOligo) { setError(t('collab:business.PRIMER_SEQUENCE_REQUIRED')); return; }
    setSaving(true); onSavingChange?.(true);
    try {
      const submit = onSave || callbacks.getRecordPrimerEdit();
      if (!submit) throw new Error(t('ui:primerEditUnavailable'));
      await submit({ targetId: sequenceData.id, editKey, ...(reference ? { originalPrimerId: reference.id } : initialValues.originalPrimerId !== undefined ? { originalPrimerId: initialValues.originalPrimerId } : {}),
        ...(initialValues.id ? { annotationId: initialValues.id } : {}), name: name.trim(), sequence: bases, notes: notesFromRows(notes), oligoFeatures: visibleFeatures,
        ...(latest.result ? { bindingSearch: latest.result } : {}), attach });
      hideModal?.();
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setSaving(false); onSavingChange?.(false); }
  };
  const previewMessages = getPreviewMessages();
  const messages: Partial<Record<string, readonly [string, string]>> = readOnly ? { ...previewMessages,
    nohit: [t('ui:no_binding_detected'), t('ui:adjust_the_temporary_query_primer_or_detection_parameters_calculation_only_without_ch')],
    unsupported: [t('ui:current_input_is_unsupported'), t('ui:expand_detection_parameters_for_details_calculation_only_without_changing_the_origina')],
    unknown: [t('ui:binding_cannot_be_confirmed'), t('ui:check_the_template_and_detection_parameters_calculation_only_without_changing_the_ori')],
    error: [t('ui:binding_calculation_incomplete'), t('ui:retry_below_calculation_only_without_changing_the_original_file_or_project')],
  } : previewMessages;
  const emptyPreview = messages[phase] || (!bases
    ? [t('ui:waiting_for_a_primer'), t('ui:enter_the_complete_5_3_sequence_to_detect_binding_automatically')]
    : !validOligo ? [t('ui:waiting_for_a_valid_primer_sequence'), t('ui:use_dna_iupac_letters_updates_automatically_after_edits_without_cleaning_the_input')]
      : !validParameters(current.current)
        ? [t('ui:waiting_for_valid_detection_parameters'), t('ui:match_lengths_must_be_positive_integers_tm_and_concentrations_must_be_valid_numbers_u')]
        : [t('ui:waiting_to_update_the_binding_diagram'), t('ui:updates_automatically_after_sequence_or_parameter_edits_checks_immediately_on_blur')]);
  const gc = bases.length ? Math.round((bases.match(/[GC]/gi)?.length || 0) / bases.length * 100) : 0;
  const hasBindingPreview = result?.status === 'hits';
  return <Box sx={{ display: 'flex', flexDirection: 'column', height: hasBindingPreview ? 'min(780px, calc(100dvh - 120px))' : undefined, maxHeight: 'calc(100dvh - 120px)', minHeight: 0, color: 'text.primary', bgcolor: 'background.paper' }}>
    <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, overflowY: 'auto', scrollbarGutter: 'stable' }}>
      <Stack spacing={1} sx={{ px: 2, py: 1, flexShrink: 0 }}>
        <TextField autoFocus size="small" label={t('ui:primer_name')} value={name} disabled={locked} onChange={event => setName(event.target.value)} />
        {creating && <Stack direction="row" alignItems="center" useFlexGap flexWrap="wrap" columnGap={1}>
          <DirectionField label={t('ui:featureEditor.direction')} value={forward ? 'forward' : 'reverse'}
            disabled={queryLocked || (!!bases && !validOligo)} onChange={reverseInput} options={[
              { value: 'forward', label: t('ui:featureEditor.positive'), icon: 'forward' },
              { value: 'reverse', label: t('ui:featureEditor.negative'), icon: 'reverse' },
            ]} />
          {validOligo && <Typography variant="body2" color="text.secondary">{t('ui:primerDirectionChange')}</Typography>}
        </Stack>}
        <Box data-testid="primer-sequence-entry">
          <InputLabel htmlFor={sequenceInputId} disabled={queryLocked} error={!!bases && !validOligo} sx={{ position: 'static', transform: 'none', fontSize: 12, lineHeight: '16px', mb: .5, maxWidth: '100%' }}>{readOnly ? t('ui:temporary_query_primer_5_3_calculation_only') : t('ui:complete_primer_sequence_5_3')}</InputLabel>
          <Box data-testid="primer-sequence-input-row" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 1 }}>
            <TextField id={sequenceInputId} size="small" sx={{ flex: '1 1 320px', minWidth: 0 }} multiline minRows={1} maxRows={3} inputRef={sequenceInput} onSelect={readPrimerCaret} onClick={readPrimerCaret} onKeyUp={readPrimerCaret} value={bases} disabled={queryLocked} inputProps={{ spellCheck: false, style: { fontFamily: 'monospace' } }}
              error={!!bases && !validOligo} helperText={bases && !validOligo ? t('collab:business.PRIMER_SEQUENCE_REQUIRED') : null} onChange={changeSequence} onBlur={() => compute()} />
            <Stack data-testid="primer-sequence-actions" direction="row" spacing={.5} useFlexGap flexWrap="wrap" sx={{ flexShrink: 0, maxWidth: '100%', alignItems: 'flex-start', '& .MuiButton-root': { minHeight: 36, whiteSpace: 'nowrap' } }}>
              {!creating && <Button startIcon={<ReverseComplementIcon />} size="small" disabled={queryLocked || !validOligo} onClick={reverseInput}>{t('ui:reverse_complement_string')}</Button>}
              <Button size="small" aria-haspopup="dialog" aria-expanded={!!insertAnchor} disabled={queryLocked} onClick={event => setInsertAnchor(event.currentTarget)}>{t('ui:insert')}</Button>
            </Stack>
          </Box>
        </Box>
        <PrimerSequenceTools inputRef={sequenceInput} value={bases} disabled={queryLocked} />
        <Popover open={!!insertAnchor} anchorEl={insertAnchor} onClose={() => setInsertAnchor(null)} disableRestoreFocus transitionDuration={0} TransitionProps={{ onExited: finishInsertion }} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
          <ManualPrimerExtensions readOnly={queryLocked} onInsert={insertAtCaret} enzyme={selectedEnzyme} onEnzymeChange={setSelectedEnzyme} selection={inputSelection} coordinateContext={{ length: bases.length, circular: false }} />
        </Popover>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>{bases.length} nt　{gc}% GC{primerCaret !== null ? t('ui:caret') + primerCaret + ' / ' + bases.length : ''}</Typography>
          <FormControlLabel sx={{ m: 0 }} control={<Checkbox size="small" checked={showRestrictionSites} onChange={event => setShowRestrictionSites(event.target.checked)} disabled={queryLocked} />} label={t('ui:show_restriction_sites')} />
          <Button size="small" disabled={queryLocked} onClick={event => setEnzymeDisplayAnchor(event.currentTarget)}>{t('ui:choose_enzymes')}{shownEnzymes.length ? t('ui:punct_count_suffix', { count: shownEnzymes.length }) : ''}</Button>
          <Stack direction="row" spacing={.5} sx={{ ml: 'auto', flexWrap: 'wrap' }}>
            {seed && <Button size="small" disabled={queryLocked} onClick={() => changeBases(forward ? seed : getReverseComplementSequenceString(seed), true)}>{t('ui:fill_from_initial_selection')}</Button>}
            <Button size="small" disabled={queryLocked || !validOligo || !validParameters(current.current)} onClick={() => compute(true)}>{t('ui:recheck')}</Button>
          </Stack>
        </Stack>
        {shownEnzymes.length > 0 && <Stack direction="row" spacing={.5} flexWrap="wrap" useFlexGap sx={{ maxHeight: 80, overflowY: 'auto' }} aria-label={t('ui:enzymes_displayed_in_the_diagram')}>{shownEnzymes.map((enzyme, index) => <EnzymeTooltip placement={undefined} key={enzyme} enzyme={catalog.byName[enzyme.toLowerCase()]} summary={enzymeSummary(enzyme)}><Chip label={enzyme} size="small" sx={{ borderLeft: `3px solid ${primerRestrictionColor(index)}` }} onDelete={queryLocked ? undefined : () => setShownEnzymes(previous => previous.filter(name => name !== enzyme))} /></EnzymeTooltip>)}</Stack>}
        {!enzymeDisplayAnchor && (oligo.phase === 'pending' || oligo.phase === 'error') && <LoadingState variant="inline" layout="inline"
          error={oligo.phase === 'error' ? t('common:loadingState.calculationFailed') : undefined} onRetry={oligo.phase === 'error' ? oligo.retry : undefined} />}
        <Popover open={!!enzymeDisplayAnchor} anchorEl={enzymeDisplayAnchor} onClose={() => setEnzymeDisplayAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}>
          <Box sx={{ p: 2, width: 420, maxWidth: 'calc(100vw - 48px)', boxSizing: 'border-box' }}>
            <PrimerEnzymeSelector value={shownEnzymes} disabled={queryLocked} onChange={setShownEnzymes} filter={enzymeFilter} onFilterChange={setEnzymeFilter} countsByName={oligoFacts?.counts} comparison={comparison} oligo={oligo} namesUnavailable={!directEnzymes && countsByName === undefined} />
            <Typography variant="caption" sx={{ display: 'block', mt: 1, color: 'text.secondary' }}>{t('ui:shows_recognition_sites_on_the_complete_primer_including_unpaired_sequence_does_not_m')}</Typography>
          </Box>
        </Popover>
        {!!bases && phase !== 'hits' && <Typography variant="body2" role="status" sx={{ color: 'text.secondary' }}>{phase === 'pending' ? t('ui:updating_template_binding') : phase === 'stale' || phase === 'uncomputed' ? t('ui:binding_diagram_updates_automatically_after_edits') : phase === 'nohit' ? t('ui:no_binding_detected_under_current_conditions') : phase === 'error' ? (readOnly ? t('ui:binding_calculation_failed_adjust_conditions_or_retry') : t('ui:binding_calculation_failed_retry_or_save_the_primer_only')) : phase === 'unknown' ? t('ui:current_binding_status_unknown') : t('ui:current_input_or_parameters_do_not_support_binding_calculation')}</Typography>}
      </Stack>
      <Box data-testid="primer-preview-slot" sx={{ flex: hasBindingPreview ? '1 0 260px' : '1 0 112px', minHeight: 0, mx: 2, mb: 1 }}>
          {result?.status === 'hits' ? <PrimerBindingPreview result={result} sequenceData={sequenceData} primer={bases} name={name || t('ui:primer')} primerKey={editKey} restrictionEnzymes={shownEnzymes} restrictionSites={restrictionSites} showRestrictionSites={showRestrictionSites} primerCaret={validOligo ? primerCaret : null} onPrimerCaretChange={locatePrimerCaret} onInspect={onInspect || ((candidate, query) => callbacks.getInspectPrimerBinding()?.({ sequenceId: sequenceData.id, templateLocation: candidate.templateLocation, query }))} />
            : <Box aria-label={t('ui:binding_preview_status')} sx={{ height: '100%', boxSizing: 'border-box', bgcolor: 'background.default', border: 1, borderColor: 'divider', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', p: 1.5, gap: .5, textAlign: 'center' }}>
              <Typography component="h3" variant="subtitle1" sx={{ fontWeight: 600 }}>{emptyPreview[0]}</Typography>
              <Typography variant="body2" sx={{ maxWidth: 460, color: 'text.secondary' }}>{emptyPreview[1]}</Typography>
            </Box>}
        </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, px: 2, flexShrink: 0, borderTop: 1, borderColor: 'divider', '& > div:empty': { display: 'none' } }}>
        <Disclosure title={t('ui:detailed_notes')}>{notes.map((row, index) => <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap key={index} sx={{ mb: 1 }}>
          <TextField size="small" label={t('ui:note_key_number', { number: index + 1 })} value={row.key} disabled={locked} onChange={event => setNotes(notes.map((note, i) => i === index ? { ...note, key: event.target.value } : note))} />
          <TextField size="small" label={t('ui:note_value_number', { number: index + 1 })} value={row.value} disabled={locked} onChange={event => setNotes(notes.map((note, i) => i === index ? { ...note, value: event.target.value } : note))} />
          <Button color="error" disabled={locked} onClick={() => setNotes(notes.filter((_, i) => i !== index))}>{t('ui:delete_note')}{' '}{index + 1}</Button>
        </Stack>)}<Button disabled={locked} onClick={() => setNotes([...notes, { key: 'note', value: '' }])}>{t('ui:add_note')}</Button></Disclosure>
        <Disclosure title={t('ui:detection_parameters_and_algorithm_details')}>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>{t('ui:lower_the_threshold_to_view_weaker_binding_sites_results_do_not_predict_experimental_')}</Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <DetectionNumberField fieldWidth={150} label={t('ui:minimum_site_tm_c')} value={parameters.minTm} disabled={queryLocked} onChange={event => updateParameters({ minTm: event.target.value })} onBlur={() => compute()} />
            <DetectionNumberField fieldWidth={190} label={t('ui:minimum_3_matching_bases_nt')} value={parameters.minimum3PrimeMatch} disabled={queryLocked} inputProps={{ min: 1, step: 1 }} onChange={event => updateParameters({ minimum3PrimeMatch: event.target.value })} onBlur={() => compute()} />
            <FormControlLabel control={<Checkbox checked={parameters.allowIsolatedMismatch} disabled={queryLocked} onChange={event => updateParameters({ allowIsolatedMismatch: event.target.checked })} />} label={t('ui:allow_isolated_mismatches')} />
            <FormControlLabel control={<Checkbox checked={parameters.minimum5PrimeMatch !== null} disabled={queryLocked} onChange={event => updateParameters({ minimum5PrimeMatch: event.target.checked ? 15 : null })} />} label={t('ui:also_search_5_matching_sites')} />
            {parameters.minimum5PrimeMatch !== null && <DetectionNumberField fieldWidth={190} label={t('ui:minimum_5_matching_bases_nt')} value={parameters.minimum5PrimeMatch} disabled={queryLocked} inputProps={{ min: 1, step: 1 }} onChange={event => updateParameters({ minimum5PrimeMatch: event.target.value })} onBlur={() => compute()} />}
          </Stack>
          <Typography variant="body2" sx={{ mt: 1 }}>{t('ui:site_tm_conditions_initialized_from_shared_primer_settings_adjustable')}</Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
            {[['primer_dna_conc', t('ui:primer_concentration_nm')], ['primer_salt_monovalent', t('ui:monovalent_salt_mm')], ['primer_salt_divalent', t('ui:divalent_salt_mm')], ['primer_dntp_conc', 'dNTP (mM)']].map(([key, label]) => <DetectionNumberField key={key} fieldWidth={175} label={label} value={parameters.settings[key]} disabled={queryLocked} inputProps={{ min: 0, step: 'any' }} onChange={event => updateParameters({ settings: { ...parameters.settings, [key]: event.target.value } })} onBlur={() => compute()} />)}
          </Stack>
          <Typography variant="caption" sx={{ display: 'block', mt: 1, color: 'text.secondary' }}>{result?.algorithm?.name || t('ui:template_binding_detection')}{t('ui:only_binding_sites_returned_by_the_backend_are_used')}{Array.isArray(result?.algorithm?.limitations) ? result.algorithm.limitations.join(t('ui:punct_semicolon')) : result?.algorithm?.limitations}</Typography>
          {result && <ThermodynamicSource value={result.candidates?.[0]?.thermodynamics || result.algorithm} label={t('ui:source_of_this_site_calculation')} />}
          {result?.reason && <Typography variant="body2" sx={{ mt: 1, color: 'warning.main' }}>{t('ui:detection_notes')}{result.reason}</Typography>}
        </Disclosure>
      </Box>
    </Box>
    {error && <Alert severity="error" sx={{ flexShrink: 0, maxHeight: '22dvh', overflowY: 'auto', overflowWrap: 'anywhere' }}>{error}{phase === 'error' && <Button size="small" onClick={() => compute()}>{t('ui:retry_binding_detection')}</Button>}</Alert>}
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }} justifyContent="space-between" sx={{ px: 2, py: .5, borderTop: 1, borderColor: 'divider', bgcolor: 'background.default', flexShrink: 0 }}>
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>{readOnly ? t('ui:calculation_only_does_not_change_the_original_file_or_project') : saveNotice}</Typography>
      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" justifyContent="flex-end">
        <Button disabled={saving} onClick={hideModal}>{readOnly ? t('ui:close') : t('ui:cancel')}</Button>
        {!readOnly && (canSaveOnly ? <Button variant="contained" disabled={locked || !validOligo} onClick={() => save(false)}>{saveOnlyLabel}</Button> : <Button variant="contained" disabled={locked || !canAttach || !validOligo} onClick={() => save(true)}>{saveLabel}</Button>)}
      </Stack>
    </Stack>
  </Box>;
}
