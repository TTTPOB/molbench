import { useCallback, useEffect, useRef, useState } from 'react';

export function useDocumentTabOverview() {
  const [anchor, setAnchor] = useState<{ key: string; element: HTMLElement } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = useCallback(() => clearTimeout(timer.current), []);
  const close = useCallback(() => { cancel(); setAnchor(null); }, [cancel]);

  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', dismiss, true);
    return () => { cancel(); window.removeEventListener('keydown', dismiss, true); };
  }, [cancel, close]);

  return {
    anchor, close,
    show(key: string, element: HTMLElement, immediate = false) {
      cancel();
      const next = { key, element };
      if (anchor || immediate) setAnchor(next);
      else timer.current = setTimeout(() => setAnchor(next), 500);
    },
    leave() {
      cancel();
      timer.current = setTimeout(close, 150);
    },
  };
}
