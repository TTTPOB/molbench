import { useCallback, useRef } from 'react';

// Event-like work uses current inputs without making callback identity a trigger.
// Callers must keep the actual event/request/reset keys in their effect dependencies.
export default function useLatestCallback<Args extends unknown[], Result>(callback: (...args: Args) => Result) {
  const latest = useRef(callback);
  latest.current = callback;
  return useCallback((...args: Args) => latest.current(...args), []);
}
