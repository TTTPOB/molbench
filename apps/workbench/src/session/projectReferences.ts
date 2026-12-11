import { collectReferenceReadPackage, CoreError, isNativeArchiveName, MATERIAL_FINGERPRINT_VERSION, materialFingerprint, parseProjectArchive,
  referenceLocatorFor, referencePositionKey, verifyReferenceRelocation, type ReferenceEdge, type ReferenceReader } from '@molbench/core/document/index';
import { normalizeRelPath, type Command } from '@molbench/protocol';
import { businessError, businessErrorData } from '@molbench/protocol/errors';
import type { ReferencePosition, ReferenceReadPackage } from '@molbench/protocol/schema';
import type { SessionSnapshot } from '../../../bridge/snapshot.ts';
import { readFileHandle } from '../files/fileBindings.ts';
import { locateInBrowserRoots, readRootMarker, resolveFileParent, type BrowserRootsClient } from '../library/browserRoots.ts';

type OpenedDocument = SessionSnapshot['workspace']['openedDocuments'][number];
type Unavailable = Exclude<Awaited<ReturnType<ReferenceReader>>, { bytes: unknown }>;
const inaccessible = <Reason extends string>(reason: Reason) => ({ status: 'inaccessible', reason }) as const;
const osError = (cause: unknown) => cause instanceof DOMException ? cause.name : undefined;
const missingFile = (cause: unknown) => osError(cause) === 'NotFoundError' || osError(cause) === 'TypeMismatchError';
const permissionFailure = (cause: unknown) => osError(cause) === 'NotAllowedError' || osError(cause) === 'SecurityError';
const accessFailure = (cause: unknown) => missingFile(cause) || permissionFailure(cause) || osError(cause) === 'NotReadableError';
const cannotRead = (reason: string) => businessError('REFERENCE_FILE_INACCESSIBLE', { reason });

function browserReferenceFiles(library: BrowserRootsClient) {
  // Roots, capabilities and reference edges all belong to this command's workspace snapshot.
  const { roots, access } = library.state;
  const onDenied = (id: string, cause: unknown) => library.readFailed(id, cause);
  const rootChecks = new Map<string, Promise<FileSystemDirectoryHandle | Unavailable>>();
  async function checkedRoot(rootId: string): Promise<FileSystemDirectoryHandle | Unavailable> {
    const root = roots.find(entry => entry.rootId === rootId);
    if (!root) return inaccessible('root-not-attached');
    if (root.ephemeral) return inaccessible('root-ephemeral');
    await library.waitForRootAccess(rootId);
    const capability = library.state.access[rootId];
    if (!capability?.handle || capability.permission !== 'granted') return inaccessible('root-not-authorized');
    try { return (await readRootMarker(capability.handle))?.rootId === rootId ? capability.handle : inaccessible('root-marker-mismatch'); }
    catch (cause) {
      if (cause instanceof Error && 'code' in cause && cause.code === 'ROOT_MARKER_INVALID') return inaccessible('root-marker-mismatch');
      if (!accessFailure(cause)) throw cause;
      await onDenied(rootId, cause);
      return inaccessible(permissionFailure(cause) ? 'root-not-authorized' : osError(cause) === 'TypeMismatchError' ? 'root-marker-mismatch' : 'root-not-readable');
    }
  }
  const mountedRoot = (rootId: string) => {
    const known = rootChecks.get(rootId);
    if (known) return known;
    const result = checkedRoot(rootId);
    rootChecks.set(rootId, result);
    return result;
  };
  type Entry = FileSystemFileHandle | Unavailable;
  async function resolve(location: ReferencePosition): Promise<Entry> {
    const root = await mountedRoot(location.rootId);
    if ('status' in root) return root;
    let parent;
    try { parent = await resolveFileParent(root, location.path); }
    catch (cause) {
      if (!accessFailure(cause)) throw cause;
      if (missingFile(cause)) return { status: 'missing', reason: 'parent-not-accessible' };
      await onDenied(location.rootId, cause);
      return inaccessible(permissionFailure(cause) ? 'root-not-authorized' : 'parent-not-accessible');
    }
    try { return await parent.directory.getFileHandle(parent.name); }
    catch (cause) {
      if (!accessFailure(cause)) throw cause;
      if (osError(cause) === 'NotFoundError') return { status: 'missing', reason: 'file-not-found' };
      await onDenied(location.rootId, cause);
      return inaccessible(permissionFailure(cause) ? 'root-not-authorized' : osError(cause) === 'TypeMismatchError' ? 'not-a-file' : 'path-not-accessible');
    }
  }
  return { roots, access, onDenied, mountedRoot, resolve };
}

export type DeepLinkFileResult = { handle: FileSystemFileHandle; file: File; rootId: string; path: string }
  | { reason: 'root-not-attached' | 'root-not-authorized' | 'root-marker-mismatch' | 'root-ephemeral' | 'missing' | 'ambiguous' | 'inaccessible'; rootId?: string };

type DeepLinkFileFailure = Extract<DeepLinkFileResult, { reason: string }>;

/** Resolve using saved native files only. Permission can only be requested by the caller's user action. */
export async function resolveDeepLinkFile(
  library: BrowserRootsClient, target: { rootId: string; path: string; material?: number; digest: string },
): Promise<DeepLinkFileResult> {
  const { rootId, material, digest } = target;
  const path = normalizeRelPath(target.path);
  const original = { rootId, path };
  if (!isNativeArchiveName(path)) return { reason: 'missing', rootId };
  const kind = /\.mbmol$/i.test(path) ? 'molecule' : 'project';
  const { resolve, onDenied } = browserReferenceFiles(library);
  const open = async (here: ReferencePosition): Promise<{ handle: FileSystemFileHandle; file: File } | DeepLinkFileFailure> => {
    if (!isNativeArchiveName(here.path) || /\.mbmol$/i.test(here.path) !== (kind === 'molecule'))
      return { reason: 'missing', rootId: here.rootId };
    const handle = await resolve(here);
    if ('status' in handle) {
      const { reason } = handle;
      if (reason === 'root-not-attached' || reason === 'root-not-authorized' || reason === 'root-marker-mismatch' || reason === 'root-ephemeral')
        return { reason, rootId: here.rootId };
      return { reason: handle.status === 'missing' || reason === 'not-a-file' ? 'missing' : 'inaccessible', rootId: here.rootId };
    }
    try { return { handle, file: await handle.getFile() }; }
    catch (cause) {
      if (!accessFailure(cause)) throw cause;
      await onDenied(here.rootId, cause);
      return { reason: missingFile(cause) ? 'missing' : permissionFailure(cause) ? 'root-not-authorized' : 'inaccessible', rootId: here.rootId };
    }
  };

  const direct = await open(original);
  if ('handle' in direct) return { ...direct, ...original };
  if (direct.reason !== 'missing' && direct.reason !== 'root-not-attached') return direct;

  const clue = await library.referenceHints({ ...original, digest, digestVersion: MATERIAL_FINGERPRINT_VERSION });
  const handles: FileSystemFileHandle[] = [];
  let blocked: DeepLinkFileFailure | undefined;
  const matches = await verifyReferenceRelocation(original, clue, async (here, fromMove) => {
    const found = await open(here);
    if (!('handle' in found)) {
      if (found.reason === 'root-not-authorized' || found.reason === 'inaccessible') blocked ??= found;
      return;
    }
    const { file, handle } = found;
    let archive;
    try { archive = await parseProjectArchive(file, { kind, lazy: true }); }
    catch (cause) {
      // A stale hint can point to a damaged archive or to a path now occupied by a different format.
      if (cause instanceof CoreError) return;
      if (!accessFailure(cause)) throw cause;
      await onDenied(here.rootId, cause);
      if (!missingFile(cause)) blocked ??= { reason: permissionFailure(cause) ? 'root-not-authorized' : 'inaccessible', rootId: here.rootId };
      return;
    }
    if (!fromMove) {
      const { sequences, primers } = archive.project.strategy;
      const record = sequences.find(entry => entry.id === (material ?? archive.document?.rootMoleculeId));
      if (!record?.molecular_content) return;
      try {
        if (await materialFingerprint({ ...record, molecular_content: record.molecular_content }, primers) !== digest) return;
      } catch (cause) {
        if (businessErrorData(cause).code !== 'REFERENCE_MISSING_PRIMER') throw cause;
        return;
      }
    }
    const id = await browserReferenceIdentity(handle, handles);
    return { id, here, handle, file };
  });
  if (matches.length > 1) return { reason: 'ambiguous' };
  if (blocked) return blocked;
  const match = matches[0];
  return match ? { handle: match.handle, file: match.file, rootId: match.here.rootId, path: match.here.path } : direct;
}

async function browserReferenceIdentity(handle: FileSystemFileHandle, handles: FileSystemFileHandle[]) {
  for (const [id, seen] of handles.entries()) if (await handle.isSameEntry(seen)) return String(id);
  handles.push(handle);
  return String(handles.length - 1);
}

export async function prepareBrowserReferenceRead(
  command: Pick<Command, 'operation' | 'target' | 'sourceId' | 'kind'>, referenceFile: FileSystemFileHandle | undefined, document: OpenedDocument, library: BrowserRootsClient,
): Promise<{ target?: ReferencePosition; referenceReadPackage?: ReferenceReadPackage }> {
  const { binding } = document;
  if (binding?.owner !== 'browser') {
    if (referenceFile) throw cannotRead(binding ? 'viewport-unavailable' : 'holder-unsaved');
    return {};
  }

  const { roots, access, onDenied, mountedRoot, resolve } = browserReferenceFiles(library);
  const locate = async (handle: FileSystemFileHandle, preferredRoot?: string, holderOnly = false): Promise<ReferencePosition | undefined> => {
    const locations = [];
    for await (const { rootId, path, rootLabel, depth } of locateInBrowserRoots(handle, { roots, access }, onDenied)) {
      if (holderOnly && 'status' in await mountedRoot(rootId)) continue;
      if (rootId === preferredRoot) return { rootId, path, rootLabel };
      locations.push({ depth, position: { rootId, path, rootLabel } });
    }
    // A nested mount must not narrow the relative paths already readable from its authorized ancestor.
    return locations.sort((a, b) => b.depth - a.depth)[0]?.position;
  };
  const bound = await readFileHandle(binding.bindingId);
  const holder = bound?.kind === 'file' ? await locate(bound, undefined, true) : undefined;
  const target = referenceFile ? await locate(referenceFile, holder?.rootId) : command.target;
  const edges = document.referenceEdges;
  let proposed: ReferenceEdge | undefined;
  if (command.operation === 'previewAddProjectReference' || command.operation === 'previewRelocateProjectReference') {
    if (!target) throw cannotRead('target-outside-mounted-roots');
    const root = await mountedRoot(target.rootId);
    if ('status' in root) {
      if (root.reason === 'root-ephemeral') throw businessError('REFERENCE_EPHEMERAL_ROOT');
      throw cannotRead(root.reason);
    }
    const old = edges.find(edge => edge.sourceId === command.sourceId);
    const kind = command.operation === 'previewAddProjectReference' ? command.kind : old?.reference.kind;
    if (kind === 'PROJECT_TARGET' || kind === 'MOLECULE_ROOT') proposed = { sourceId: old?.sourceId ?? -1, reference: { ...referenceLocatorFor(holder, target), kind } };
  }

  type Entry = FileSystemFileHandle | Unavailable;
  const handles: FileSystemFileHandle[] = bound?.kind === 'file' ? [bound] : [];
  const entries = new Map<string, Entry>(holder && bound?.kind === 'file' ? [[referencePositionKey(holder), bound]] : []);
  const identify = async (location: ReferencePosition) => {
    const key = referencePositionKey(location);
    const entry = entries.get(key) ?? await resolve(location);
    entries.set(key, entry);
    if ('status' in entry) return;
    return browserReferenceIdentity(entry, handles);
  };
  const read: ReferenceReader = async location => {
    const entry = entries.get(referencePositionKey(location));
    if (!entry) throw new Error('The graph must identify a reference before reading it');
    if ('status' in entry) return entry;
    try { return { bytes: await (await entry.getFile()).arrayBuffer() }; }
    catch (cause) {
      if (!accessFailure(cause)) throw cause;
      await onDenied(location.rootId, cause);
      // The parent may have disappeared after traversal. Only a fresh parent lookup can prove absence.
      if (osError(cause) === 'NotFoundError') {
        const current = await resolve(location);
        if ('status' in current) return current;
      }
      return inaccessible('path-not-accessible');
    }
  };
  return { ...(target ? { target } : {}), referenceReadPackage: await collectReferenceReadPackage({ holder, read, identify, hints: query => library.referenceHints(query) }, binding.bindingId, edges, proposed) };
}
