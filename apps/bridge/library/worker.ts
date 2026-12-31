import { parentPort, workerData } from 'node:worker_threads';
import type { MessagePort } from 'node:worker_threads';

import { extractLibraryEntry } from '@molbench/core/library';
import { findMotifHits } from '@molbench/core/materialSearch/search';
import type { ValidatedLibrarySearch } from '@molbench/core/materialSearch/search';
import { businessError, businessErrorData } from '@molbench/protocol/errors';
import { normalizeRelPath, ROOT_ID_PATTERN } from '@molbench/protocol';
import type { LibraryFileResult, LibraryRecordResult, LibrarySearchResult, LibraryHit, LibraryUploadReply, ManifestRequest } from '@molbench/protocol';
import type { LibraryExtract } from '@molbench/core/library';
import type { ReferenceHints } from '@molbench/protocol/schema';
import { LibraryStore } from './store.ts';
import { RootIdentities } from './rootIdentities.ts';
import type { SequenceRow } from './store.ts';
import type { WorkerRequest, WorkerReply } from './types.ts';

const port = parentPort as MessagePort;
const store = new LibraryStore((workerData as { stateDir: string }).stateDir);
const identities = new RootIdentities(store);
const CACHE_BUDGET = 64 * 1024 * 1024;
const cache = new Map<string, { bytes: number; rows: SequenceRow[] }>();
let cachedBytes = 0;

function invalidate(rootId: string) {
  const previous = cache.get(rootId);
  if (previous) { cachedBytes -= previous.bytes; cache.delete(rootId); }
}

function sequences(rootId: string): Iterable<SequenceRow> {
  const previous = cache.get(rootId);
  if (previous) {
    cache.delete(rootId);
    cache.set(rootId, previous);
    return previous.rows;
  }
  const bytes = store.sequenceBytes(rootId);
  // Oversized roots stream one record at a time instead of exceeding the total cache budget.
  if (bytes > CACHE_BUDGET) return store.sequences(rootId);
  for (const oldest of cache.keys()) {
    if (cachedBytes + bytes <= CACHE_BUDGET) break;
    invalidate(oldest);
  }
  const rows = [...store.sequences(rootId)];
  cache.set(rootId, { bytes, rows });
  cachedBytes += bytes;
  return rows;
}

function assertRoot(rootId: string) {
  if (typeof rootId !== 'string' || !ROOT_ID_PATTERN.test(rootId)) throw businessError('ROOT_MARKER_INVALID');
}

function assertFile(relPath: string, size: number, mtimeMs: number) {
  if (typeof relPath !== 'string' || !Number.isSafeInteger(size) || size < 0 || !Number.isFinite(mtimeMs) || mtimeMs < 0) throw businessError('LIBRARY_MANIFEST_INVALID');
  return normalizeRelPath(relPath);
}

function validateManifest(request: ManifestRequest) {
  if (!request || !['full', 'partial'].includes(request.mode) || !Array.isArray(request.entries)
    || (request.removed !== undefined && (!Array.isArray(request.removed) || !request.removed.every(path => typeof path === 'string')))) throw businessError('LIBRARY_MANIFEST_INVALID');
  const seen = new Set<string>();
  for (const entry of request.entries) {
    if (!entry || typeof entry !== 'object') throw businessError('LIBRARY_MANIFEST_INVALID');
    const path = assertFile(entry.relPath, entry.size, entry.mtimeMs);
    if (seen.has(path)) throw businessError('LIBRARY_MANIFEST_INVALID');
    seen.add(path);
  }
  for (const path of request.removed ?? []) {
    if (seen.has(normalizeRelPath(path))) throw businessError('LIBRARY_MANIFEST_INVALID');
  }
}

function search(rootIds: string[], request: ValidatedLibrarySearch): LibrarySearchResult {
  const { folder, limit, motif } = request;
  store.touch(rootIds);
  const files = new Map<number, LibraryFileResult>();
  const records = new Map<number, Map<number | null, LibraryRecordResult>>();
  let truncated = false;
  const add = (entryId: number, recordIndex: number | null, hits: LibraryHit[], total = hits.length) => {
    let file = files.get(entryId);
    if (!file) {
      if (files.size >= limit) { truncated = true; return; }
      file = store.fileResult(entryId);
      files.set(entryId, file);
      records.set(entryId, new Map());
    }
    const byIndex = records.get(entryId) as Map<number | null, LibraryRecordResult>;
    let record = byIndex.get(recordIndex);
    if (!record) {
      record = store.recordResult(entryId, recordIndex, !!request.includeMap);
      byIndex.set(recordIndex, record);
      file.records.push(record);
    }
    file.hitCount += total;
    record.hitCount += total;
    record.hits.push(...hits.slice(0, Math.max(0, 20 - record.hits.length)));
  };
  for (const rootId of rootIds) {
    if (motif) {
      for (const row of folder ? store.sequences(rootId, folder) : sequences(rootId)) {
        const result = findMotifHits(row.sequence, !!row.circular, motif, 20);
        if (!result.total) continue;
        add(row.entry_id, row.record_index, result.hits.map(hit => ({ kind: row.kind, source: row.kind === 'oligo' ? 'primerSequence' : 'sequence', ...(row.kind === 'oligo' ? { name: row.name } : {}),
          location: hit.location, strand: hit.strand, mismatches: hit.mismatches })), result.total);
      }
    }
    if (request.mode !== 'motif') {
      for (const row of store.textRows(rootId, request.query, folder)) {
        const namedSource: LibraryHit['source'] = row.kind === 'name' ? row.record_index === null ? 'filePath' : 'materialName'
          : row.kind === 'oligo' || row.kind === 'primer' || row.type === 'primer_bind' ? 'primerName' : 'featureName';
        const fields: { source: LibraryHit['source']; value: string }[] = [
          { source: namedSource, value: row.name }, { source: 'annotationType', value: row.type },
          { source: row.kind === 'description' ? 'description' : 'note', value: row.notes },
        ];
        const hits = fields.filter(field => field.value.toLocaleLowerCase().includes(request.query.toLocaleLowerCase()))
          .map(field => ({ kind: row.kind, source: field.source, ...(row.name ? { name: row.name } : {}), ...(row.type ? { type: row.type } : {}),
            text: field.value, ...(row.location ? { location: JSON.parse(row.location) } : {}) }));
        if (hits.length) add(row.entry_id, row.record_index, hits);
      }
    }
  }
  return { query: request.query, mode: request.mode as 'auto' | 'text' | 'motif', files: [...files.values()], truncated, coverage: store.coverage(rootIds, folder) };
}

async function dispatch(message: WorkerRequest): Promise<unknown> {
  if ('rootId' in message) assertRoot(message.rootId);
  if ('rootIds' in message) for (const rootId of message.rootIds) assertRoot(rootId);
  switch (message.method) {
    case 'identityProbe': return identities.probe(message.sessionId, message.probe);
    case 'identityFinish': return identities.finish(message.plan);
    case 'manifest': {
      validateManifest(message.request);
      invalidate(message.rootId);
      return store.manifest(message.rootId, message.label, message.ephemeral, message.request);
    }
    case 'upload': {
      const path = assertFile(message.relPath, message.size, message.mtimeMs);
      let extracted: LibraryExtract;
      try { extracted = await extractLibraryEntry(message.bytes, path); }
      catch (error) {
        const failure = businessErrorData(error, 'LIBRARY_EXTRACTION_FAILED');
        // Parsing failures belong to this file. SQLite failures must still reject the operation.
        store.write(message.rootId, path, message.size, message.mtimeMs, { errorCode: failure.code });
        invalidate(message.rootId);
        return { status: 'failed', ...failure } satisfies LibraryUploadReply;
      }
      store.write(message.rootId, path, message.size, message.mtimeMs, extracted);
      invalidate(message.rootId);
      return { status: 'indexed' } satisfies LibraryUploadReply;
    }
    case 'search': return search([...new Set(message.rootIds)], message.params);
    case 'recordMove': return store.recordMove(message.rootId, message.label, message.oldPath, message.newPath);
    case 'referenceHints': {
      const { query, rootIds } = message;
      store.touch(rootIds);
      const moved = rootIds.includes(query.rootId) ? store.movedReference(query) : undefined;
      return { query, moved, matching: store.matchingReferences(rootIds, query) } satisfies ReferenceHints;
    }
    case 'coverage': return store.coverage(message.rootIds);
    case 'touch': return store.touch(message.rootIds);
    case 'retire': {
      const removed = store.retire(message.now);
      for (const rootId of removed) invalidate(rootId);
      return removed;
    }
    case 'close': store.close(); cache.clear(); return;
  }
}

store.retire();
// Serialize async extraction with manifest/search writes so each request sees a committed file batch.
let queue = Promise.resolve();
port.on('message', (message: WorkerRequest) => {
  queue = queue.then(async () => {
    let reply: WorkerReply;
    try { reply = { id: message.id, result: await dispatch(message) }; }
    catch (error) { reply = { id: message.id, error: businessErrorData(error, 'LIBRARY_OPERATION_FAILED') }; }
    port.postMessage(reply);
    if (message.method === 'close') port.close();

  });
});
