import { inverseFragmentSelection } from '@molbench/core/editor/fragmentSelection';
import type { EditorSource, ViewSelection } from '@molbench/core/editor/viewTypes';
import { errorDisplayMessage, t } from '@molbench/i18n';
import { CoordinateError, contiguousSpan } from '@molbench/protocol/coordinates';
import type { Span } from '@molbench/protocol/schema';

export function selectedSequenceSpan(selection: ViewSelection | null, source: EditorSource): { span: Span | null; error: string | false } {
  if (!selection?.location || selection.sequenceId !== source.sequenceId || !selection.location.parts.some(part => part.span)) return { span: null, error: false };
  try {
    const span = contiguousSpan(selection.location, { length: source.molecule.sequence.length, circular: !!source.molecule.circular });
    return { span, error: span ? false : t('collab:sequenceToolCommands.selectContinuousRange') };
  }
  catch (cause) { if (cause instanceof CoordinateError) return { span: null, error: errorDisplayMessage(cause) }; throw cause; }
}

type SelectionResult = { selection: ViewSelection; reason: false } | { reason: string; selection?: never };

/** Resolve against the initiating material without changing the viewport or navigating. */
export function resolveSequenceSelection(intent: 'selectAll' | 'selectInverse', source: EditorSource, selection: ViewSelection | null): SelectionResult {
  const { sequenceId, molecule } = source;
  const length = molecule.sequence.length;
  if (!length) return { reason: t('collab:shared.noBases') };
  const select = (span: Span | null): SelectionResult => ({ reason: false, selection: { sequenceId,
    location: span ? { operator: 'join', parts: [{ span, strand: 0 }] } : null, boundary: null, ...(span ? { activeEnd: 'end' } : {}) } });
  if (intent === 'selectAll' || !selection) return select({ start: 0, end: length });
  if (selection.sequenceId !== sequenceId) return { reason: t('collab:sequenceToolCommands.materialMismatch') };
  const unsupported = () => ({ reason: t('ui:editorStatus.inverseUnsupported') });
  if (selection.fragment) {
    const inverse = inverseFragmentSelection({ sequenceId, fragment: selection.fragment }, molecule);
    if (inverse === undefined) return unsupported();
    return inverse ? { reason: false, selection: inverse } : select(null);
  }
  const { span, error } = selectedSequenceSpan(selection, source);
  if (error) return { reason: error };
  if (!span) return select({ start: 0, end: length });
  if (span.end - span.start === length) return select(null);
  if (molecule.circular) {
    const start = span.end % length;
    return select({ start, end: start + length - (span.end - span.start) });
  }
  if (span.start === 0) return select({ start: span.end, end: length });
  if (span.end === length) return select({ start: 0, end: span.start });
  return unsupported();
}
