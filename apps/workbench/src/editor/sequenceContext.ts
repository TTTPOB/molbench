import { t } from '@molbench/i18n';
import { contiguousSpan } from '@molbench/protocol/coordinates';
import { freezeSequenceReference } from '@molbench/core/editor/reference';
import type { EditorSource, ViewSelection } from '@molbench/core/editor/viewTypes';

/** Freeze the explicitly selected canonical fragment, never an editor handle or a project entity. */
export function pinSequenceReference(source: EditorSource | null | undefined, selection: ViewSelection | null | undefined, sourceName?: string | null) {
  const molecule = source?.molecule;
  const span = molecule && selection?.sequenceId === source.sequenceId && selection.location
    ? contiguousSpan(selection.location, { length: molecule.sequence.length, circular: !!molecule.circular }) : null;
  if (!molecule || !span || span.end <= span.start) throw Object.assign(new Error(t('collab:sequenceContext.selectBeforePin')), { code: 'SEQUENCE_CONTEXT_SELECT_BEFORE_PIN' });
  return freezeSequenceReference(molecule, span, sourceName || molecule.name || t('collab:business.CURRENT_MATERIAL_LABEL'));
}
