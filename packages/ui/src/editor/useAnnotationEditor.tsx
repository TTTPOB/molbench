import { useContext, useEffect, useRef, useState, type ReactElement } from 'react';
import type { DeepLinkView } from '@molbench/protocol/deepLinks';
import type { AnnotationFocus, DocumentViewState, EditorSource, ViewSelection } from '@molbench/core/editor/viewTypes';
import type { Annotation, Boundary, EditEvent } from '@molbench/protocol/schema';
import { annotationRemovalEvents } from '@molbench/core/editor/annotationFocus';
import { annotationCreationReason, annotationEditKind } from './annotationActions';
import { activateAnnotation, type EditorAnnotationTarget } from './annotationHit';
import SequenceAnalysisContext from './SequenceAnalysisContext';
import { extractLocation } from '@molbench/core/biologicalChecks';
import { annotationList } from '@molbench/core/document/sequenceDataAnnotations';
import { MOLECULE_ANNOTATION_COLLECTIONS } from '@molbench/protocol/schema';
import { prepareAnnotationAdd } from '@molbench/core/sequenceOperations';
import { useTranslation } from '@molbench/i18n';
import {
  useDocumentViewport,
  useEditorChanges,
  useEditorSourceView,
  usePrimerTools,
  type EditorChanges,
  type PrimerTools,
} from '../components/WorkbenchViewContext';
import { FeatureEditorDialogContent } from '../components/annotation/FeatureEditorDialog';
import ManualPrimerDialog from '../components/primers/ManualPrimerDialog';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';

export interface EditorContextSource extends EditorSource {
  readonly selection?: ViewSelection | null;
  readonly readOnly?: boolean;
  readonly copyOptions?: Readonly<Record<string, boolean>>;
  readonly linkView?: DeepLinkView;
}
type EditorActions = Pick<PrimerTools, 'clearPrimerQuery'> & {
  recordEditorEdit: ReturnType<EditorChanges['getRecordEditorEdit']>;
  recordPrimerEdit: ReturnType<PrimerTools['getRecordPrimerEdit']>;
  searchPrimerBindings: ReturnType<PrimerTools['getSearchPrimerBindings']>;
  inspectPrimerBinding: ReturnType<PrimerTools['getInspectPrimerBinding']>;
};
export interface Snapshot extends EditorContextSource {
  readonly actions: EditorActions;
  readonly owner: DocumentViewState | null;
  readonly focus: AnnotationFocus | null;
  readonly published: EditorSource | null;
}
type Dialog = { kind: 'feature' | 'primer'; source: Snapshot; initial: Partial<Annotation> };

/** Shared by the properties panel, toolbar and canvas. No menu or DOM anchor is required. */
export function useAnnotationEditor(getSource: () => EditorContextSource) {
  const { t } = useTranslation();
  const { getRecordEditorEdit, getEditorAccess } = useEditorChanges();
  const { getRecordPrimerEdit, getSearchPrimerBindings, getInspectPrimerBinding, clearPrimerQuery } = usePrimerTools();
  const { getDocumentViewState } = useDocumentViewport();
  const provider = useRef(getSource); provider.current = getSource;
  const owner = getDocumentViewState();
  const [pending, setState] = useState<Dialog | null>(null);
  const { getCurrentEditorSource } = useEditorSourceView();
  const current = useRef({ owner, getCurrentEditorSource });
  current.current = { owner, getCurrentEditorSource };
  const isCurrent = (source: Snapshot) => source.owner?.sceneKey === current.current.owner?.sceneKey
    && source.owner?.documentKey === current.current.owner?.documentKey && source.published === current.current.getCurrentEditorSource();
  const state = pending && isCurrent(pending.source) ? pending : null;
  useEffect(() => { if (pending && !state) setState(null); }, [pending, state]);
  const snapshot = (): Snapshot => ({ ...provider.current(), owner, focus: owner?.read('focus') ?? null, published: getCurrentEditorSource(), actions: {
    recordEditorEdit: getRecordEditorEdit(),
    recordPrimerEdit: getRecordPrimerEdit(),
    searchPrimerBindings: getSearchPrimerBindings(),
    inspectPrimerBinding: getInspectPrimerBinding(),
    clearPrimerQuery,
  } });
  const close = () => setState(null);
  const editable = (source: Snapshot) => !source.readOnly && !!source.actions.recordEditorEdit && !getEditorAccess().annotationBlock;
  const creationReason = (source: Snapshot, collection: 'features' | 'primers') =>
    annotationCreationReason(collection, source, getEditorAccess(), !!source.actions.recordPrimerEdit)
      || (!editable(source) && t('ove:sequenceReadOnly'));
  const createAnnotation = (collection: 'features' | 'primers', source = snapshot(), boundary = source.selection?.sequenceId === source.sequenceId ? source.selection.boundary : undefined) => {
    if (creationReason(source, collection)) return;
    if (collection === 'features') createFeature(source, boundary);
    else createPrimer(source);
  };
  const editKind = (source: Snapshot, hit: EditorAnnotationTarget) => editable(source)
    ? annotationEditKind(source, hit, !!source.actions.recordPrimerEdit) : null;
  const analysis = useContext(SequenceAnalysisContext);
  const selectAnnotation = (source: Snapshot, target: EditorAnnotationTarget, reportError: (message: string) => void) => {
    if (!source.owner || !isCurrent(source)) return;
    const paint = target.ref.collection === 'primers' && analysis?.phase === 'ready' && analysis.source.molecule === target.molecule
      ? analysis.analysis.primers.find(entry => entry.annotation.id === target.ref.id)?.paint : undefined;
    activateAnnotation(source.owner, target, { paint, reportError });
  };
  const editAnnotation = (hit: EditorAnnotationTarget, source = snapshot()) => {
    if (!isCurrent(source)) return;
    const kind = editKind(source, hit);
    if (kind) setState({ kind, source, initial: hit.annotation });
  };
  const createFeature = (source: Snapshot, boundary?: Boundary | null) => setState({ kind: 'feature', source,
    initial: source.selection?.sequenceId === source.sequenceId && source.selection.location
      ? { location: source.selection.location } : boundary ? { location: { operator: 'join', parts: [{ boundary, strand: 0 }] } } : {} });
  const createPrimer = (source: Snapshot, strand?: 1 | -1) => {
    const { focus } = source;
    const ref = focus?.items.length === 1 ? focus.items[0] : undefined;
    const collection = MOLECULE_ANNOTATION_COLLECTIONS.find(name => name === ref?.collection);
    // S0 clears annotation focus when the viewport selection changes. Resolve only this source's stored ref.
    const annotation = ref?.stored && ref.sequenceId === source.sequenceId && collection
      ? annotationList(source.molecule[collection]).find(entry => entry.id === ref.id) : undefined;
    const selected = source.selection?.sequenceId === source.sequenceId ? source.selection.location : null;
    const location = strand !== undefined || source.selection?.fragment ? selected : annotation?.location ?? selected;
    const forwardLocation = location ? { ...location, parts: location.parts.map(part => ({ ...part, strand: 1 })) } : location;
    const bases = forwardLocation ? extractLocation(source.molecule, forwardLocation) : '';
    const sequence = strand === -1 ? getReverseComplementSequenceString(bases) : bases;
    setState({ kind: 'primer', source, initial: { sequence, forward: strand !== -1 } });
  };
  const record = async (source: Snapshot, events: EditEvent[]) => {
    const submit = source.actions.recordEditorEdit;
    if (!submit) throw new Error(t('ui:featureEditor.failed'));
    return submit({ targetId: source.sequenceId, baseSequenceData: source.molecule, events,
      ...(typeof source.molecule.sequence === 'string' && { observedSequence: source.molecule.sequence }) });
  };
  const canRemove = (source: Snapshot, target: EditorAnnotationTarget) => editable(source)
    && target.molecule === source.molecule && target.ref.sequenceId === source.sequenceId && target.stored
    && (target.ref.collection === 'translations' || !!editKind(source, target));
  const removeAnnotations = async (targets: readonly EditorAnnotationTarget[], source = snapshot()) => {
    if (targets.some(target => !canRemove(source, target))) throw new Error(t('collab:business.EDIT_BASIS_CHANGED'));
    const events = annotationRemovalEvents(source.sequenceId, targets.map(({ ref, stored }) => ({ ...ref, stored })));
    if (!await record(source, events)) throw new Error(t('ui:featureEditor.failed'));
  };
  const duplicate = async (source: Snapshot, target: EditorAnnotationTarget) => {
    const { id: _id, ...annotation } = target.annotation;
    const copy = { ...annotation, ...(annotation.name && { name: t('ui:annotationCopyName', { name: annotation.name }) }) };
    if (!await record(source, prepareAnnotationAdd(source.molecule, [copy]).events)) throw new Error(t('ui:featureEditor.failed'));
  };
  let element: ReactElement | null = null;
  if (state?.kind === 'feature') {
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
  return { snapshot, isCurrent, creationReason, editKind, selectAnnotation, editAnnotation, createAnnotation, createPrimer, duplicate, canRemove, removeAnnotations, element };
}
