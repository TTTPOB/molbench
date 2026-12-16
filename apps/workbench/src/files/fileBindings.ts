import { t } from '@molbench/i18n';
import type { FileBinding } from '@molbench/protocol/session';
import { getSessionId } from '../workspace/sessionContext.ts';

type OpenFile = {
  binding?: FileBinding | null;
  handle: FileSystemFileHandle | null;
  origin: { sourceHandle?: FileSystemFileHandle | null; recordIndex?: number };
};

// Imported records retain their source alongside a saved native copy. Native Save As replaces it.
export function usesOriginalSource({ binding, origin }: OpenFile) {
  return !binding || origin.recordIndex != null;
}

export function openedFileHandles(session: OpenFile, savedHandle = session.handle) {
  const bound = session.binding?.owner === 'browser' ? savedHandle : null;
  const source = usesOriginalSource(session) ? session.origin.sourceHandle : null;
  return [bound, source !== bound && source].filter((handle): handle is FileSystemFileHandle => !!handle);
}

export async function assertEntryNotOpen(entry: FileSystemFileHandle | FileSystemDirectoryHandle, sessions: Iterable<OpenFile>) {
  for (const session of sessions) {
    const bound = session.binding?.owner === 'browser' ? await readFileHandle(session.binding.bindingId) : null;
    for (const handle of openedFileHandles(session, bound?.kind === 'file' ? bound : session.handle)) {
      if (await entry.isSameEntry(handle) || (entry.kind === 'directory' && await entry.resolve(handle) !== null)) {
        throw new Error(t('ui:directoryMenu.closeOpenDocuments'));
      }
    }
  }
}

// IndexedDB contains filesystem capabilities only. Content and recovery live in session.
export interface ViewStateFileRecord {
  key: string;
  handle: FileSystemHandle;
  lastUsed: number;
}

const maxViewStateFiles = 50;
const databases = new WeakMap<IDBFactory, Map<string, Promise<IDBDatabase>>>();
function database(sessionId = getSessionId()) {
  let openings = databases.get(indexedDB);
  if (!openings) { openings = new Map(); databases.set(indexedDB, openings); }
  const existing = openings.get(sessionId);
  if (existing) return existing;
  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('molbench-file-bindings-' + sessionId, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles');
      db.createObjectStore('view-state-files');
    };
    let blocked = false;
    // Keep the rejected promise until this open settles; queued opens would wait behind it.
    request.onblocked = () => {
      blocked = true;
      reject(new DOMException('IndexedDB upgrade blocked by an open connection', 'InvalidStateError'));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); openings.delete(sessionId); return; }
      db.onversionchange = () => { db.close(); openings.delete(sessionId); };
      resolve(db);
    };
    request.onerror = () => { openings.delete(sessionId); reject(request.error); };
  });
  openings.set(sessionId, pending);
  return pending;
}
export async function initializeFileBindings() { await database(); }
async function transaction<Value>(storeName: string, mode: IDBTransactionMode, apply: (store: IDBObjectStore) => IDBRequest<Value>, scope?: string): Promise<Value> {
  const db = await database(scope);
  return new Promise<Value>((resolve, reject) => {
    const tx = db.transaction(storeName, mode), request = apply(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
}
export const readFileHandle = (bindingId: string) => transaction<FileSystemFileHandle | FileSystemDirectoryHandle | undefined>('handles', 'readonly', store => store.get(bindingId));
export const storeFileHandle = (bindingId: string, handle: FileSystemHandle) => transaction<IDBValidKey>('handles', 'readwrite', store => store.put(handle, bindingId));
export const readRootHandle = async (rootId: string, sessionId?: string) => {
  const handle = await transaction<FileSystemHandle | undefined>('handles', 'readonly', store => store.get('root:' + rootId), sessionId);
  return handle?.kind === 'directory' ? handle as FileSystemDirectoryHandle : null;
};
export const storeRootHandle = (rootId: string, handle: FileSystemDirectoryHandle, sessionId?: string) =>
  transaction<IDBValidKey>('handles', 'readwrite', store => store.put(handle, 'root:' + rootId), sessionId);
export const removeRootHandle = (rootId: string, sessionId?: string) =>
  transaction<undefined>('handles', 'readwrite', store => store.delete('root:' + rootId), sessionId);

// These handles only provide isSameEntry evidence. Each session still authorizes its own browsing handles.
export async function browserRootLocation(handle: FileSystemDirectoryHandle, rootId: string) {
  const scope = 'root-identities';
  const profileKey = 'molbench-root-profile';
  let profile = localStorage.getItem(profileKey);
  if (!profile) { profile = crypto.randomUUID(); localStorage.setItem(profileKey, profile); }
  const prefix = rootId + ':';
  const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
  const locations = await transaction<{ directory: string; handle: FileSystemDirectoryHandle }[]>('handles', 'readonly', store => store.getAll(range), scope);
  for (const previous of locations) if (await previous.handle.isSameEntry(handle)) return { kind: 'browser' as const, profile, directory: previous.directory };
  const directory = crypto.randomUUID();
  await transaction('handles', 'readwrite', store => store.put({ directory, handle }, prefix + directory), scope);
  return { kind: 'browser' as const, profile, directory };
}

export const readViewStateFiles = () => transaction<ViewStateFileRecord[]>('view-state-files', 'readonly', store => store.getAll());
export async function storeViewStateFile(key: string, handle: FileSystemHandle): Promise<string[]> {
  const removedKeys: string[] = [];
  await transaction<ViewStateFileRecord[]>('view-state-files', 'readwrite', store => {
    const request = store.getAll();
    // Concurrent lookups share the LRU; compute recency and evictions in the write transaction.
    request.onsuccess = () => {
      const records = request.result;
      const lastUsed = Math.max(0, ...records.map(record => record.lastUsed)) + 1;
      const others = records.filter(record => record.key !== key).sort((a, b) => a.lastUsed - b.lastUsed);
      for (const record of others.slice(0, Math.max(0, others.length + 1 - maxViewStateFiles))) {
        removedKeys.push(record.key);
        store.delete(record.key);
      }
      store.put({ key, handle, lastUsed } satisfies ViewStateFileRecord, key);
    };
    return request;
  });
  return removedKeys;
}
export async function bindFileHandle(handle: FileSystemHandle, previous: FileBinding | null | undefined, file: Pick<File, 'lastModified' | 'size'>, rootLocation?: FileBinding['rootLocation']): Promise<FileBinding & { owner: 'browser' }> {
  const bindingId = previous?.owner === 'browser' ? previous.bindingId : crypto.randomUUID();
  await storeFileHandle(bindingId, handle);
  return { bindingId, owner: 'browser', displayName: handle.name, diskState: { mtimeMs: file.lastModified, size: file.size }, ...(rootLocation && { rootLocation }) };
}
