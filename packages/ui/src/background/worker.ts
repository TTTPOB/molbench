import { businessErrorData } from '@molbench/protocol/errors';

type Reply<T> = { result: T } | { error: ReturnType<typeof businessErrorData> };
const taskFailure = (cause: unknown) => businessErrorData(cause, 'BACKGROUND_TASK_FAILED');
type Executor<I, O> = (input: I) => O | Promise<O>;

/** Also used by transports that own their message protocol (directory scans and ELK). */
export function watchWorker(worker: Worker, fail: (cause: unknown) => void) {
  const onError = (event: ErrorEvent) => {
    event.preventDefault();
    fail(event.error ?? new Error(event.message || 'WORKER_FAILED'));
  };
  const onMessageError = () => fail(new Error('WORKER_MESSAGE_FAILED'));
  worker.addEventListener('error', onError);
  worker.addEventListener('messageerror', onMessageError);
  return () => {
    worker.removeEventListener('error', onError);
    worker.removeEventListener('messageerror', onMessageError);
  };
}

export function serveTask<I, O>(execute: Executor<I, O>) {
  globalThis.onmessage = async ({ data }: MessageEvent<I>) => {
    try { globalThis.postMessage({ result: await execute(data) } satisfies Reply<O>); }
    catch (cause) { globalThis.postMessage({ error: taskFailure(cause) } satisfies Reply<O>); }
  };
}

// Non-browser test hosts run the same executor, never a silent fallback after a worker failure.
let inProcess = false;
export function setInProcessTasks(enabled: boolean) { inProcess = enabled; }

export interface TaskClient<I, O> {
  run(input: I, signal?: AbortSignal): Promise<O>;
  dispose(): void;
}

/** One client per independent owner. Superseding synchronous work requires termination. */
export function defineTask<I, O>(start: () => Worker, createExecutor: () => Executor<I, O>) {
  return function createClient(): TaskClient<I, O> {
    const execute = inProcess ? createExecutor() : undefined;
    let worker: Worker | undefined;
    let cancel: (() => void) | undefined;
    const terminate = () => { worker?.terminate(); worker = undefined; };
    const dispose = () => { cancel?.(); terminate(); };

    async function run(input: I, signal?: AbortSignal): Promise<O> {
      signal?.throwIfAborted();
      cancel?.();
      return new Promise<O>((resolve, reject) => {
        let unwatch: (() => void) | undefined;
        const cleanup = () => {
          signal?.removeEventListener('abort', abort);
          unwatch?.();
          if (worker) worker.onmessage = null;
          cancel = undefined;
        };
        const stop = (cause: unknown) => { cleanup(); terminate(); reject(cause); };
        const abort = () => stop(signal?.reason ?? new DOMException('Cancelled', 'AbortError'));
        cancel = abort;
        signal?.addEventListener('abort', abort, { once: true });
        if (execute) {
          queueMicrotask(async () => {
            if (cancel !== abort) return;
            try { resolve(await execute(input)); }
            catch (cause) { reject(taskFailure(cause)); }
            finally { if (cancel === abort) cleanup(); }
          });
          return;
        }
        try {
          worker ??= start();
          unwatch = watchWorker(worker, cause => stop(taskFailure(cause)));
          worker.onmessage = ({ data }: MessageEvent<Reply<O>>) => {
            cleanup();
            if ('error' in data) reject(data.error);
            else resolve(data.result);
          };
          worker.postMessage(input);
        } catch (cause) { stop(taskFailure(cause)); }
      });
    }
    return { run, dispose };
  };
}
