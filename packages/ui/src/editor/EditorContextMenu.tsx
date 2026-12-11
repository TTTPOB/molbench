import { useContext, useEffect, useRef, useState } from 'react';
import type { DeepLinkView } from '@molbench/protocol/deepLinks';
import SequenceAnalysisContext from './SequenceAnalysisContext';
import { selectionOperationPlans, selectionOperationRequest, type SelectionPreparation } from '@molbench/core/operations/selectionOperationContext';
import type { EditorSource, ViewSelection } from '@molbench/core/editor/viewTypes';
import type { ReactElement } from 'react';
import type { Annotation, Boundary, EditEvent, Identifier, Span } from '@molbench/protocol/schema';
import { inverseFragmentSelection } from '@molbench/core/editor/fragmentSelection';
import { contiguousSpan, toDisplay } from '@molbench/protocol/coordinates';
import { extractLocation } from '@molbench/core/biologicalChecks';
import { annotationList } from '@molbench/core/document/sequenceDataAnnotations';
import { MOLECULE_ANNOTATION_COLLECTIONS } from '@molbench/protocol/schema';
import { prepareAnnotationAdd } from '@molbench/core/sequenceOperations';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { Alert, Menu, MenuItem, Snackbar, Tooltip, type MenuItemProps } from '@mui/material';
import { useWorkbenchView, type WorkbenchView } from '../components/WorkbenchViewContext';
import { FeatureEditorDialogContent } from '../components/annotation/FeatureEditorDialog';
import ManualPrimerDialog from '../components/primers/ManualPrimerDialog';
import useAnnotatedCopy from '../hooks/useAnnotatedCopy';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';

/** The same copy entries serve editable sequence views and read-only alignment rows. */
export function EditorCopyMenuItem({ copyVariant = 'copy', ...props }: MenuItemProps & { copyVariant?: 'copy' | 'reverse-complement' | 'gapped' }) {
  const { t } = useTranslation();
  return <MenuItem {...props}>{t(copyVariant === 'gapped' ? 'ui:alignmentView.copyWithGaps' : copyVariant === 'reverse-complement' ? 'ove:copyReverseComplement' : 'ove:copy')}</MenuItem>;
}

export interface SelectionAction {
  readonly id: 'forwardPrimer' | 'reversePrimer' | 'annotation' | 'copy' | 'newMaterial';
  readonly label: string;
  readonly enabled: boolean;
  readonly invoke: () => void;
}

export interface SelectionOperationAction {
  readonly id: string;
  readonly icon: string;
  readonly label: string;
  readonly enabled: boolean;
  readonly invoke: () => void;
}

const selectionOperations = [
  { method: 'pcr', label: 'pcr', icon: 'pcr' },
  { method: 'restriction_ligation', label: 'restrictionLigation', icon: 'ligation' },
  { method: 'restriction', label: 'restriction', icon: 'restriction' },
  { method: 'gibson', label: 'gibson', icon: 'gibson' },
  { method: 'overlap_pcr', label: 'overlapPcr', icon: 'overlapPcr' },
  { method: 'golden_gate', label: 'goldenGate', icon: 'goldenGate' },
] as const;

export interface EditorAnnotationTarget {
  readonly ref: { readonly sequenceId: Identifier; readonly collection: string; readonly id: Identifier };
  readonly annotation: Readonly<Annotation>;
}
export interface EditorMenuContext {
  readonly hit: EditorAnnotationTarget | null;
  readonly boundary: Boundary;
  readonly clientX: number;
  readonly clientY: number;
  readonly toolbar?: { readonly anchor: HTMLElement; readonly exclude: readonly SelectionAction['id'][] };
}
export interface EditorContextSource extends EditorSource {
  readonly selection?: ViewSelection | null;
  readonly readOnly?: boolean;
  readonly copyOptions?: Readonly<Record<string, boolean>>;
  readonly linkView?: DeepLinkView;
}
export type EditorActions = Pick<WorkbenchView, 'onCanonicalSelectionChange' | 'clearPrimerQuery'> & {
  recordEditorEdit: ReturnType<WorkbenchView['getRecordEditorEdit']>;
  recordPrimerEdit: ReturnType<WorkbenchView['getRecordPrimerEdit']>;
  searchPrimerBindings: ReturnType<WorkbenchView['getSearchPrimerBindings']>;
  inspectPrimerBinding: ReturnType<WorkbenchView['getInspectPrimerBinding']>;
};
interface Snapshot extends EditorContextSource { readonly actions: EditorActions }
type OpenState = { kind: 'menu'; source: Snapshot; context: EditorMenuContext }
  | { kind: 'feature'; source: Snapshot; initial: Partial<Annotation> }
  | { kind: 'primer'; source: Snapshot; initial: Partial<Annotation> };
const selectedSpan = (source: EditorContextSource): Span | null => source.selection?.sequenceId === source.sequenceId && source.selection.location
  ? contiguousSpan(source.selection.location, { length: source.molecule.sequence?.length ?? 0, circular: !!source.molecule.circular }) : null;

/** One canonical menu and form host for maps, sequence rows and digest fragments. */
export function useEditorContextMenu(getSource: () => EditorContextSource, actions?: Partial<EditorActions>) {
  const { t } = useTranslation();
  const contextActions = useWorkbenchView();
  const sequenceAnalysis = useContext(SequenceAnalysisContext);
  const provider = useRef(getSource); provider.current = getSource;
  const [state, setState] = useState<OpenState | null>(null);
  const [error, setError] = useState('');
  const prepareLink = contextActions.prepareSelectionLink;
  const [prepared, setPrepared] = useState<{ menu: OpenState; link?: string; reason?: string }>();
  useEffect(() => {
    if (state?.kind !== 'menu' || !prepareLink) return;
    const { source } = state;
    const span = selectedSpan(source);
    if (!span || typeof source.sequenceId !== 'number') return;
    let active = true;
    void prepareLink({ sequenceId: source.sequenceId, span, view: source.linkView,
      context: { length: source.molecule.sequence.length, circular: !!source.molecule.circular } }).then(
      value => { if (active) setPrepared({ menu: state, ...value }); },
      cause => { if (active) setPrepared({ menu: state, reason: errorDisplayMessage(cause) }); },
    );
    return () => { active = false; };
  }, [state, prepareLink]);
  const clipboardSource = useRef<EditorContextSource | null>(null);
  const clipboard = useAnnotatedCopy(() => {
    const source = clipboardSource.current ?? provider.current();
    return { molecule: source.molecule, span: selectedSpan(source), fragment: source.selection?.fragment, copyOptions: source.copyOptions };
  });
  const snapshot = (): Snapshot => ({ ...provider.current(), actions: {
    onCanonicalSelectionChange: actions?.onCanonicalSelectionChange ?? contextActions.onCanonicalSelectionChange,
    recordEditorEdit: actions?.recordEditorEdit ?? contextActions.getRecordEditorEdit(),
    recordPrimerEdit: actions?.recordPrimerEdit ?? contextActions.getRecordPrimerEdit(),
    searchPrimerBindings: actions?.searchPrimerBindings ?? contextActions.getSearchPrimerBindings(),
    inspectPrimerBinding: actions?.inspectPrimerBinding ?? contextActions.getInspectPrimerBinding(),
    clearPrimerQuery: actions?.clearPrimerQuery ?? contextActions.clearPrimerQuery,
  } });
  const close = () => setState(null);
  const copyFrom = (source: EditorContextSource, strand: number) => {
    clipboardSource.current = source;
    try {
      const copied = clipboard.copy(strand);
      if (!copied) setError(t('ui:sequenceText.copyFailed'));
      return copied;
    } finally { clipboardSource.current = null; }
  };
  const editable = (source: Snapshot) => !source.readOnly && !!source.actions.recordEditorEdit;
  // Undefined means the complement cannot be represented by one viewport span.
  const inverseTarget = (source: EditorContextSource): Span | null | undefined => {
    const sequence = source.molecule.sequence;
    if (!sequence?.length) return undefined;
    const length = sequence.length, span = selectedSpan(source);
    if(source.selection?.fragment){
      const inverse=inverseFragmentSelection({sequenceId:source.sequenceId,fragment:source.selection.fragment},source.molecule);
      return inverse===undefined?undefined:inverse?.location?.parts[0]?.span??null;
    }
    if (!span) return { start: 0, end: length };
    if (span.end - span.start === length) return null;
    if (source.molecule.circular) {
      const start = span.end % length;
      return { start, end: start + length - (span.end - span.start) };
    }
    if (span.start === 0) return { start: span.end, end: length };
    if (span.end === length) return { start: 0, end: span.start };
    return undefined;
  };
  const selectInverse = (source: Snapshot) => {
    const span = inverseTarget(source);
    if (span === undefined) return;
    if(source.selection?.fragment){
      const value=inverseFragmentSelection({sequenceId:source.sequenceId,fragment:source.selection.fragment},source.molecule);
      if(value!==undefined){source.actions.onCanonicalSelectionChange(value);close();return;}
    }
    source.actions.onCanonicalSelectionChange?.({ sequenceId: source.sequenceId,
      location: span ? { operator: 'join', parts: [{ span, strand: 0 }] } : null, boundary: null, ...(span ? { activeEnd: 'end' } : {}) });
    close();
  };
  const createAnnotation = (collection: 'features' | 'primers') => {
    const source = snapshot();
    if (!editable(source)) return;
    if (collection === 'features') createFeature(source, source.selection?.sequenceId === source.sequenceId ? source.selection.boundary : undefined);
    else if (!source.molecule.isProtein && source.actions.recordPrimerEdit) createPrimer(source);
  };
  const editAnnotation = (hit: EditorAnnotationTarget) => {
    const source = snapshot();
    if (!editable(source) || hit.ref.sequenceId !== source.sequenceId) return;
    if (hit.ref.collection === 'features') setState({ kind: 'feature', source, initial: hit.annotation });
    else if (hit.ref.collection === 'primers' && source.actions.recordPrimerEdit) setState({ kind: 'primer', source, initial: hit.annotation });
  };
  const createFeature = (source: Snapshot, boundary?: Boundary | null) => setState({ kind: 'feature', source,
    initial: source.selection?.sequenceId === source.sequenceId && source.selection.location
      ? { location: source.selection.location } : boundary ? { location: { operator: 'join', parts: [{ boundary, strand: 0 }] } } : {} });
  const createPrimer = (source: Snapshot, strand?: 1 | -1) => {
    const focus = contextActions.getDocumentViewState()?.read('focus');
    const ref = focus?.items.length === 1 ? focus.items[0] : undefined;
    const collection = MOLECULE_ANNOTATION_COLLECTIONS.find(name => name === ref?.collection);
    // S0 clears annotation focus when the viewport selection changes. Resolve only this source's stored ref.
    const annotation = ref?.stored && ref.sequenceId === source.sequenceId && collection
      ? annotationList(source.molecule[collection]).find(entry => entry.id === ref.id) : undefined;
    const selected = source.selection?.sequenceId === source.sequenceId ? source.selection.location : null;
    const location = strand !== undefined || source.selection?.fragment ? selected : annotation?.location ?? selected;
    const forwardLocation = location && strand !== undefined ? { ...location, parts: location.parts.map(part => ({ ...part, strand: 1 })) } : location;
    const bases = forwardLocation ? extractLocation(source.molecule, forwardLocation) : '';
    const sequence = strand === -1 ? getReverseComplementSequenceString(bases) : bases;
    setState({ kind: 'primer', source, initial: { sequence } });
  };
  const record = async (source: Snapshot, events: EditEvent[]) => {
    const submit = source.actions.recordEditorEdit;
    if (!submit) throw new Error(t('ui:featureEditor.failed'));
    return submit({ targetId: source.sequenceId, baseSequenceData: source.molecule, events,
      ...(typeof source.molecule.sequence === 'string' && { observedSequence: source.molecule.sequence }) });
  };
  const newMaterial=async(source:Snapshot)=>{
    const span=selectedSpan(source);
    if(!span||typeof source.sequenceId!=='number')return;
    close();
    // Workbench command failures are already presented by the runtime's Alert, not this editor's Snackbar.
    await contextActions.commitProjectChange({operation:'previewSelectionMaterial',sequenceId:source.sequenceId,...(source.selection?.fragment?{fragment:source.selection.fragment}:{span})}).catch(() => {});
  };
  const remove = async (source: Snapshot, target: EditorAnnotationTarget) => {
    try {
      await record(source, [{ add: [], update: [], kind: 'annotations', collection: target.ref.collection, remove: [target.ref.id] }]);
      close();
    } catch (cause) { setError(errorDisplayMessage(cause)); }
  };
  let element: ReactElement | null = null;
  if (state?.kind === 'menu') {
    const { source, context } = state;
    const span = selectedSpan(source), canEdit = editable(source);
    const length = source.molecule.sequence?.length ?? 0;
    const target = context.hit;
    const canEditTarget = canEdit && target?.ref.sequenceId === source.sequenceId
      && (target.ref.collection === 'features' || target.ref.collection === 'primers' && !!source.actions.recordPrimerEdit);
    const include = (id: SelectionAction['id']) => !context.toolbar?.exclude.includes(id);
    const preparedLink = prepared?.menu === state ? prepared : undefined;
    const link = preparedLink?.link;
    const copyReason = span ? preparedLink?.reason : t('collab:deepLinks.singleRange');
    const selected = source.selection?.sequenceId === source.sequenceId && source.selection.location;
    const linkItem = prepareLink && selected && (link
      ? <MenuItem onClick={() => {
        close();
        void navigator.clipboard.writeText(link).catch(cause => setError(errorDisplayMessage(cause)));
      }}>{t('collab:deepLinks.copy')}</MenuItem>
      : <Tooltip title={copyReason ?? t('common:loadingState.working')} placement="right" describeChild>
        <span><MenuItem disabled aria-description={copyReason}>{t('collab:deepLinks.copy')}</MenuItem></span>
      </Tooltip>);
    element = <Menu open anchorReference={context.toolbar ? 'anchorEl' : 'anchorPosition'} anchorEl={context.toolbar?.anchor}
      anchorPosition={{ left: context.clientX, top: context.clientY }} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: context.toolbar ? 'right' : 'left' }} onClose={close}>
      {include('copy') && <EditorCopyMenuItem disabled={!span} onClick={() => { copyFrom(source, 1); close(); }} />}
      {linkItem}
      {!source.molecule.isProtein && <EditorCopyMenuItem copyVariant="reverse-complement" disabled={!span} onClick={() => { copyFrom(source, -1); close(); }} />}
      {include('newMaterial')&&!source.molecule.isProtein&&<MenuItem disabled={!span||typeof source.sequenceId!=='number'} onClick={()=>void newMaterial(source)}>{t('ove:newMaterialFromSelection')}</MenuItem>}
      {<MenuItem disabled={!length} onClick={() => {
        source.actions.onCanonicalSelectionChange?.({ sequenceId: source.sequenceId,
          location: { operator: 'join', parts: [{ span: { start: 0, end: source.molecule.sequence?.length ?? 0 }, strand: 0 }] }, boundary: null, activeEnd: 'end' }); close();
      }}>{t('ui:select_all')}</MenuItem>}
      {<MenuItem disabled={inverseTarget(source) === undefined} onClick={() => selectInverse(source)}>{t('ove:selectInverse')}</MenuItem>}
      {include('annotation') && canEdit && <MenuItem onClick={() => createFeature(source, context.boundary)}>{t('ui:featureEditor.titleNew')}</MenuItem>}
      {include('forwardPrimer') && canEdit && !source.molecule.isProtein && source.actions.recordPrimerEdit && <MenuItem onClick={() => createPrimer(source)}>{t('ui:selectionToolbar.forwardPrimer')}</MenuItem>}
      {include('reversePrimer') && canEdit && span && !source.molecule.isProtein && source.actions.recordPrimerEdit && <MenuItem onClick={() => createPrimer(source, -1)}>{t('ui:selectionToolbar.reversePrimer')}</MenuItem>}
      {canEditTarget && target && <MenuItem onClick={() => setState({ kind: target.ref.collection === 'primers' ? 'primer' : 'feature', source, initial: target.annotation })}>{t('ui:edit')}</MenuItem>}
      {canEditTarget && target?.ref.collection === 'features' && <MenuItem onClick={() => {
        const { id: _id, ...annotation } = target.annotation;
        const copy = { ...annotation, ...(annotation.name && { name: t('ui:annotationCopyName', { name: annotation.name }) }) };
        void record(source, prepareAnnotationAdd(source.molecule, [copy]).events).then(close, cause => setError(errorDisplayMessage(cause)));
      }}>{t('ui:duplicate_feature')}</MenuItem>}
      {canEditTarget && target && <MenuItem onClick={() => void remove(source, target)}>{t('ui:delete')}</MenuItem>}
    </Menu>;
  } else if (state?.kind === 'feature') {
    const { source, initial } = state;
    element = <FeatureEditorDialogContent sequenceData={source.molecule} initialValues={initial} hideModal={close}
      upsertFeature={async (annotation: Annotation) => {
        const exists = Object.values(source.molecule.features ?? {}).some(item => item.id === annotation.id);
        return record(source, exists ? [{ add: [], remove: [], kind: 'annotations', collection: 'features', update: [annotation] }]
          : prepareAnnotationAdd(source.molecule, [annotation]).events);
      }} />;
  } else if (state?.kind === 'primer') {
    const { source, initial } = state;
    element = <ManualPrimerDialog sequenceData={{ ...source.molecule, id: source.sequenceId }} initialValues={initial} hideModal={close}
      onSearch={source.actions.searchPrimerBindings} onSave={source.actions.recordPrimerEdit}
      onInspect={(candidate, query) => source.actions.inspectPrimerBinding?.({ sequenceId: source.sequenceId, templateLocation: candidate.templateLocation, query })} onQueryInvalidate={source.actions.clearPrimerQuery} />;
  }
  return {
    open: (context: EditorMenuContext) => setState({ kind: 'menu', source: snapshot(), context }),
    editAnnotation, createAnnotation,
    get operationActions(): SelectionOperationAction[] {
      const source = snapshot();
      if (typeof source.sequenceId !== 'number' || !source.selection) return [];
      const analysis = sequenceAnalysis?.phase === 'ready' && sequenceAnalysis.source.sequenceId === source.sequenceId
        && sequenceAnalysis.source.molecule.sequence === source.molecule.sequence ? sequenceAnalysis.analysis : undefined;
      const selection = structuredClone(source.selection);
      const plans = selectionOperationPlans({ ...source, selection, sequenceId: source.sequenceId, analysis });
      return selectionOperations.flatMap(operation => {
        const plan = plans.find(plan => plan.method === operation.method);
        if (!plan) return [];
        const preparationLabel = (choice: SelectionPreparation) => {
          if (choice.kind === 'primers') {
            const display = toDisplay(choice.span, { length: source.molecule.sequence.length, circular: !!source.molecule.circular });
            return t('collab:selectionOperationContext.primerPair', { forward: choice.names[0], reverse: choice.names[1], ...display });
          }
          return choice.kind === 'restriction' ? t('collab:selectionOperationContext.digest', { enzymes: choice.enzymes.join(', ') }) : t('collab:selectionOperationContext.design');
        };
        const open = (choice: SelectionPreparation) => {
          // This workbench action reports failures through the runtime; do not add a second editor Snackbar.
          void contextActions.openOperationTask(selectionOperationRequest(plan, choice, selection)).catch(() => {});
        };
        return [{ id: operation.method, icon: operation.icon, label: t('ui:selectionToolbar.operations.' + operation.label), enabled: true,
          invoke: () => {
            close();
            if (plan.choices.length === 1) { open(plan.choices[0]); return; }
            void contextActions.requestDecision({ title: t('collab:selectionOperationContext.choosePreparation'),
              options: [...plan.choices.map((choice, index) => ({ value: String(index), label: preparationLabel(choice) })), { value: 'cancel', label: t('ui:cancel') }],
            }).then(value => { const choice = plan.choices.find((_, index) => String(index) === value); if (choice) open(choice); });
          } }];
      });
    },
    get selectionActions(): SelectionAction[] {
      const source = snapshot(), span = selectedSpan(source), canEdit = editable(source);
      const primer = !!span && canEdit && !source.molecule.isProtein && !!source.actions.recordPrimerEdit;
      return [
        { id: 'forwardPrimer', label: t('ui:selectionToolbar.forwardPrimer'), enabled: primer, invoke: () => createPrimer(source, 1) },
        { id: 'reversePrimer', label: t('ui:selectionToolbar.reversePrimer'), enabled: primer, invoke: () => createPrimer(source, -1) },
        { id: 'annotation', label: t('ui:featureEditor.titleNew'), enabled: !!span && canEdit, invoke: () => createFeature(source) },
        { id: 'copy', label: t('ove:copy'), enabled: !!span, invoke: () => { copyFrom(source, 1); close(); } },
        { id: 'newMaterial', label: t('ove:newMaterialFromSelection'), enabled: !!span && !source.molecule.isProtein && typeof source.sequenceId === 'number', invoke: () => { void newMaterial(source); } },
      ];
    },
    get isDialogOpen() { return state?.kind === 'feature' || state?.kind === 'primer'; },
    get isSelectionMoreOpen() { return state?.kind === 'menu' && !!state.context.toolbar; },
    reportError: (message: string) => setError(message),
    selectInverse: () => selectInverse(snapshot()),
    get canSelectInverse() { const source = snapshot(); return !!source.actions.onCanonicalSelectionChange && inverseTarget(source) !== undefined; },
    copy: (strand: number) => copyFrom(provider.current(), strand),
    onCopy: clipboard.onCopy,
    element: <>{element}<Snackbar open={!!error} autoHideDuration={6000} onClose={(_, reason) => { if (reason !== 'clickaway') setError(''); }}><Alert severity="error" onClose={() => setError('')}>{error}</Alert></Snackbar></>,
  };
}
