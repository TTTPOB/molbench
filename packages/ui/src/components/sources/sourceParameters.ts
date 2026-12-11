import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { isEqual } from 'lodash-es';
import { useWorkbenchView } from '../WorkbenchViewContext';
import useLatestCallback from '../../hooks/useLatestCallback';

export const SourceParametersContext = createContext<{ targetSourceId: number | null; method: string; inputIds: number[]; onError: (error: unknown) => void } | null>(null);

/** Local prediction is disposable; parameter keys are the request builder's keys. */
export function useTaskParameter<Value>(key: string, initial: Value | (() => Value), section: 'formValues' | 'parameters' = 'formValues'): [Value, Dispatch<SetStateAction<Value>>] {
  const view = useWorkbenchView(), scope = useContext(SourceParametersContext);
  const task = useSyncExternalStore(view.subscribeTaskDraft ?? (() => () => {}), view.getTaskDraft ?? (() => null));
  const ownTask = task?.targetSourceId === scope?.targetSourceId && task?.method === scope?.method ? task : null;
  const fields = section === 'parameters' ? ownTask?.parameters : ownTask?.parameters.formValues;
  const saved = key === 'inputIds' ? ownTask?.inputIds as Value | undefined
    : fields && typeof fields === 'object' && Object.hasOwn(fields, key) ? (fields as Record<string, unknown>)[key] as Value : undefined;
  const fallback = () => typeof initial === 'function' ? (initial as () => Value)() : initial;
  const [value, setValue] = useState<Value>(() => saved === undefined ? fallback() : saved);
  const current = useRef(value), pending = useRef(0);
  useEffect(() => {
    if (!pending.current && saved !== undefined && !isEqual(current.current, saved)) { current.current = saved; setValue(saved); }
  }, [saved]);
  const update: Dispatch<SetStateAction<Value>> = useLatestCallback((action: SetStateAction<Value>) => {
    const previous = current.current;
    const next = typeof action === 'function' ? (action as (value: Value) => Value)(previous) : action;
    if (isEqual(previous, next)) return;
    current.current = next; setValue(next);
    if (!scope || !view.updateTaskDraft) return;
    pending.current += 1;
    void view.updateTaskDraft({ targetSourceId: scope.targetSourceId, method: scope.method,
      inputIds: key === 'inputIds' ? (next as (number | null)[]).filter((id): id is number => id !== null) : view.getTaskDraft() ? undefined : scope.inputIds,
      parameters: key === 'inputIds' ? {} : section === 'parameters' ? { [key]: next } : { formValues: { [key]: next } } })
      .catch(error => { current.current = previous; setValue(previous); scope.onError(error); })
      .finally(() => { pending.current -= 1; });
  });
  return [value, update];
}
