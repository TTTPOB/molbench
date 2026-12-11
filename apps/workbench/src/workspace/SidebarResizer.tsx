import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from '@molbench/i18n';
import { notifyLayoutResize } from '@molbench/ui/hooks/useSettledSize';
import useResizeDrag from '@molbench/ui/hooks/useResizeDrag';


export function useMeasuredWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(window.innerWidth);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const next = element.getBoundingClientRect().width;
      if (next > 0) setWidth(next);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element); measure();
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

type Props = {
  side: 'left' | 'right'; controls: string; label: string;
  width: number; min: number; max: number; onResize: (width: number) => void;
};

// Both sidebars use the same pointer-capture and keyboard resizing behavior.
export default function SidebarResizer({ side, controls, label, width, min, max, onResize }: Props) {
  const { t } = useTranslation('common');
  const self = useRef<HTMLDivElement>(null);
  const workbench = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => () => workbench.current?.removeAttribute('data-resizing'), []);
  const [resizing, setResizing] = useState(false);
  const direction = side === 'left' ? 1 : -1;
  const resize = (next: number, scope = self.current?.parentElement) => {
    if (scope) notifyLayoutResize(scope);
    onResize(Math.round(Math.min(max, Math.max(min, next))));
  };
  const drag = useResizeDrag<number>({
    move: (dx, start) => resize(start + dx * direction),
    end: (_dx, start, cancelled) => {
      workbench.current?.removeAttribute('data-resizing'); setResizing(false);
      if (cancelled) resize(start);
    },
  });
  return <div ref={self} className={'workbench-sidebar-resizer workbench-' + (side === 'left' ? 'resources' : 'context') + '-resizer'}
    role="separator" tabIndex={0} aria-label={label} aria-orientation="vertical" aria-controls={controls}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={width} aria-valuetext={t('pixels', { count: width })}
    title={label} aria-description={t('resizeKeyboard')} data-resizing={resizing}
    onKeyDown={event => {
      const step = event.shiftKey ? 40 : 10;
      const values: Partial<Record<string, number>> = { ArrowLeft: width - step * direction, ArrowRight: width + step * direction, Home: min, End: max };
      const next = values[event.key];
      if (next === undefined) return;
      event.preventDefault(); event.stopPropagation(); resize(next, event.currentTarget.parentElement ?? event.currentTarget);
    }}
    onPointerDown={event => {
      if (!drag.start(event, width)) return;
      event.currentTarget.focus();
      // Change the root only at drag boundaries, not when arbitrary descendants mount.
      workbench.current = event.currentTarget.closest<HTMLElement>('.cloning-workbench');
      workbench.current?.setAttribute('data-resizing', '');
      setResizing(true);
    }}
    {...drag.handlers}
    onClick={event => event.stopPropagation()} />;
}
