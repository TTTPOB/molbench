import type { DirectoryManifest, DirectoryScanRequest } from './directoryManifest.ts';
import type { DirectoryScanReply, DirectoryWorkerRequest } from './directoryScan.worker.ts';

type Scan = (request: DirectoryScanRequest, signal: AbortSignal, progress: (visited: number) => void) => Promise<DirectoryManifest>;
let platformScan: Scan | undefined;
// Hosts without Web Workers run the same collector through their OS-capability boundary.
export function setDirectoryScanPlatform(scan?: Scan) {
  const previous = platformScan; platformScan = scan;
  return () => { platformScan = previous; };
}

/** One lazy Dedicated Worker per roots client, reused until that viewport is disposed. */
export function createDirectoryScanner() {
  let worker: Worker | undefined, sequence = 0;
  const pending = new Map<number, { resolve: (result: DirectoryManifest) => void; reject: (error: unknown) => void; progress: (visited: number) => void; cleanup: () => void }>();
  const fail = (cause: unknown) => {
    worker?.terminate(); worker = undefined;
    for (const task of pending.values()) { task.cleanup(); task.reject(cause); }
    pending.clear();
  };
  const currentWorker = () => {
    if (worker) return worker;
    worker = new Worker(new URL('./directoryScan.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<DirectoryScanReply>) => {
      const task = pending.get(data.id);
      if (!task) return;
      if (data.type === 'progress') task.progress(data.visited);
      else {
        pending.delete(data.id); task.cleanup();
        if (data.type === 'complete') task.resolve(data.result);
        else task.reject(Object.assign(new Error(data.error.message), data.error));
      }
    };
    worker.onerror = event => { event.preventDefault(); fail(new Error(event.message)); };
    worker.onmessageerror = () => fail(new Error('DIRECTORY_SCAN_MESSAGE_FAILED'));
    return worker;
  };
  const scan: Scan = (request, signal, progress) => {
    if (platformScan) return platformScan(request, signal, progress);
    return new Promise((resolve, reject) => {
      if (signal.aborted) { reject(signal.reason); return; }
      const id = ++sequence, current = currentWorker();
      const send = (message: DirectoryWorkerRequest) => current.postMessage(message);
      const abort = () => { pending.delete(id); cleanup(); send({ type: 'cancel', id }); reject(signal.reason); };
      const cleanup = () => signal.removeEventListener('abort', abort);
      pending.set(id, { resolve, reject, progress, cleanup });
      signal.addEventListener('abort', abort, { once: true });
      try { send({ type: 'scan', id, request }); }
      catch (cause) { pending.delete(id); cleanup(); reject(cause); }
    });
  };
  return { scan, dispose: () => fail(new DOMException('Directory scanner disposed', 'AbortError')) };
}
