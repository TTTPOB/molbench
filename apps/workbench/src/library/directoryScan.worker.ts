import { collectDirectoryManifest, scanFailure } from './directoryManifest.ts';
import type { DirectoryScanRequest, DirectoryManifest, ScanFailure } from './directoryManifest.ts';

export type DirectoryWorkerRequest = { type: 'scan'; id: number; request: DirectoryScanRequest } | { type: 'cancel'; id: number };
export type DirectoryScanReply = { id: number } & ({ type: 'progress'; visited: number } | { type: 'complete'; result: DirectoryManifest } | { type: 'failed'; error: ScanFailure });
const worker = globalThis as unknown as { onmessage: (event: MessageEvent<DirectoryWorkerRequest>) => void; postMessage: (reply: DirectoryScanReply) => void };
const scans = new Map<number, AbortController>();
worker.onmessage = async ({ data }) => {
  if (data.type === 'cancel') { scans.get(data.id)?.abort(); return; }
  const { id, request } = data, controller = new AbortController(); scans.set(id, controller);
  try {
    const result = await collectDirectoryManifest(request, controller.signal, visited => worker.postMessage({ id, type: 'progress', visited }));
    if (!controller.signal.aborted) worker.postMessage({ id, type: 'complete', result });
  } catch (cause) { if (!controller.signal.aborted) worker.postMessage({ id, type: 'failed', error: scanFailure(cause) }); }
  finally { scans.delete(id); }
};
