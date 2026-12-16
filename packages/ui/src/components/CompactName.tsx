import React, { useLayoutEffect, useRef } from 'react';
import { Typography } from '@mui/material';

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

let canvas: CanvasRenderingContext2D | null | undefined;
let observer: ResizeObserver | undefined;
let visibility: IntersectionObserver | undefined;
type Fit = () => (() => void) | undefined;
const watched = new WeakMap<Element, (width: number) => Fit>();
const visible = new WeakMap<Element, (intersects: boolean) => Fit>();

function watchWidth(element: Element, record: (width: number) => Fit) {
  observer ??= new ResizeObserver(entries => {
    const updates = new Set<Fit>();
    // Consume sizes from the same layout before any label computes its display text.
    for (const entry of entries) {
      const update = watched.get(entry.target)?.(entry.contentRect.width);
      if (update) updates.add(update);
    }
    const changes = Array.from(updates, compute => compute());
    for (const apply of changes) apply?.();
  });
  const shared = observer;
  watched.set(element, record);
  shared.observe(element);
  return () => { shared.unobserve(element); watched.delete(element); };
}

function watchVisibility(element: Element, record: (intersects: boolean) => Fit) {
  visibility ??= new IntersectionObserver(entries => {
    const changes = entries.map(entry => visible.get(entry.target)?.(entry.isIntersecting)());
    for (const apply of changes) apply?.();
  });
  const shared = visibility;
  visible.set(element, record);
  shared.observe(element);
  return () => { shared.unobserve(element); visible.delete(element); };
}

/** Keep the full text in the accessible name and only shorten its visible copy. */
export default function CompactName({ name, bold = false, title, variant = 'body2' }: { name: string; bold?: boolean; title?: string; variant?: 'body2' | 'inherit' }) {
  const slot = useRef<HTMLSpanElement>(null);
  const full = useRef<HTMLElement>(null);
  const visual = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const container = slot.current, original = full.current, overlay = visual.current;
    if (!container || !original || !overlay || typeof IntersectionObserver === 'undefined') return;
    // Update the visual projection without scheduling 500 React renders during a sidebar drag.
    const apply = (text: string) => {
      overlay.textContent = text;
      original.style.opacity = text ? '0' : '';
    };
    apply('');
    const changed = (text: string) => text === overlay.textContent ? undefined : () => apply(text);
    let width = 0, fullWidth = 0, intersects = false;
    let parts: string[] | undefined;
    let font: { value: string; letterSpacing: string; wordSpacing: string } | undefined;
    const update = () => {
      if (!intersects) return;
      if (fullWidth <= width) return changed('');
      canvas ??= document.createElement('canvas').getContext('2d');
      if (!canvas) return;
      if (!font) {
        const css = getComputedStyle(original);
        font = { value: `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`,
          letterSpacing: css.letterSpacing === 'normal' ? '0px' : css.letterSpacing,
          wordSpacing: css.wordSpacing === 'normal' ? '0px' : css.wordSpacing };
      }
      canvas.font = font.value;
      canvas.letterSpacing = font.letterSpacing;
      canvas.wordSpacing = font.wordSpacing;
      parts ??= Array.from(segmenter.segment(name), part => part.segment);
      let text = '…', low = 2, high = parts.length - 1;
      while (low <= high) {
        const size = Math.floor((low + high) / 2);
        // Keep slightly more of the end, where version identifiers and extensions tend to be.
        const tail = Math.min(size - 1, Math.ceil(size * .55));
        const candidate = parts.slice(0, size - tail).join('') + '…' + parts.slice(-tail).join('');
        if (canvas.measureText(candidate).width <= width - 1) {
          text = candidate;
          low = size + 1;
        } else high = size - 1;
      }
      return changed(text);
    };
    const stopSlot = watchWidth(container, value => { width = value; return update; });
    const stopFull = watchWidth(original, value => { fullWidth = value; font = undefined; return update; });
    const stopVisibility = watchVisibility(container, value => { intersects = value; return update; });
    return () => { stopSlot(); stopFull(); stopVisibility(); };
  }, [name, bold, variant]);
  return <Typography ref={slot} component="span" variant={variant} fontWeight={bold ? 600 : 'inherit'} title={title}
    sx={{ display: 'block', position: 'relative', flex: '1 1 auto', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textAlign: 'start' }}>
    <bdi ref={full} style={{ display: 'inline-block' }}>{name}</bdi>
    <bdi ref={visual} aria-hidden="true" style={{ position: 'absolute', insetInlineStart: 0, top: 0, userSelect: 'none' }} />
  </Typography>;
}
