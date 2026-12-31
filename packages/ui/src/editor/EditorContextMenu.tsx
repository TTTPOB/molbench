import { operationChoices } from '../components/OperationTypeIcon';
import { useContext, useEffect, useRef, useState } from 'react';
import { ContextMenuSurface } from './ContextMenuSurface';
import { AnnotationMenuItems } from './AnnotationMenuItems';
import SequenceAnalysisContext from './SequenceAnalysisContext';
import { selectionOperationPlans, selectionOperationRequest, type SelectionPreparation } from '@molbench/core/operations/selectionOperationContext';
import type { ReactElement } from 'react';
import type { ViewSelection } from '@molbench/core/editor/viewTypes';
import type { Boundary, Span } from '@molbench/protocol/schema';
import type { EditorAnnotationTarget } from './annotationHit';
import { resolveSequenceSelection, selectedSequenceSpan } from './sequenceSelectionCommands';
import { splitSpan, toDisplay } from '@molbench/protocol/coordinates';
import { useAnnotationEditor, type EditorContextSource, type Snapshot } from './useAnnotationEditor';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { Alert, Menu, MenuItem, Snackbar, Tooltip, type MenuItemProps } from '@mui/material';
import {
  useDecisions,
  useProjectChanges,
  useSelectionActions,
  useTaskLaunch,
} from '../components/WorkbenchViewContext';
import useAnnotatedCopy from '../hooks/useAnnotatedCopy';

/** The same copy entries serve editable sequence views and read-only alignment rows. */
export function EditorCopyMenuItem({ copyVariant = 'copy', ...props }: MenuItemProps & { copyVariant?: 'copy' | 'reverse-complement' | 'gapped' }) {
  const { t } = useTranslation();
  return <MenuItem {...props}>{t(copyVariant === 'gapped' ? 'ui:alignmentView.copyWithGaps' : copyVariant === 'reverse-complement' ? 'ove:copyReverseComplement' : 'ove:copy')}</MenuItem>;
}

export interface SelectionAction {
  readonly reason?: string;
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

export interface EditorMenuContext {
  readonly hit: EditorAnnotationTarget | null;
  readonly boundary: Boundary;
  readonly clientX: number;
  readonly clientY: number;
  readonly linkView?: EditorContextSource['linkView'];
  readonly toolbar?: { readonly anchor: HTMLElement; readonly exclude: readonly SelectionAction['id'][] };
}
type OpenState = { source: Snapshot; context: EditorMenuContext };
const selectedSpan = (source: EditorContextSource): Span | null => selectedSequenceSpan(source.selection ?? null, source).span;

/** One canonical menu and form host for maps, sequence rows and digest fragments. */
export function useEditorContextMenu(getSource: () => EditorContextSource) {
  const { t } = useTranslation();
  const { prepareSelectionLink: prepareLink } = useSelectionActions();
  const { commitProjectChange } = useProjectChanges();
  const { openOperationTask } = useTaskLaunch();
  const { requestDecision } = useDecisions();
  const sequenceAnalysis = useContext(SequenceAnalysisContext);
  const provider = useRef(getSource); provider.current = getSource;
  const editor = useAnnotationEditor(getSource);
  const { snapshot, isCurrent, creationReason, editAnnotation, createAnnotation, createPrimer, element: dialog } = editor;
  const [pending, setState] = useState<OpenState | null>(null);
  const state = pending && !dialog && isCurrent(pending.source) ? pending : null;
  useEffect(() => { if (pending && !state) setState(null); }, [pending, state]);
  const [error, setError] = useState('');
  const [prepared, setPrepared] = useState<{ menu: OpenState; link?: string; reason?: string }>();
  useEffect(() => {
    if (!state || state.context.hit || !prepareLink) return;
    const { source } = state;
    const span = selectedSpan(source);
    if (!span || typeof source.sequenceId !== 'number') return;
    let active = true;
    void prepareLink({ sequenceId: source.sequenceId, span, view: state.context.linkView ?? source.linkView,
      context: { length: source.molecule.sequence.length, circular: !!source.molecule.circular } }).then(
      value => { if (active) setPrepared({ menu: state, ...value }); },
      cause => { if (active) setPrepared({ menu: state, reason: errorDisplayMessage(cause) }); },
    );
    return () => { active = false; };
  }, [state, prepareLink]);
  const clipboardSource = useRef<EditorContextSource | null>(null);
  const clipboard = useAnnotatedCopy(() => {
    const source = clipboardSource.current ?? provider.current();
    return { molecule: source.molecule, span: selectedSpan(source), fragment: source.selection?.sequenceId === source.sequenceId ? source.selection.fragment : undefined, copyOptions: source.copyOptions };
  });
  const close = () => setState(null);
  const copyFrom = (source: EditorContextSource, strand: number) => {
    clipboardSource.current = source;
    try {
      const copied = clipboard.copy(strand);
      if (!copied) setError(t('ui:sequenceText.copyFailed'));
      return copied;
    } finally { clipboardSource.current = null; }
  };
  const select = (source: Snapshot, intent: 'selectAll' | 'selectInverse') => {
    const result = resolveSequenceSelection(intent, source, source.selection ?? null);
    if (result.reason !== false) return;
    source.owner?.select(result.selection, 'user');
    close();
  };
  const selectionCommands = (source: Snapshot) => {
    const { span, error } = selectedSequenceSpan(source.selection ?? null, source);
    const rangeReason = error || (!span && t('collab:sequenceToolCommands.selectContinuousRange'));
    const materialReason = rangeReason || (source.molecule.isProtein && t('collab:sequenceToolCommands.dnaRequired'))
      || (typeof source.sequenceId !== 'number' && t('collab:sequenceToolCommands.materialMismatch'));
    const copy = (strand: number) => { if (!rangeReason) { copyFrom(source, strand); close(); } };
    const newMaterial = async () => {
      if (materialReason || !span || typeof source.sequenceId !== 'number' || !isCurrent(source)) return;
      close();
      // The runtime already presents command failures in its Alert.
      await commitProjectChange({ operation: 'previewSelectionMaterial', sequenceId: source.sequenceId,
        ...(source.selection?.fragment ? { fragment: source.selection.fragment } : { span }) }).catch(() => {});
    };
    return { span, rangeReason, materialReason, copy, newMaterial };
  };
  let element: ReactElement | null = null;
  if (state?.context.hit) {
    const { source, context } = state;
    element = <ContextMenuSurface position={{ left: context.clientX, top: context.clientY }} onClose={close}>
      <AnnotationMenuItems target={state.context.hit} source={source} editor={editor} close={close} reportError={setError} />
    </ContextMenuSurface>;
  } else if (state) {
    const { source, context } = state;
    const { span, rangeReason, materialReason, copy, newMaterial } = selectionCommands(source);
    const all = resolveSequenceSelection('selectAll', source, source.selection ?? null);
    const inverse = resolveSequenceSelection('selectInverse', source, source.selection ?? null);
    const canCreatePrimer = !creationReason(source, 'primers');
    const include = (id: SelectionAction['id']) => !context.toolbar?.exclude.includes(id);
    const preparedLink = prepared?.menu === state ? prepared : undefined;
    const link = preparedLink?.link;
    const copyReason = span ? preparedLink?.reason : t('collab:deepLinks.singleRange');
    const selected = source.selection?.sequenceId === source.sequenceId && source.selection.location;
    const linkItem = prepareLink && selected && (link
      ? <MenuItem key="link" onClick={() => {
        close();
        void navigator.clipboard.writeText(link).catch(cause => setError(errorDisplayMessage(cause)));
      }}>{t('collab:deepLinks.copy')}</MenuItem>
      : <Tooltip key="link" title={copyReason ?? t('common:loadingState.working')} placement="right" describeChild>
        <span><MenuItem disabled aria-description={copyReason}>{t('collab:deepLinks.copy')}</MenuItem></span>
      </Tooltip>);
    const items = [
      selected && include('copy') && <EditorCopyMenuItem key="copy" disabled={!!rangeReason} aria-description={rangeReason || undefined} onClick={() => copy(1)} />,
      linkItem,
      selected && !source.molecule.isProtein && <EditorCopyMenuItem key="reverse" copyVariant="reverse-complement" disabled={!!rangeReason} aria-description={rangeReason || undefined} onClick={() => copy(-1)} />,
      selected && include('newMaterial') && !source.molecule.isProtein && <MenuItem key="material" disabled={!!materialReason} aria-description={materialReason || undefined} onClick={() => void newMaterial()}>{t('ove:newMaterialFromSelection')}</MenuItem>,
      <MenuItem key="all" disabled={!!all.reason} aria-description={all.reason || undefined} onClick={() => select(source, 'selectAll')}>{t('ui:select_all')}</MenuItem>,
      selected && <MenuItem key="inverse" disabled={!!inverse.reason} aria-description={inverse.reason || undefined} onClick={() => select(source, 'selectInverse')}>{t('ove:selectInverse')}</MenuItem>,
      include('annotation') && !creationReason(source, 'features') && <MenuItem key="feature" onClick={() => createAnnotation('features', source, context.boundary)}>{t('ui:featureEditor.titleNew')}</MenuItem>,
      canCreatePrimer && !context.toolbar && <MenuItem key="primer" onClick={() => createAnnotation('primers', source)}>{t('ui:create_primer')}</MenuItem>,
    ];
    element = context.toolbar
      ? <Menu open anchorEl={context.toolbar.anchor} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }} onClose={close}>{items}</Menu>
      : <ContextMenuSurface position={{ left: context.clientX, top: context.clientY }} onClose={close}>{items}</ContextMenuSurface>;
  }
  return {
    open: (context: EditorMenuContext, range?: ViewSelection) => {
      const source = snapshot();
      if (context.hit || context.toolbar) { setState({ source, context }); return; }
      const { selection, molecule, sequenceId } = source;
      const coordinates = { length: molecule.sequence.length, circular: !!molecule.circular };
      const point = context.boundary.position;
      const inside = selection?.sequenceId === sequenceId && selection.location?.parts.some(({ span }) =>
        span && splitSpan(span, coordinates).some(part => part.start <= point && point <= part.end));
      // A context click must not move the viewport selection to the clicked range or caret.
      const target = range ?? (inside ? selection : { sequenceId, boundary: context.boundary, location: null });
      setState({ source: { ...source, selection: target, focus: target === selection ? source.focus : null }, context });
    },
    editAnnotation,
    get operationActions(): SelectionOperationAction[] {
      const source = snapshot();
      if (typeof source.sequenceId !== 'number' || !source.selection) return [];
      const analysis = sequenceAnalysis?.phase === 'ready' && sequenceAnalysis.source.sequenceId === source.sequenceId
        && sequenceAnalysis.source.molecule === source.molecule ? sequenceAnalysis.analysis : undefined;
      const selection = structuredClone(source.selection);
      const plans = selectionOperationPlans({ ...source, selection, sequenceId: source.sequenceId, analysis });
      return operationChoices.flatMap(operation => {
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
          if (!isCurrent(source)) { setError(t('collab:business.EDIT_BASIS_CHANGED')); return; }
          void openOperationTask(selectionOperationRequest(plan, choice, selection)).catch(() => {});
        };
        return [{ id: operation.method, icon: operation.icon, label: t('ui:selectionToolbar.operations.' + operation.label), enabled: true,
          invoke: () => {
            close();
            if (plan.choices.length === 1) { open(plan.choices[0]); return; }
            void requestDecision({ title: t('collab:selectionOperationContext.choosePreparation'),
              options: [...plan.choices.map((choice, index) => ({ value: String(index), label: preparationLabel(choice) })), { value: 'cancel', label: t('ui:cancel') }],
            }).then(value => { const choice = plan.choices.find((_, index) => String(index) === value); if (choice) open(choice); });
          } }];
      });
    },
    get selectionActions(): SelectionAction[] {
      const source = snapshot();
      const { rangeReason, materialReason, copy, newMaterial } = selectionCommands(source);
      const primer = rangeReason || creationReason(source, 'primers');
      const feature = rangeReason || creationReason(source, 'features');
      return [
        { id: 'forwardPrimer', label: t('ui:selectionToolbar.forwardPrimer'), enabled: !primer, reason: primer || undefined, invoke: () => createPrimer(source, 1) },
        { id: 'reversePrimer', label: t('ui:selectionToolbar.reversePrimer'), enabled: !primer, reason: primer || undefined, invoke: () => createPrimer(source, -1) },
        { id: 'annotation', label: t('ui:featureEditor.titleNew'), enabled: !feature, reason: feature || undefined, invoke: () => createAnnotation('features', source) },
        { id: 'copy', label: t('ove:copy'), enabled: !rangeReason, reason: rangeReason || undefined, invoke: () => copy(1) },
        { id: 'newMaterial', label: t('ove:newMaterialFromSelection'), enabled: !materialReason, reason: materialReason || undefined, invoke: newMaterial },
      ];
    },
    get isDialogOpen() { return !!dialog; },
    get isSelectionMoreOpen() { return !!state?.context.toolbar; },
    reportError: (message: string) => setError(message),
    selectInverse: () => select(snapshot(), 'selectInverse'),
    get inverseReason() { const source = snapshot(); return resolveSequenceSelection('selectInverse', source, source.selection ?? null).reason; },
    copy: (strand: number) => copyFrom(provider.current(), strand),
    onCopy: clipboard.onCopy,
    element: <>{dialog}{element}<Snackbar open={!!error} autoHideDuration={6000} onClose={(_, reason) => { if (reason !== 'clickaway') setError(''); }}><Alert severity="error" onClose={() => setError('')}>{error}</Alert></Snackbar></>,
  };
}
