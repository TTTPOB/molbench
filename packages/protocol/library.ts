import { businessErrorData, fail } from './errors.ts';
import type { Location } from './schema.generated.ts';
import type { validateBinding } from './session.ts';

export const ROOT_MARKER_FILE = '.molbench-root';
export const ROOT_ID_PATTERN = /^[a-z2-7]{26}$/;
export type { RootMarker } from './schema.generated.ts';
import type { RootMarker } from './schema.generated.ts';
export function parseRootMarker(text: string): RootMarker {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch (error) { if (error instanceof SyntaxError) fail('ROOT_MARKER_INVALID', {}); throw error; }
  return validateRootMarker(value);
}
export function validateRootMarker(value: unknown): RootMarker {
  if (!value || typeof value !== 'object' || !('format' in value) || value.format !== 'molbench-root'
    || !('version' in value) || value.version !== 1 || !('rootId' in value) || typeof value.rootId !== 'string' || !ROOT_ID_PATTERN.test(value.rootId)
    || !('token' in value) || typeof value.token !== 'string' || !ROOT_ID_PATTERN.test(value.token)) fail('ROOT_MARKER_INVALID', {});
  return { format: 'molbench-root', version: 1, rootId: value.rootId, token: value.token };
}
/** Recover only the identity of an invalid marker after the user opts to replace it. */
export function replacementRootMarker(text: string): RootMarker {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch (cause) { if (cause instanceof SyntaxError) return newRootMarker(); throw cause; }
  return newRootMarker(value && typeof value === 'object' && 'rootId' in value && typeof value.rootId === 'string'
    && ROOT_ID_PATTERN.test(value.rootId) ? value.rootId : undefined);
}
export function newRootMarker(rootId = newRootId()): RootMarker {
  return { format: 'molbench-root', version: 1, rootId, token: newRootId() };
}
export function serializeRootMarker(marker: RootMarker): string {
  return JSON.stringify(marker) + '\n';
}
export function newRootId(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  let value = 0, bits = 0, result = '';
  for (const byte of globalThis.crypto.getRandomValues(new Uint8Array(16))) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { bits -= 5; result += alphabet[(value >>> bits) & 31]; }
  }
  return result + alphabet[(value << (5 - bits)) & 31];
}
export function normalizeRelPath(path: string): string {
  const normalized = path.replaceAll('\\', '/');
  if (!normalized || normalized.startsWith('/') || /^[a-z]:/i.test(normalized) || normalized.includes('\0')
    || normalized.split('/').some(segment => !segment || segment === '.' || segment === '..')) fail('ROOT_PATH_INVALID', { path: 'relPath' });
  return normalized;
}
export type CliEnvironment = Extract<ReturnType<typeof validateBinding>, { owner: 'cli' }>['cliEnvironment'];
export type RootMount = { cliEnvironment: CliEnvironment; path: string };
export type LibraryRoot = { rootId: string; label: string; ephemeral: boolean; mounts: RootMount[]; browser?: boolean };
export type AttachRootRequest = Omit<LibraryRoot, 'mounts'> & { mount?: RootMount; replaceRootId?: string };
export type RootLocation = { kind: 'browser'; profile: string; directory: string }
  | { kind: 'cli'; environment: string; path: string; directory: string };
export type RootConflict = { other: { label: string; firstSeenAt: string }; suggestion?: 'replace' | 'keep' };
export type RootConflictChoice = 'replace' | 'keep' | 'temporary';
export type RootIdentityRequest = { action: 'start' }
  | { action: 'probe'; lease: string; marker: RootMarker; location: RootLocation; label: string; writable: boolean; choice?: RootConflictChoice }
  | { action: 'finish'; lease: string; marker?: RootMarker };
export type RootIdentityReply = { status: 'started'; lease: string } | { status: 'ready'; marker: RootMarker }
  | { status: 'conflict'; conflict: RootConflict } | { status: 'write'; marker: RootMarker } | { status: 'released' };
type MountIdentityOptions = {
  read: () => Promise<RootMarker | null>;
  write: (marker: RootMarker) => Promise<RootMarker | null>;
  request: (rootId: string, body: RootIdentityRequest) => Promise<RootIdentityReply>;
  location: (rootId: string) => Promise<RootLocation>;
  label: string;
  writable: boolean;
  choose?: (conflict: RootConflict) => Promise<RootConflictChoice | undefined>;
  replacement?: RootMarker;
};
/** Both viewports read after obtaining the bridge's turn, and never hold it while asking the user. */
export async function mountRootIdentity({ read, write, request, location, label, writable, choose, replacement }: MountIdentityOptions): Promise<RootMarker | null> {
  const readCurrent = async (leasedRootId?: string) => {
    try { return await read(); }
    catch (cause) {
      if (!replacement || businessErrorData(cause).code !== 'ROOT_MARKER_INVALID') throw cause;
      if (leasedRootId !== replacement.rootId) return replacement;
      const written = await write(replacement);
      if (!written) throw cause;
      return written;
    }
  };
  let observed = await readCurrent();
  let decision: { marker: RootMarker; choice: RootConflictChoice } | undefined;
  while (observed) {
    const rootId = observed.rootId;
    const started = await request(rootId, { action: 'start' });
    if (started.status !== 'started') fail('ROOT_MARKER_INVALID', {});
    const { lease } = started;
    let held = true;
    let conflict: RootConflict | undefined;
    try {
      const marker = await readCurrent(rootId);
      observed = marker;
      if (!marker || marker.rootId !== rootId) continue;
      const choice = decision?.marker.rootId === rootId && decision.marker.token === marker.token ? decision.choice : undefined;
      const result = await request(rootId, { action: 'probe', lease, marker, location: await location(rootId), label, writable: writable || !!choice, choice });
      held = result.status === 'write';
      if (result.status === 'ready') return result.marker;
      if (result.status === 'write') {
        const written = await write(result.marker);
        if (!written) return null;
        const finished = await request(rootId, { action: 'finish', lease, marker: written });
        held = false;
        if (finished.status !== 'ready') fail('ROOT_MARKER_INVALID', {});
        return finished.marker;
      }
      if (result.status === 'conflict') conflict = result.conflict;
      else fail('ROOT_MARKER_INVALID', {});
    } finally {
      if (held) await request(rootId, { action: 'finish', lease });
    }
    const choice = await choose?.(conflict);
    if (!observed || !choice || choice === 'temporary') return null;
    decision = { marker: observed, choice };
  }
  return null;
}
export type ManifestEntry = { relPath: string; size: number; mtimeMs: number };
export type ManifestRequest = { mode: 'full' | 'partial'; entries: ManifestEntry[]; removed?: string[] };
export type ManifestReply = { needed: string[]; coverage: RootCoverage };
export type RootCoverage = { rootId: string; label: string; ephemeral: boolean; status: 'ready' | 'indexing' | 'absent';
  total: number; indexed: number; failed: { relPath: string; code: string }[]; lastCompleteWalkAt: string | null;
  skippedLong: { relPath: string; recordIndex: number; name: string; length: number }[] };
export type LibraryRootsReply = { roots: LibraryRoot[]; coverage: RootCoverage[] };
export type LibraryUploadReply = { status: 'indexed' } | { status: 'failed'; code: string };
export type LibrarySearchParams = { query: string; mode?: 'auto' | 'text' | 'motif'; mismatches?: number; strands?: 'both' | 'forward' | 'reverse';
  ambiguous?: boolean; roots?: string[]; folder?: string; limit?: number; includeMap?: boolean };
export type LibraryHitSource = 'sequence' | 'primerSequence' | 'featureName' | 'annotationType' | 'note' | 'primerName' | 'description' | 'materialName' | 'filePath';
export type LibraryHit = { source: LibraryHitSource; kind: 'sequence' | 'oligo' | 'feature' | 'part' | 'primer' | 'name' | 'description';
  name?: string; type?: string; text?: string; location?: Location; strand?: 1 | -1; mismatches?: number };
export type LibraryRecordResult = { recordIndex: number | null; name: string; length: number; circular: boolean; hitCount: number; hits: LibraryHit[];
  map?: { features: { name: string; type: string; location: Location }[] } };
export type LibraryFileResult = { rootId: string; relPath: string; kind: 'molecule' | 'project'; size: number; mtimeMs: number; indexedAt: string;
  hitCount: number; records: LibraryRecordResult[] };
export type LibrarySearchResult = { query: string; mode: 'auto' | 'text' | 'motif'; files: LibraryFileResult[]; truncated: boolean; coverage: RootCoverage[] };
