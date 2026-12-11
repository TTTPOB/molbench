import React from 'react';
import type { AnnotationCollection, Span } from '@molbench/protocol/schema';
import type { FragmentSelection } from '@molbench/protocol/fragmentSelection';

import { applyCanonicalSequenceEdit, extractFragmentSelection, physicalWatsonSequence } from '@molbench/utils/canonicalSequenceEdits';
import { sequenceDataFromOve, sequenceDataToOve } from '@molbench/utils/coordinates';

const copyCollections: readonly AnnotationCollection[] = ['features', 'parts'];

type CopiedMolecule = ReturnType<typeof applyCanonicalSequenceEdit>['sequenceData'];
type CopyPayload = { sequenceData?: CopiedMolecule; text: string };
type CopySource = { text: string; molecule?: undefined; span?: undefined; copyOptions?: undefined; fragment?: undefined } | { copyOptions?: Readonly<Record<string, boolean>>; fragment?: FragmentSelection } & ({
  molecule: Parameters<typeof applyCanonicalSequenceEdit>[0];
  span: Span | null | undefined;
} | {
  molecule?: undefined;
  span: null | undefined;
});

export function readAnnotatedClipboard(clipboardData: Pick<DataTransfer, 'getData'>) {
  const rich = clipboardData.getData('application/json');
  return rich ? sequenceDataFromOve(JSON.parse(rich)) : clipboardData.getData('text/plain').replace(/\s+/g, '').toUpperCase();
}

// The source is canonical. The clipboard boundary preserves rich JSON for
// readAnnotatedClipboard and the canonical sequence input's paste handler.
export default function useAnnotatedCopy(getSource: () => CopySource, { keyboard = false } = {}) {
  const provider = React.useRef(getSource);
  provider.current = getSource;
  const captured = React.useRef<CopyPayload | null>(null);
  const clear = React.useCallback(() => { captured.current = null; }, []);
  const extract = React.useCallback((strand: number): CopyPayload | null => {
    const source = provider.current();
    if ('text' in source) return { text: source.text };
    const { molecule, span, fragment, copyOptions = { features: true, parts: true, partialFeatures: true, partialParts: true } } = source;
    if (!molecule || !span) return null;
    const options = {
      excludePartialAnnotations: copyCollections.filter(collection => !copyOptions[collection === 'features' ? 'partialFeatures' : 'partialParts']),
      excludeCollections: copyCollections.filter(collection => !copyOptions[collection]),
    };
    const canonical = fragment ? extractFragmentSelection(molecule, fragment, strand, options) : applyCanonicalSequenceEdit(molecule, {
      kind: 'extract', span, strand, add: [], update: [], remove: [], options,
    }).sequenceData;
    return { sequenceData: canonical, text: fragment ? physicalWatsonSequence(canonical) : canonical.sequence };
  }, []);
  const onCopy = React.useCallback((event: ClipboardEvent | React.ClipboardEvent) => {
    // Native DNA Ctrl+C copies the current strand. Cut supplies its captured span;
    // protein and other menu variants retain their native payloads.
    const keyboardCopy = keyboard && event.type === 'copy';
    const source = provider.current();
    const payload = captured.current || (keyboardCopy && ('text' in source || source.molecule && !source.molecule.isProtein) ? extract(1) : null);
    if (!payload) return;
    try {
      const clipboardData = event.clipboardData;
      if (!clipboardData) throw new TypeError('ClipboardEvent.clipboardData');
      clipboardData.setData('text/plain', payload.text);
      if (payload.sequenceData) clipboardData.setData('application/json', JSON.stringify(sequenceDataToOve(payload.sequenceData)));
      event.preventDefault();
    } finally { clear(); }
  }, [clear, extract, keyboard]);
  const copy = React.useCallback((strand: number) => {
    const molecule = extract(strand);
    if (!molecule) return false;
    const input = document.createElement('textarea');
    input.value = molecule.text; input.style.position = 'fixed'; input.style.opacity = '0';
    const active = document.activeElement;
    document.body.append(input); input.focus({ preventScroll: true }); input.select();
    const write = (event: ClipboardEvent) => {
      captured.current = molecule;
      onCopy(event);
    };
    // Finish the payload on its actual copy target before document observers run.
    input.addEventListener('copy', write, { once: true });
    try { return document.execCommand('copy'); }
    finally { input.removeEventListener('copy', write); input.remove(); if (active instanceof HTMLElement || active instanceof SVGElement) active.focus(); clear(); }
  }, [extract, onCopy, clear]);
  const onCut = React.useCallback((event: ClipboardEvent | React.ClipboardEvent) => {
    captured.current = extract(1);
    onCopy(event);
  }, [extract, onCopy]);
  return { onCopy, onCut, copy };
}
