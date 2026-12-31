import { hasUncommittedSequenceInput } from '../editor/editorComposition';

export const fileShortcuts = [
  { id: 'save', combos: ['ctrl+s', 'meta+s'], label: 'Ctrl/Cmd+S' },
  { id: 'saveAs', combos: ['ctrl+shift+s', 'meta+shift+s'], label: 'Ctrl/Cmd+Shift+S' },
  { id: 'open', combos: ['ctrl+o', 'meta+o'], label: 'Ctrl/Cmd+O' },
];
export const libraryShortcuts = [{ id: 'searchLibrary', combos: ['ctrl+shift+f', 'meta+shift+f'], label: 'Ctrl/Cmd+Shift+F' }];
export const historyShortcuts = [
  { id: 'undo', combos: ['ctrl+z', 'meta+z'], label: 'Ctrl/Cmd+Z' },
  { id: 'redo', combos: ['ctrl+shift+z', 'meta+shift+z', 'ctrl+y', 'meta+y'], label: 'Ctrl/Cmd+Shift+Z / Ctrl/Cmd+Y' },
];
export const sequenceShortcuts = [
  { id: 'newPrimer', combos: ['alt+r'], label: 'Alt+R' },
  { id: 'newFeature', combos: ['alt+t'], label: 'Alt+T' },
  { id: 'find', combos: ['alt+shift+f'], label: 'Alt+Shift+F' },
  { id: 'goTo', combos: ['alt+g'], label: 'Alt+G' },
  { id: 'select', combos: ['alt+shift+s'], label: 'Alt+Shift+S' },
  { id: 'selectInverse', combos: ['alt+shift+e'], label: 'Alt+Shift+E' },
  { id: 'reverseComplementSelection', combos: ['alt+shift+x'], label: 'Alt+Shift+X' },
  { id: 'print', combos: ['alt+p'], label: 'Alt+P' },
  { id: 'viewMap', combos: ['alt+1'], label: 'Alt+1', panel: 'map' },
  { id: 'viewSequence', combos: ['alt+2'], label: 'Alt+2', panel: 'sequence' },
  { id: 'toggleMapLayout', combos: ['alt+3'], label: 'Alt+3', panel: 'map', toggleMapLayout: true },
  { id: 'viewAlignments', combos: ["ctrl+\\","meta+\\"], label: 'Ctrl/Cmd+\\', panel: 'sequencing' },
];
export const helpShortcuts = [{ id: 'help', combos: ['f2'], label: 'F2' }];
export function acceptsSequenceShortcut(event: KeyboardEvent, binding?: { readonly id: string }) {
  if (event.isComposing || event.keyCode === 229 || event.getModifierState?.('AltGraph')
    || document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open], #sequenceInputBubble input')) return false;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.matches('[data-main-find]')) {
    if (hasUncommittedSequenceInput()) return false;
    return binding?.id === 'find' || (target.matches('[data-main-find="hit"]')
      && (binding?.id === 'newPrimer' || binding?.id === 'newFeature'));
  }
  return !target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')
    || target.matches('.clipboard')
    || (target instanceof HTMLTextAreaElement && target.matches('textarea[data-collab-sequence-input]') && target.value === '');
}
