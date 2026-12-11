import type { ReferenceHintQuery, ReferenceHints, ReferencePosition, ReferenceReadEntry, ReferenceReadPackage } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';
import { visitReferenceFiles, type ReferenceEdge, type ReferenceGraphInput } from './referenceGraph.ts';
import { normalizeReferenceLocation, referencePositionKey } from './referencePath.ts';

const queryKey = ({ rootId, path, kind, digest, digestVersion }: ReferenceHintQuery) => JSON.stringify([rootId, path, kind, digest, digestVersion]);

/** Viewports supply their read and identity capabilities; the shared graph chooses which paths to visit. */
export async function collectReferenceReadPackage(reader: Omit<ReferenceGraphInput, 'project'>, bindingId: string,
  edges: ReferenceEdge[], proposed?: ReferenceEdge): Promise<ReferenceReadPackage> {
  const identities = new Map<string, number>();
  const entries = new Map<string, ReferenceReadEntry>();
  const hints = new Map<string, ReferenceHints>();
  const lookup = reader.hints && (async (query: ReferenceHintQuery) => {
    const key = queryKey(query);
    const result = hints.get(key) ?? await reader.hints?.(query);
    if (result) hints.set(key, result);
    return result;
  });
  const identify = async (location: ReferencePosition) => {
    const key = referencePositionKey(location);
    const alias = await reader.identify?.(location);
    const identityKey = alias === undefined ? 'position:' + key : 'alias:' + alias;
    let identity = identities.get(identityKey);
    if (identity === undefined) { identity = identities.size; identities.set(identityKey, identity); }
    entries.set(key, { location, identity });
    return String(identity);
  };
  await visitReferenceFiles({ holder: reader.holder, identify, hints: lookup, read: async location => {
    const result = await reader.read(location);
    const key = referencePositionKey(location), entry = entries.get(key);
    if (!entry) throw new Error('The graph must identify a reference before reading it');
    const { identity } = entry;
    const outcome = 'bytes' in result ? { archive: result.bytes instanceof Uint8Array
      ? new Uint8Array(result.bytes.buffer, result.bytes.byteOffset, result.bytes.byteLength) : new Uint8Array(result.bytes) }
      : result.status === 'missing' ? { missingReason: result.reason } : { inaccessibleReason: result.reason };
    entries.set(key, { location, identity, ...outcome });
    return result;
  } }, edges, proposed);
  return { bindingId, holder: reader.holder, entries: [...entries.values()], hints: [...hints.values()] };
}

/** Reconstruct the Node reader without a filesystem capability. */
export function referencePackageReader(pack: ReferenceReadPackage, attached: (rootId: string) => boolean, durable: (rootId: string) => boolean): Omit<ReferenceGraphInput, 'project'> {
  const locations = new Map<string, number>(), outcomes = new Map<number, ReferenceReadEntry>();
  function positionKey(location: ReferencePosition) {
    const normalized = normalizeReferenceLocation(location);
    if (normalized.path !== location.path) throw businessError('REFERENCE_INVALID_PATH', { path: location.path });
    return referencePositionKey(normalized);
  }
  const holder = pack.holder && positionKey(pack.holder);
  for (const entry of pack.entries ?? []) {
    const key = positionKey(entry.location);
    if (!attached(entry.location.rootId)) continue;
    if (locations.has(key)) throw businessError('INVALID_REFERENCE_READ_PACKAGE');
    locations.set(key, entry.identity);
    if (entry.archive !== undefined || entry.missingReason !== undefined || entry.inaccessibleReason !== undefined) {
      if (outcomes.has(entry.identity)) throw businessError('INVALID_REFERENCE_READ_PACKAGE');
      outcomes.set(entry.identity, entry);
    }
  }
  if (holder && !locations.has(holder)) throw businessError('INVALID_REFERENCE_READ_PACKAGE');
  const hints = new Map<string, ReferenceHints>();
  for (const { query, moved, matching } of pack.hints ?? []) {
    hints.set(queryKey(query), { query, moved: moved && durable(moved.rootId) ? moved : undefined, matching: matching?.filter(candidate => durable(candidate.rootId)) });
  }
  return {
    holder: pack.holder,
    hints: query => hints.get(queryKey(query)),
    identify: location => {
      const identity = locations.get(referencePositionKey(location));
      return identity === undefined ? undefined : String(identity);
    },
    read: location => {
      if (!attached(location.rootId)) return { status: 'inaccessible', reason: 'root-not-attached' };
      if (!durable(location.rootId)) return { status: 'inaccessible', reason: 'root-ephemeral' };
      const identity = locations.get(referencePositionKey(location));
      const entry = identity === undefined ? undefined : outcomes.get(identity);
      if (entry?.archive !== undefined) return { bytes: entry.archive };
      if (entry?.missingReason !== undefined) return { status: 'missing', reason: entry.missingReason };
      return { status: 'inaccessible', reason: entry?.inaccessibleReason ?? 'not-read-by-viewport' };
    },
  };
}
