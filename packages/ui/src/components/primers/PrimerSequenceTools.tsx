import { ReverseComplementIcon } from '../OperationTypeIcon';
import React from 'react';
import { Alert, Button, Paper, Popper, Tooltip } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';

type SequenceInput = HTMLInputElement | HTMLTextAreaElement;
type Selection = { start: number; end: number; direction: 'forward' | 'backward' | 'none'; rect: DOMRect };

/** Text controls do not expose Range geometry. Mirror only the displayed text, never DNA analysis. */
function selectionRect(input: SequenceInput): DOMRect {
  const bounds = input.getBoundingClientRect(), style = getComputedStyle(input), mirror = document.createElement('div');
  for (const property of ['box-sizing', 'font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing', 'line-height', 'text-align', 'text-transform', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-style']) {
    mirror.style.setProperty(property, style.getPropertyValue(property));
  }
  Object.assign(mirror.style, { position: 'fixed', visibility: 'hidden', pointerEvents: 'none', left: '0', top: '0', width: bounds.width + 'px', whiteSpace: input instanceof HTMLTextAreaElement ? 'pre-wrap' : 'pre', overflowWrap: 'break-word' });
  const active = input.selectionDirection === 'backward' ? input.selectionStart : input.selectionEnd;
  mirror.textContent = input.value.slice(0, active ?? 0);
  const marker = document.createElement('span'); marker.textContent = '\u200b'; mirror.append(marker);
  document.body.append(mirror);
  const point = marker.getBoundingClientRect(), origin = mirror.getBoundingClientRect();
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
  const left = Math.max(bounds.left, Math.min(bounds.right, bounds.left + point.left - origin.left - input.scrollLeft));
  const top = input instanceof HTMLInputElement ? bounds.bottom - lineHeight : Math.max(bounds.top, Math.min(bounds.bottom - lineHeight, bounds.top + point.top - origin.top - input.scrollTop));
  mirror.remove();
  return new DOMRect(left, top, 0, lineHeight);
}

export function replacePrimerInputText(input: SequenceInput, start: number, end: number, replacement: string, direction: 'forward' | 'backward' | 'none' = 'none'): boolean {
  const selected = input.value.slice(start, end);
  input.focus({ preventScroll: true }); input.setSelectionRange(start, end, direction);
  if (replacement !== selected && !document.execCommand('insertText', false, replacement)) return false;
  input.setSelectionRange(start, start + replacement.length, direction);
  return true;
}

/** Native insertText preserves the control's own undo stack and its ordinary input/validation path. */
export default function PrimerSequenceTools({ inputRef, value, disabled = false }: { inputRef: React.RefObject<SequenceInput | null>; value: string; disabled?: boolean }) {
  const { t } = useTranslation('ui');
  const toolbar = React.useRef<HTMLDivElement>(null);
  const [selection, setSelection] = React.useState<Selection | null>(null);
  const [failed, setFailed] = React.useState(false);
  const dismissed = React.useRef('');
  React.useEffect(() => {
    const input = inputRef.current;
    if (!input || disabled) { setSelection(null); return; }
    const update = (event?: Event) => {
      if (toolbar.current?.contains(document.activeElement)) return;
      if (event?.type === 'pointerup' || (event instanceof KeyboardEvent && event.key !== 'Escape')) dismissed.current = '';
      const start = input.selectionStart ?? 0, end = input.selectionEnd ?? 0;
      if (document.activeElement !== input || start === end || dismissed.current === start + ':' + end) { setSelection(null); return; }
      dismissed.current = '';
      setSelection({ start, end, direction: input.selectionDirection ?? 'none', rect: selectionRect(input) });
    };
    document.addEventListener('selectionchange', update); document.addEventListener('focusin', update);
    input.addEventListener('select', update); input.addEventListener('keyup', update); input.addEventListener('pointerup', update);
    window.addEventListener('resize', update); document.addEventListener('scroll', update, true);
    update();
    return () => {
      document.removeEventListener('selectionchange', update); document.removeEventListener('focusin', update);
      input.removeEventListener('select', update); input.removeEventListener('keyup', update); input.removeEventListener('pointerup', update);
      window.removeEventListener('resize', update); document.removeEventListener('scroll', update, true);
    };
  }, [inputRef, value, disabled]);
  const transform = (convert: (sequence: string) => string) => {
    const input = inputRef.current;
    if (!input || !selection) return;
    const start = input.selectionStart ?? selection.start, end = input.selectionEnd ?? selection.end;
    const direction = input.selectionDirection ?? selection.direction, selected = input.value.slice(start, end), replacement = convert(selected);
    setFailed(!replacePrimerInputText(input, start, end, replacement, direction));
  };
  const anchor = React.useMemo(() => selection ? { getBoundingClientRect: () => selection.rect } : null, [selection]);
  return <>
    {failed && <Alert severity="error" onClose={() => setFailed(false)}>{t('primerSelection.editFailed')}</Alert>}
    <Popper open={!!selection && !disabled} anchorEl={anchor} placement="bottom-start" disablePortal sx={{ zIndex: theme => theme.zIndex.modal + 1 }} modifiers={[{ name: 'offset', options: { offset: [0, 6] } }]}>
      <Paper ref={toolbar} role="toolbar" aria-label={t('primerSelection.toolbar')} elevation={3} onMouseDown={event => event.preventDefault()} onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault(); event.stopPropagation();
          const input = inputRef.current;
          dismissed.current = input ? input.selectionStart + ':' + input.selectionEnd : '';
          setSelection(null); inputRef.current?.focus({ preventScroll: true });
        }
      }} sx={{ display: 'flex', flexWrap: 'wrap', maxWidth: 'calc(100vw - 16px)', p: .25, border: 1, borderColor: 'divider', borderRadius: 1 }}>
        <Tooltip title={t('primerSelection.uppercaseHelp')}><Button size="small" type="button" aria-label={t('primerSelection.uppercase')} onClick={() => transform(text => text.toUpperCase())}>{t('primerSelection.uppercase')}</Button></Tooltip>
        <Tooltip title={t('primerSelection.lowercaseHelp')}><Button size="small" type="button" aria-label={t('primerSelection.lowercase')} onClick={() => transform(text => text.toLowerCase())}>{t('primerSelection.lowercase')}</Button></Tooltip>
        <Tooltip title={t('primerSelection.reverseComplementHelp')}><span><Button startIcon={<ReverseComplementIcon />} size="small" type="button" aria-label={t('primerSelection.reverseComplement')} disabled={!selection || !dnaNonEmpty.test(value.slice(selection.start, selection.end))} onClick={() => transform(getReverseComplementSequenceString)}>{t('primerSelection.reverseComplement')}</Button></span></Tooltip>
      </Paper>
    </Popper>
  </>;
}
