import type { Annotation, Identifier, Location, Molecule } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import { businessError } from '@molbench/protocol/errors';
import type { AnnotationFocus, DocumentViewState, ViewSelection } from '@molbench/core/editor/viewTypes';
import type { TranslationKind } from '@molbench/core/editor/types';
import { selectionIncludingCleavage, selectionIncludingLocation } from '@molbench/core/editor/interactions';
import { fragmentAnchor, fragmentSelection } from '@molbench/core/editor/fragmentSelection';
import { locationEnvelope } from '@molbench/utils/coordinates';
import { moleculeLength } from '@molbench/utils/sequenceContent';
import { resolvePrimerSelection, type PrimerSelectionProjection } from '@molbench/utils/primerSelection';
import { t } from '@molbench/i18n/runtime';

type Source = { readonly sequenceId: Identifier; readonly molecule: Readonly<Molecule> };
export interface EditorAnnotationTarget {
  readonly ref: { readonly sequenceId: Identifier; readonly collection: string; readonly id: Identifier };
  readonly annotation: Readonly<Annotation>;
  readonly stored: boolean;
  readonly translationKind?: TranslationKind;
  readonly location: Location | null | undefined;
  readonly molecule: Readonly<Molecule>;
}

/** The local hit can be a single residue or boundary, not the whole object. */
export function annotationTarget(source: Source, collection: string, annotation: Annotation,
  location = annotation.location, translationKind?: TranslationKind, id = annotation.id): EditorAnnotationTarget {
  if (id == null) throw businessError('INVALID_ANNOTATIONS');
  const stored = annotation.id != null && (collection === 'features' || collection === 'primers' || collection === 'parts'
    || (collection === 'translations' && translationKind === 'User Created'));
  return { ref: { sequenceId: source.sequenceId, collection, id }, annotation, stored, translationKind, location, molecule: source.molecule };
}

export function locationSelection(sequenceId: Identifier, location: Location | null | undefined, context: CoordinateContext): ViewSelection | null {
  if (!location) return null;
  const boundary = location.parts[0]?.boundary;
  if (boundary) return { sequenceId, location: null, boundary };
  const span = locationEnvelope(location, context);
  return span ? { sequenceId, location: { operator: 'join', parts: [{ span, strand: 0 }] }, boundary: null, activeEnd: 'end' } : null;
}

export function hitSelection(target: EditorAnnotationTarget, paint?: PrimerSelectionProjection, reportError?: (message: string) => void): ViewSelection | null {
  const { molecule, ref, annotation, location } = target;
  const context = { length: moleculeLength(molecule), circular: !!molecule.circular };
  if (ref.collection !== 'primers') return locationSelection(ref.sequenceId, location, context);
  const site = resolvePrimerSelection(annotation, paint, context);
  if (!site.span) { reportError?.(site.message); return null; }
  return { sequenceId: ref.sequenceId, location: { operator: 'join', parts: [{ span: site.span, strand: 0 }] }, boundary: null, activeEnd: 'end' };
}

/** Resolve Shift against the selection before pointer capture, not a pressed overlay. */
export function extendHitSelection(target: EditorAnnotationTarget, selection: ViewSelection, previous: ViewSelection | null | undefined,
  cleavage?: ViewSelection['cleavage'] | null): ViewSelection | null {
  const { molecule, ref: { sequenceId, collection } } = target;
  const context = { length: moleculeLength(molecule), circular: !!molecule.circular };
  if (collection === 'cutsites') {
    if (!cleavage) return null;
    const left = fragmentAnchor(previous, molecule);
    return (left && fragmentSelection(sequenceId, left, cleavage, molecule))
      ?? { sequenceId, ...selectionIncludingCleavage(previous, cleavage, context) };
  }
  return selection.location ? { ...selection, ...selectionIncludingLocation(previous, selection.location, context) } : selection;
}

export function focusedCutsiteId(focus: AnnotationFocus | null | undefined, sequenceId: Identifier | undefined) {
  const id = focus?.items.find(item => item.sequenceId === sequenceId && item.collection === 'cutsites')?.id;
  return id == null ? null : String(id);
}

interface Activation {
  paint?: PrimerSelectionProjection;
  reportError?: (message: string) => void;
  navigation?: Parameters<DocumentViewState['navigate']>[1];
  selection?: ViewSelection | null;
  cleavage?: ViewSelection['cleavage'] | null;
  additive?: boolean;
  previousFocus?: AnnotationFocus | null;
}

export function activateAnnotation(owner: DocumentViewState, target: EditorAnnotationTarget, options: Activation = {}) {
  let selection = options.selection === undefined ? hitSelection(target, options.paint, options.reportError) : options.selection;
  if (!selection && target.ref.collection === 'primers') return;
  if (selection && options.cleavage && selection.boundary) selection = { ...selection, cleavage: options.cleavage };
  if (selection && options.additive) {
    selection = extendHitSelection(target, selection, owner.read('selection'), options.cleavage);
    if (!selection) { options.reportError?.(t('ove:fragmentSelectionUnavailable')); return; }
  }
  if (selection?.fragment) owner.select(selection, 'user');
  else owner.focusAnnotation({ ...target.ref, stored: target.stored }, { selection: selection ?? undefined,
    previous: options.additive ? owner.read('focus') : options.previousFocus });
  if (selection && options.navigation) owner.navigate(selection, options.navigation);
}
