import { useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent, KeyboardEvent, TextareaHTMLAttributes } from 'react';
import type { EditorSource } from '@molbench/core/editor/viewTypes';
import type { EditEvent, Molecule, Span } from '@molbench/protocol/schema';
import { contiguousSpan } from '@molbench/protocol/coordinates';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { useWorkbenchView } from '../components/WorkbenchViewContext';
import useAnnotatedCopy, { readAnnotatedClipboard } from '../hooks/useAnnotatedCopy';

export interface CanonicalSequenceInputOptions {
  source: EditorSource;
  readOnly: boolean;
  copyOptions?: Readonly<Record<string, boolean>>;
  onNavigateKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
}

/** The input buffer is transient; all accepted edits use the document's existing transaction gate. */
export default function useCanonicalSequenceInput({ source, readOnly: viewportReadOnly, copyOptions, onNavigateKeyDown }: CanonicalSequenceInputOptions) {
  const context = useWorkbenchView();
  const inputHandler = () => viewportReadOnly ? context.getContinuingEditorInput(source.sequenceId) : context.getRecordEditorInput();
  const readOnly = viewportReadOnly && !inputHandler();
  const { t } = useTranslation();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const composing = useRef(false);
  const inputVersion = useRef(0);
  const getSelection = () => context.getDocumentViewState()?.read('selection');
  const selectionSpan = (): Span | null => {
    const selection = getSelection();
    const sequence = source.molecule.sequence;
    return selection?.sequenceId === source.sequenceId && selection.location && typeof sequence === 'string'
      ? contiguousSpan(selection.location, { length: sequence.length, circular: !!source.molecule.circular }) : null;
  };
  const selectedFragment = () => {
    const selection = getSelection();
    return selection?.sequenceId === source.sequenceId ? selection.fragment : undefined;
  };
  const rejectFragmentEdit = () => {
    if (!selectedFragment()) return false;
    setError(t('ove:fragmentClipboard.editRangeRequired'));
    return true;
  };
  const clipboard = useAnnotatedCopy(() => ({ molecule: source.molecule, span: selectionSpan(), fragment: selectedFragment(), copyOptions }), { keyboard: true });
  const fail = (cause: unknown) => setError(errorDisplayMessage(cause));
  const replace = async (insert: string | Molecule, explicitSpan?: Span) => {
    const recordEditorInput = inputHandler();
    if (readOnly || !recordEditorInput || rejectFragmentEdit()) return false;
    const sequence = source.molecule.sequence;
    if (typeof sequence !== 'string') return false;
    const selection = getSelection();
    const span = explicitSpan ?? selectionSpan();
    const boundary = selection?.sequenceId === source.sequenceId ? selection.boundary : null;
    if (!span && (!boundary || selection?.location)) { setError(t('ove:cursorBeforePaste')); return false; }
    let edit: EditEvent;
    if (span) edit = { kind: 'splice', span, insert, add: [], update: [], remove: [] };
    else if (boundary) edit = { kind: 'splice', boundary, insert, add: [], update: [], remove: [] };
    else return false;
    const version = ++inputVersion.current;
    setError('');
    setNotice('');
    try {
      const accepted = await recordEditorInput({ targetId: source.sequenceId, baseSequenceData: source.molecule, events: [edit] });
      if (accepted === false || version !== inputVersion.current) return false;
      const insertedLength = typeof insert === 'string' ? insert.length : insert.sequence?.length;
      if (insertedLength === undefined) return false;
      const start = span ? (span.end > sequence.length ? 0 : span.start) : boundary?.position;
      if (start === undefined) return false;
      context.onCanonicalSelectionChange?.({ sequenceId: source.sequenceId, location: null, boundary: { position: start + insertedLength } }, 'user');
      setValue('');
      if (typeof insert !== 'string' && sequence.length > 0 && (insert.overhang_crick_3prime || insert.overhang_watson_3prime)) {
        setNotice(t('ove:fragmentClipboard.insertedWithoutOverhangs'));
      }
      return true;
    } catch (cause) { fail(cause); return false; }
  };
  const onChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    if (!readOnly && !rejectFragmentEdit()) setValue(event.currentTarget.value);
  };
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation();
    if (value) return;
    event.preventDefault();
    if (readOnly || rejectFragmentEdit()) return;
    try {
      const insert = readAnnotatedClipboard(event.clipboardData);
      if (typeof insert !== 'string' || insert.length) void replace(insert);
    } catch (cause) { fail(cause); }
  };
  const remove = async (forward: boolean, deleteSequence: boolean) => {
    if (readOnly) { setError(t('ove:sequenceReadOnly')); return; }
    if (rejectFragmentEdit()) return;
    const owner = context.getDocumentViewState();
    try {
      if (owner?.read('focus')) { if (!viewportReadOnly) await owner.deleteFocusedAnnotations(deleteSequence); return; }
      const span = selectionSpan();
      if (span) { await replace('', span); return; }
      const selection = getSelection();
      const sequence = source.molecule.sequence;
      const position = selection?.sequenceId === source.sequenceId ? selection.boundary?.position : undefined;
      if (position === undefined || !sequence?.length) return;
      if (forward) {
        if (position < sequence.length) await replace('', { start: position, end: position + 1 });
        else if (source.molecule.circular) await replace('', { start: 0, end: 1 });
      } else if (position > 0) await replace('', { start: position - 1, end: position });
      else if (source.molecule.circular) await replace('', { start: sequence.length - 1, end: sequence.length });
    } catch (cause) { fail(cause); }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const key = event.key.toLowerCase();
    if (event.nativeEvent.isComposing || event.keyCode === 229 || composing.current) return;
    if (key === 'escape' && event.currentTarget.value) {
      event.preventDefault(); event.stopPropagation();
      composing.current = false; setValue(''); setError(''); event.currentTarget.focus({ preventScroll: true }); return;
    }
    if (key === 'enter') {
      event.preventDefault(); event.stopPropagation();
      if (event.currentTarget.value) void replace(event.currentTarget.value.toUpperCase());
      return;
    }
    // File shortcuts must reach the shared guard without submitting the input buffer.
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 's' || key === 'o')) return;
    if (value) { event.stopPropagation(); return; }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
      event.preventDefault(); event.stopPropagation();
      // Native input and its history stay editable on the owning canvas during promotion.
      if (!readOnly) {
        try { void Promise.resolve(key === 'y' || event.shiftKey ? context.onEditorRedo?.() : context.onEditorUndo?.()).catch(fail); } catch (cause) { fail(cause); }
      }
    } else if ((event.ctrlKey || event.metaKey) && !event.altKey && key === 'a') {
      event.preventDefault(); event.stopPropagation();
      const length = source.molecule.sequence?.length;
      if (length) context.onCanonicalSelectionChange?.({ sequenceId: source.sequenceId, location: { operator: 'join', parts: [{ span: { start: 0, end: length }, strand: 0 }] }, boundary: null, activeEnd: 'end' }, 'user');
    } else if (key === 'delete' || key === 'backspace') {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault(); event.stopPropagation();
      if (!event.repeat) void remove(key === 'delete', event.shiftKey);
    } else onNavigateKeyDown?.(event);
  };
  const inputProps: TextareaHTMLAttributes<HTMLTextAreaElement> & { 'data-collab-sequence-input': string } = {
    'data-collab-sequence-input': '', value, readOnly, spellCheck: false, autoComplete: 'off', autoCapitalize: 'off',
    onChange, onPaste, onCopy: event => { event.stopPropagation(); if (!value) clipboard.onCopy(event); },
    onCut: event => {
      event.stopPropagation();
      if (value) return;
      if (rejectFragmentEdit()) { event.preventDefault(); return; }
      clipboard.onCut(event); if (!readOnly && selectionSpan()) void replace('');
    },
    onKeyDown, onCompositionStart: () => { composing.current = true; },
    onCompositionEnd: () => { composing.current = false; },
    onBlur: () => { composing.current = false; },
  };
  return { inputProps, error, clearError: () => setError(''), notice, clearNotice: () => setNotice('') };
}
