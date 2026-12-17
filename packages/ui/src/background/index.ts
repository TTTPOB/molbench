import { useEffect, useMemo, useState } from 'react';
import type { TaskClient } from './worker.ts';
export { defineTask, serveTask, setInProcessTasks, watchWorker, type TaskClient } from './worker.ts';

export type RequestedFacts<T> =
  | { readonly phase: 'unrequested' | 'pending' }
  | { readonly phase: 'error'; readonly error: unknown; readonly retry: () => void }
  | { readonly phase: 'ready'; readonly value: T };

const unrequested = { phase: 'unrequested' } as const;
const pending = { phase: 'pending' } as const;

/** Input identity represents the complete request. Never expose stale results while effects catch up. */
export function useBackgroundTask<I, O>(createClient: () => TaskClient<I, O>, input: I | null): RequestedFacts<O> {
  const client = useMemo(createClient, [createClient]);
  const [attempt, setAttempt] = useState(0);
  const request = useMemo(() => input === null ? null : { input, attempt }, [input, attempt]);
  const [settled, setSettled] = useState<{ request: NonNullable<typeof request>; result: RequestedFacts<O> }>();
  useEffect(() => () => client.dispose(), [client]);
  useEffect(() => {
    if (!request) {
      // A closed tool can outlive its worker and its last (potentially large) result.
      client.dispose();
      setSettled(undefined);
      return;
    }
    const controller = new AbortController();
    const retry = () => setAttempt(value => value + 1);
    void client.run(request.input, controller.signal).then(
      value => { if (!controller.signal.aborted) setSettled({ request, result: { phase: 'ready', value } }); },
      error => { if (!controller.signal.aborted) setSettled({ request, result: { phase: 'error', error, retry } }); },
    );
    return () => controller.abort();
  }, [client, request]);
  if (!request) return unrequested;
  return settled?.request === request ? settled.result : pending;
}
