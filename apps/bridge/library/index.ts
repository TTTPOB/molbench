import { Worker } from 'node:worker_threads';
import { businessError } from '@molbench/protocol/errors';
import { validateLibrarySearchQuery } from '@molbench/core/materialSearch/search';
import type { ManifestRequest, ManifestReply, LibraryUploadReply, LibrarySearchParams, LibrarySearchResult, RootCoverage } from '@molbench/protocol';
import type { ReferenceHintQuery, ReferenceHints } from '@molbench/protocol/schema';
import type { LibraryCommand, WorkerReply } from './types.ts';
import { rootIdentityHandshake } from './rootIdentityHandshake.ts';
import type { IdentityProbe } from './rootIdentities.ts';

/** Query validation runs at the service boundary; file parsing, database access and scans stay in the worker. */
export function createLibraryService({ stateDir }: { stateDir: string }) {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: { stateDir } });
  const pending = new Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void }>();
  let nextId = 0;
  let failure: Error | undefined;
  let closing: Promise<void> | undefined;
  const fail = (error: Error) => {
    failure = error;
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  };
  worker.on('error', fail);
  worker.on('exit', code => {
    if (code !== 0 || !closing) fail(businessError('LIBRARY_WORKER_STOPPED', { exitCode: code }));
  });
  worker.on('message', (reply: WorkerReply) => {
    const request = pending.get(reply.id);
    if (!request) return;
    pending.delete(reply.id);
    if (reply.error) request.reject(businessError(reply.error.code, reply.error.params, reply.error.details));
    else request.resolve(reply.result);
  });
  const call = <Result>(command: LibraryCommand): Promise<Result> => {
    if (failure) return Promise.reject(failure);
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve: value => resolve(value as Result), reject });
      worker.postMessage({ ...command, id });
    });
  };
  const request = <Result>(command: LibraryCommand) => closing ? Promise.reject(businessError('LIBRARY_CLOSED')) : call<Result>(command);
  const timer = setInterval(() => {
    void request<string[]>({ method: 'retire' }).catch(error => console.error('Library index retirement failed', error));
  }, 24 * 60 * 60 * 1000);
  timer.unref();

  const identity = rootIdentityHandshake(
    (sessionId, probe) => request<IdentityProbe>({ method: 'identityProbe', sessionId, probe }),
    plan => request<void>({ method: 'identityFinish', plan }),
  );
  return {
    identity: identity.request,
    manifest: (rootId: string, label: string, ephemeral: boolean, manifest: ManifestRequest) => request<ManifestReply>({ method: 'manifest', rootId, label, ephemeral, request: manifest }),
    upload: (rootId: string, relPath: string, size: number, mtimeMs: number, bytes: Uint8Array) => request<LibraryUploadReply>({ method: 'upload', rootId, relPath, size, mtimeMs, bytes }),
    search: async (rootIds: string[], params: LibrarySearchParams, scopeCount = new Set(rootIds).size) => {
      let validated;
      try { validated = validateLibrarySearchQuery(params, scopeCount); }
      catch (error) {
        // Preserve the bridge's parameter-error HTTP statuses at this transport boundary.
        if (error instanceof Error && 'code' in error && ['SEARCH_INVALID_TYPE', 'SEARCH_INVALID_DIRECTION', 'SEARCH_INVALID_MISMATCHES', 'LIBRARY_FOLDER_REQUIRES_ONE_ROOT', 'LIBRARY_SEARCH_INVALID_LIMIT'].includes(String(error.code))) Object.assign(error, { status: 400 });
        throw error;
      }
      return request<LibrarySearchResult>({ method: 'search', rootIds, params: validated });
    },
    recordMove: (rootId: string, label: string, oldPath: string, newPath: string) => request<void>({ method: 'recordMove', rootId, label, oldPath, newPath }),
    referenceHints: (rootIds: string[], query: ReferenceHintQuery) => request<ReferenceHints>({ method: 'referenceHints', rootIds, query }),
    coverage: (rootIds: string[]) => request<RootCoverage[]>({ method: 'coverage', rootIds }),
    touch: (rootIds: string[]) => request<void>({ method: 'touch', rootIds }),
    retire: (now?: number) => request<string[]>({ method: 'retire', now }),
    close: () => closing ??= (async () => {
      clearInterval(timer); identity.close();
      try { await call<void>({ method: 'close' }); }
      finally { await worker.terminate(); }
    })(),
  };
}

export type LibraryService = ReturnType<typeof createLibraryService>;
