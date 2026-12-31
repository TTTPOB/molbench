import { businessErrorData, decodeBusinessError, errorFromData } from '@molbench/protocol/errors';
import { bridgePath, businessError, mountRootIdentity, newRootId, newRootMarker, normalizeRelPath, parseRootMarker, replacementRootMarker, ROOT_MARKER_FILE, serializeRootMarker } from '@molbench/protocol';
import type { AttachRootRequest, LibraryRoot, LibraryRootsReply, LibraryUploadReply, ManifestReply, RootConflict, RootConflictChoice, RootCoverage, RootIdentityReply, RootMarker } from '@molbench/protocol';
import type { ReferenceHintQuery, ReferenceHints } from '@molbench/protocol/schema';
import { isNativeArchiveName } from '@molbench/core/document/projectArchive';
import { createDirectoryScanner } from './directoryScan.ts';
import type { DirectoryChange } from './directoryManifest.ts';
import { writeFile } from '@molbench/utils/browserFileAccess';
import { t, errorDisplayMessage } from '@molbench/i18n';
import { browserRootLocation, readRootHandle, storeRootHandle, removeRootHandle } from '../files/fileBindings.ts';
import type { WorkbenchDecision } from '@molbench/ui/components/WorkbenchViewContext';
import { queryHandlePermission } from '../files/fileSystemProbe.ts';
import type { PermissionHandle, PermissionMode } from '../files/fileSystemProbe.ts';
import { sessionRequest } from '../session/bridge.ts';
import { getSessionId } from '../workspace/sessionContext.ts';

export type RootProgress = { phase: 'walking' | 'uploading' | 'idle' | 'failed'; completed: number; total: number; error?: string; errorCode?: string };
export type RootAccess = { handle: FileSystemDirectoryHandle | null; permission: PermissionState; markerStatus?: 'needs-write' | 'write-denied' | 'temporary'; generation?: number };
export type BrowserRootsState = { roots: LibraryRoot[]; access: Record<string, RootAccess>; progress: Record<string, RootProgress>; coverage: RootCoverage[]; activeRootId?: string; focusRoot?: { rootId: string; sequence: number; relPath?: string }; notice?: string };
export const emptyRootsState = (): BrowserRootsState => ({ roots: [], access: {}, progress: {}, coverage: [] });
const clients = new Map<string, BrowserRootsClient>();
const errorName = (cause: unknown) => cause && typeof cause === 'object' && 'name' in cause ? cause.name : undefined;
// Directory APIs without the optional permission method still support direct access.
const permission = async (handle: FileSystemDirectoryHandle) => (await queryHandlePermission(handle, 'read')) ?? 'granted';

function permissionFailure(cause: unknown): boolean {
  if (errorName(cause) === 'NotAllowedError' || errorName(cause) === 'SecurityError') return true;
  return !!cause && typeof cause === 'object' && 'cause' in cause && permissionFailure(cause.cause);
}
async function readRootMarkerText(handle: FileSystemDirectoryHandle) {
  try { return await (await (await handle.getFileHandle(ROOT_MARKER_FILE)).getFile()).text(); }
  catch (cause) { if (errorName(cause) === 'NotFoundError') return null; throw cause; }
}
export async function readRootMarker(handle: FileSystemDirectoryHandle) {
  const text = await readRootMarkerText(handle);
  return text === null ? null : parseRootMarker(text);
}
const readOnlyMarker = () => businessError('ROOT_MARKER_INVALID', { readOnly: true });
async function writeRootMarker(handle: FileSystemDirectoryHandle, marker: RootMarker, { create = false, replacingInvalid = false } = {}) {
  try {
    await writeFile(await handle.getFileHandle(ROOT_MARKER_FILE, { create }), serializeRootMarker(marker));
    const written = await readRootMarker(handle);
    return written?.rootId === marker.rootId && written.token === marker.token ? written : null;
  } catch (cause) {
    const named = (name: string) => errorName(cause) === name || cause instanceof Error && errorName(cause.cause) === name;
    if (permissionFailure(cause) || named('NoModificationAllowedError')) {
      if (replacingInvalid) throw readOnlyMarker();
      return null;
    }
    if (['NotReadableError', 'QuotaExceededError', 'AbortError'].some(named)) return null;
    throw cause;
  }
}
async function requestWritePermission(handle: FileSystemDirectoryHandle) {
  return (await (handle as PermissionHandle).requestPermission?.({ mode: 'readwrite' }) ?? await queryHandlePermission(handle, 'readwrite') ?? 'granted') === 'granted';
}

type EntryMove = Readonly<{ rootId: string; oldPath: string; newPath: string; name: string }>;
type MoveState = Readonly<{ busy: boolean; pending?: EntryMove }>;

export class BrowserRootsClient {
  state = emptyRootsState();
  private disposed = false;
  private scanner = createDirectoryScanner();
  private progressListeners = new Set<() => void>();
  private published?: BrowserRootsState;
  readonly getCoverage = () => this.state.coverage;
  readonly getProgress = () => this.state.progress;
  readonly subscribeProgress = (listener: () => void) => {
    this.progressListeners.add(listener);
    return () => { this.progressListeners.delete(listener); };
  };
  private loading = new Set<string>();
  private restoring = new Map<string, Promise<FileSystemDirectoryHandle | undefined>>();
  async waitForRootAccess(rootId: string) { await this.restoring.get(rootId); }
  private lanes = new Map<string, Promise<unknown>>();
  private scans = new Map<string, AbortController>();
  private known = new Map<string, Set<string>>();
  readonly sessionId: string;
  private publish: (state: BrowserRootsState) => void;
  private requestDecision?: (decision: WorkbenchDecision) => Promise<unknown>;
  private readonly excludedDirectoryNames: readonly string[];
  constructor(sessionId: string, publish: (state: BrowserRootsState) => void, requestDecision: ((decision: WorkbenchDecision) => Promise<unknown>) | undefined, excludedDirectoryNames: readonly string[]) {
    this.requestDecision = requestDecision;
    this.excludedDirectoryNames = excludedDirectoryNames;
    window.addEventListener('focus', this.refreshOnVisible);
    document.addEventListener('visibilitychange', this.refreshOnVisible);
    this.sessionId = sessionId; this.publish = publish; clients.set(sessionId, this);
  }
  private refreshOnVisible = () => { if (!document.hidden) void this.refreshPermissions().catch(cause => { for (const root of this.state.roots) this.fail(root.rootId, cause); }); };
  async refreshPermissions(rootId?: string) {
    await Promise.all(this.state.roots.filter(root => !rootId || root.rootId === rootId).map(async root => {
      const access = this.state.access[root.rootId];
      if (!access?.handle) return;
      const allowed = await permission(access.handle);
      // A later reauthorization or removal owns the entry now.
      if (this.disposed || this.state.access[root.rootId] !== access || allowed === access.permission) return;
      this.state.access = { ...this.state.access, [root.rootId]: { ...access, permission: allowed,
        generation: (access.generation ?? 0) + (allowed === 'granted' ? 1 : 0) } };
      if (allowed === 'granted') await this.verify(root, access.handle);
      else this.scans.get(root.rootId)?.abort();
      this.emit();
    }));
  }
  async readFailed(rootId: string, cause: unknown) {
    if (errorName(cause) === 'NotAllowedError') await this.refreshPermissions(rootId);
  }
  activate(rootId: string, focus = false) {
    this.state.activeRootId = rootId;
    if (focus) { this.state.focusRoot = { rootId, sequence: (this.state.focusRoot?.sequence ?? 0) + 1 }; this.state.notice = t('collab:library.roots.alreadyAdded'); }
    this.emit();
  }
  private emit() {
    if (this.disposed) return;
    for (const listener of this.progressListeners) listener();
    const previous = this.published, current = this.state;
    // Root content/status has local subscribers. A background recheck must not invalidate workspace chrome.
    if (previous && previous.roots === current.roots && previous.access === current.access && previous.activeRootId === current.activeRootId
      && previous.focusRoot === current.focusRoot && previous.notice === current.notice) return;
    this.published = { ...current };
    this.publish(this.state = { ...current });
  }
  private path(name: string, rootId?: string) { return bridgePath(name, { sessionId: this.sessionId, ...(rootId ? { rootId } : {}) }); }
  referenceHints(query: ReferenceHintQuery) {
    return sessionRequest<ReferenceHints>(this.path('referenceHints'), query);
  }
  // Reserve the workspace before touching disk. Since another move cannot start until its
  // predecessor is recorded, at most one failed record can be outstanding, even across remounts.
  private moveState: MoveState = { busy: false };
  readonly getMoveState = () => this.moveState;
  private publishMove(state: MoveState) {
    this.moveState = state;
    for (const listener of this.progressListeners) listener();
  }
  async moveEntry(move: EntryMove, relocate: () => Promise<void>) {
    if (this.moveState.busy || this.moveState.pending) throw new Error(t('collab:projectReferences.moveRecordBlocked'));
    this.publishMove({ busy: true });
    let pending: EntryMove | undefined;
    try {
      await relocate();
      if (move.oldPath !== move.newPath) {
        try { await this.recordMove(move); }
        catch { pending = move; }
      }
    } finally { this.publishMove({ busy: false, pending }); }
  }
  async retryMoveRecord() {
    const { busy, pending } = this.moveState;
    if (busy || !pending) return;
    this.publishMove({ busy: true, pending });
    try { await this.recordMove(pending); }
    catch (cause) {
      this.publishMove({ busy: false, pending });
      throw cause;
    }
    this.publishMove({ busy: false });
  }
  private async recordMove({ rootId, oldPath, newPath }: EntryMove) {
    if (this.state.roots.some(root => root.rootId === rootId && root.ephemeral)) return;
    const handle = this.attachedHandle(rootId);
    if (!handle || (await readRootMarker(handle))?.rootId !== rootId) throw businessError('ROOT_EXPECTED_ID');
    return sessionRequest(this.path('rootMove', rootId), { oldPath, newPath });
  }
  private progress(rootId: string, value: RootProgress) {
    this.state.progress = { ...this.state.progress, [rootId]: value };
    if (this.disposed) return;
    // Progress and root-action status both have local subscribers, not workspace consumers.
    for (const listener of this.progressListeners) listener();
  }
  fail(rootId: string, cause: unknown) {
    const code = decodeBusinessError(cause)?.code;
    this.progress(rootId, { phase: 'failed', completed: 0, total: 0, error: errorDisplayMessage(cause), errorCode: code });
  }
  adopt(roots: readonly LibraryRoot[], coverage?: RootCoverage[]) {
    if (coverage) this.state.coverage = coverage;
    if (JSON.stringify(this.state.roots) === JSON.stringify(roots)) {
      if (coverage) this.emit();
      return;
    }
    this.state.roots = [...roots];
    const ids = new Set(roots.map(root => root.rootId));
    if (this.state.activeRootId && !ids.has(this.state.activeRootId)) this.state.activeRootId = roots[0]?.rootId;
    for (const [id, scan] of this.scans) if (!ids.has(id)) scan.abort();
    this.state.access = Object.fromEntries(Object.entries(this.state.access).filter(([id]) => ids.has(id)));
    if (!coverage) {
      this.state.coverage = this.state.coverage.filter(root => ids.has(root.rootId));
      void this.refreshCoverage().catch(cause => { for (const root of this.state.roots) this.fail(root.rootId, cause); });
    }
    for (const root of roots) {
      const access = this.state.access[root.rootId];
      if (access) continue;
      if (this.loading.has(root.rootId)) continue;
      const { rootId } = root;
      this.loading.add(rootId);
      const restoring = this.restore(rootId);
      this.restoring.set(rootId, restoring);
      void restoring.then(async handle => {
        const mounted = this.state.roots.find(candidate => candidate.rootId === rootId);
        if (mounted && handle) await this.verify(mounted, handle);
      }).catch(cause => this.fail(rootId, cause)).finally(() => {
        this.restoring.delete(rootId);
        this.loading.delete(rootId);
      });
    }
    this.emit();
  }
  async refreshCoverage() {
    const current = await sessionRequest<LibraryRootsReply>(this.path('roots'));
    this.state.coverage = current.coverage.filter(root => this.state.roots.some(attached => attached.rootId === root.rootId));
    this.emit();
  }
  private async restore(rootId: string) {
    const handle = await readRootHandle(rootId, this.sessionId);
    const allowed = handle ? await permission(handle) : 'prompt';
    if (this.disposed || !this.state.roots.some(root => root.rootId === rootId) || this.state.access[rootId]?.handle) return;
    this.state.access = { ...this.state.access, [rootId]: { handle, permission: allowed } }; this.emit();
    if (handle && allowed === 'granted') return handle;
  }
  private checking = new Map<string, Promise<string | undefined>>();
  private async verify(root: LibraryRoot, handle: FileSystemDirectoryHandle, focus = false, scan = true) {
    const { rootId } = root;
    let pending = this.checking.get(rootId);
    if (!pending) {
      this.scans.get(rootId)?.abort();
      pending = this.attachIdentity(handle, root.label, root).finally(() => this.checking.delete(rootId));
      this.checking.set(rootId, pending);
    }
    const checked = await pending;
    if (checked && focus) this.activate(checked, checked === rootId);
    if (checked && scan) void this.reindex(checked);
    return checked;
  }
  reconnect() {
    for (const root of this.state.roots) {
      const access = this.state.access[root.rootId];
      if (access?.handle && access.permission === 'granted') void this.verify(root, access.handle).catch(cause => this.fail(root.rootId, cause));
    }
  }
  private validateLabel(value: string, except?: string) {
    return !value.trim() ? t('collab:library.roots.nameRequired')
      : this.state.roots.some(root => root.rootId !== except && root.label === value.trim()) ? t('collab:library.roots.nameExists') : undefined;
  }
  async rename(rootId: string) {
    const root = this.state.roots.find(root => root.rootId === rootId);
    if (!root || !this.requestDecision) return;
    const label = await this.requestDecision({ title: t('collab:library.roots.rename'),
      input: { label: t('collab:library.roots.displayName'), defaultValue: root.label, validate: value => this.validateLabel(value, rootId) },
      options: [{ value: 'cancel', label: t('ui:cancel') }, { value: 'save', label: t('ui:save'), primary: true }] });
    if (!label || typeof label !== 'object' || !('input' in label) || typeof label.input !== 'string') return;
    await sessionRequest(this.path('roots'), { rootId, label: label.input, ephemeral: root.ephemeral });
    await this.refreshCoverage();
  }
  private copyDecisions = Promise.resolve();
  private chooseCopy(handle: FileSystemDirectoryHandle, conflict: RootConflict): Promise<RootConflictChoice | undefined> {
    const next = this.copyDecisions.then(() => this.decideCopy(handle, conflict));
    this.copyDecisions = next.then(() => {}, () => {});
    return next;
  }
  private async decideCopy(handle: FileSystemDirectoryHandle, conflict: RootConflict): Promise<RootConflictChoice | undefined> {
    if (this.disposed) return;
    const { other, suggestion } = conflict;
    const option = (value: 'replace' | 'keep', label: string) => ({ value, label, primary: suggestion === value,
      onChoose: async () => await requestWritePermission(handle) ? value : 'temporary' });
    const choice = await this.requestDecision?.({ title: t('collab:library.roots.copiedTitle'),
      message: t('collab:library.roots.copyDetails', { name: other.label, at: new Date(other.firstSeenAt).toLocaleString() }),
      options: [option('replace', t('collab:library.roots.addNewIdentity')), option('keep', t('collab:library.roots.keepIdentity')),
        { value: 'temporary', label: t('collab:library.roots.openTemporary') }] });
    return choice === 'replace' || choice === 'keep' || choice === 'temporary' ? choice : undefined;
  }
  private async attachIdentity(handle: FileSystemDirectoryHandle, label: string, previous?: LibraryRoot, options: { write?: boolean; expectedRootId?: string; replacement?: RootMarker } = {}) {
    const { write = false, expectedRootId, replacement } = options;
    const read = async () => {
      const marker = await readRootMarker(handle);
      if (expectedRootId && marker?.rootId !== expectedRootId) throw businessError('ROOT_EXPECTED_ID');
      return marker;
    };
    let marker = replacement ?? await read();
    const writePermission = (await queryHandlePermission(handle, 'readwrite')) ?? 'granted';
    let markerStatus: RootAccess['markerStatus'];
    if (!marker) {
      if (write || writePermission === 'granted') marker = await writeRootMarker(handle, newRootMarker(), { create: true });
      if (!marker) markerStatus = write || writePermission !== 'prompt' ? 'write-denied' : 'needs-write';
    }
    if (marker) {
      marker = await mountRootIdentity({ read, label, replacement, writable: writePermission === 'granted' || write,
        write: next => writeRootMarker(handle, next, { replacingInvalid: next === replacement }), location: id => browserRootLocation(handle, id),
        request: (id, body) => sessionRequest<RootIdentityReply>(this.path('rootIdentity', id), body),
        choose: conflict => {
          if (expectedRootId) throw businessError('ROOT_EXPECTED_ID');
          return this.chooseCopy(handle, conflict);
        } });
      if (!marker) markerStatus = 'temporary';
    }
    if (this.disposed) return;
    if (expectedRootId && marker?.rootId !== expectedRootId) throw businessError('ROOT_EXPECTED_ID');
    const rootId = marker?.rootId ?? (previous?.ephemeral ? previous.rootId : newRootId());
    const replaceRootId = previous && previous.rootId !== rootId ? previous.rootId : undefined;
    const root = { rootId, label, ephemeral: !marker, browser: true, replaceRootId } satisfies AttachRootRequest;
    const access = { handle, permission: await permission(handle), markerStatus, generation: (this.state.access[previous?.rootId ?? rootId]?.generation ?? 0) + 1 };
    const movingActive = !!replaceRootId && this.state.activeRootId === replaceRootId;
    const adding = !this.state.roots.some(root => root.rootId === rootId);
    if (adding) this.loading.add(rootId);
    try {
      await storeRootHandle(rootId, handle, this.sessionId);
      const reply = await sessionRequest<LibraryRootsReply>(this.path('roots'), root);
      this.state.access = { ...this.state.access, [rootId]: access };
      if (replaceRootId) {
        this.scans.get(replaceRootId)?.abort();
        delete this.state.access[replaceRootId];
        await removeRootHandle(replaceRootId, this.sessionId);
      }
      // The attach response already includes the coverage needed by the initial scan.
      this.adopt(reply.roots, reply.coverage);
      if (movingActive) this.activate(rootId); else this.emit();
    } finally { if (adding) this.loading.delete(rootId); }
    return rootId;
  }
  async attach(handle: FileSystemDirectoryHandle, { expectedRootId }: { expectedRootId?: string } = {}) {
    const text = await readRootMarkerText(handle);
    let marker: RootMarker | null = null;
    let replacement: RootMarker | undefined;
    if (text !== null) {
      try { marker = parseRootMarker(text); }
      catch (cause) {
        if (!(cause instanceof Error && 'code' in cause && cause.code === 'ROOT_MARKER_INVALID') || expectedRootId || !this.requestDecision) throw cause;
        if (await queryHandlePermission(handle, 'readwrite') === 'denied') throw readOnlyMarker();
        const choice = await this.requestDecision({ title: t('collab:library.roots.invalidMarkerTitle'),
          message: t('collab:library.roots.invalidMarkerReplace'),
          options: [{ value: 'cancel', label: t('ui:cancel') },
            { value: 'replace', label: t('collab:library.roots.replaceMarker'), primary: true, onChoose: () => requestWritePermission(handle) }] });
        if (choice === false) throw readOnlyMarker();
        if (choice !== true) return null;
        marker = replacement = replacementRootMarker(text);
      }
    }
    if (expectedRootId && marker?.rootId !== expectedRootId) throw businessError('ROOT_EXPECTED_ID');
    let previous: LibraryRoot | undefined;
    for (const root of this.state.roots) {
      const existing = this.state.access[root.rootId]?.handle ?? await readRootHandle(root.rootId, this.sessionId);
      if (existing && await existing.isSameEntry(handle)) { previous = root; break; }
    }
    const matching = this.state.roots.find(root => root.rootId === marker?.rootId);
    if (!previous && matching && !await readRootHandle(matching.rootId, this.sessionId)) previous = matching;
    let label = previous?.label ?? handle.name;
    if (this.validateLabel(label, previous?.rootId)) {
      let initial = '', suffix = 2;
      for (const access of Object.values(this.state.access)) {
        if (!access.handle || access.permission !== 'granted') continue;
        const path = await access.handle.resolve(handle);
        if (path?.length) { initial = path.length > 1 ? path.slice(-2).join('/') : access.handle.name + '/' + handle.name; break; }
      }
      if (!initial) { do { initial = handle.name + ' (' + suffix++ + ')'; } while (this.validateLabel(initial, previous?.rootId)); }
      const choice = await this.requestDecision?.({ title: t('collab:library.roots.distinguishTitle'), message: t('collab:library.roots.distinguishMessage'),
        input: { label: t('collab:library.roots.displayName'), defaultValue: initial, validate: value => this.validateLabel(value, previous?.rootId) },
        options: [{ value: 'cancel', label: t('ui:cancel') }, { value: 'add', label: t('collab:library.roots.attach'), primary: true }] });
      if (!choice || typeof choice !== 'object' || !('input' in choice) || typeof choice.input !== 'string') return null;
      label = choice.input;
    }
    // An explicit reconnect must run its own identity check, not join an ordinary background verification.
    if (previous && !replacement && !expectedRootId) {
      await this.verify(previous, handle, true);
      return handle;
    }
    const rootId = await this.attachIdentity(handle, label, previous, { expectedRootId, replacement, write: !!replacement });
    if (rootId) { this.activate(rootId, rootId === previous?.rootId); void this.reindex(rootId); }
    return expectedRootId && rootId !== expectedRootId ? null : handle;
  }
  async writeMarker(rootId: string) {
    const root = this.state.roots.find(value => value.rootId === rootId), access = this.state.access[rootId];
    if (!root?.ephemeral || !access?.handle) return;
    if (await requestWritePermission(access.handle)) {
      const marked = await this.attachIdentity(access.handle, root.label, root, { write: true });
      if (marked) void this.reindex(marked);
    } else {
      this.state.access = { ...this.state.access, [rootId]: { ...access, markerStatus: 'write-denied' } };
      this.emit();
    }
  }
  async reauthorize(rootId: string, { reindex = true, mode = 'read', activate = true }: { reindex?: boolean; mode?: PermissionMode; activate?: boolean } = {}) {
    const handle = this.state.access[rootId]?.handle;
    if (!handle) throw new Error(t('collab:library.roots.chooseAgain'));
    const allowed = await (handle as PermissionHandle).requestPermission?.({ mode }) ?? await queryHandlePermission(handle, mode) ?? 'granted';
    const readAccess = mode === 'read' || allowed === 'granted' ? allowed : await permission(handle);
    this.state.access = { ...this.state.access, [rootId]: { ...this.state.access[rootId], handle, permission: readAccess, generation: (this.state.access[rootId]?.generation ?? 0) + 1 } };
    if (activate) this.activate(rootId); else this.emit();
    const root = this.state.roots.find(value => value.rootId === rootId);
    if (root && readAccess === 'granted' && (mode === 'read' || reindex)) await this.verify(root, handle, false, reindex);
    return allowed;
  }
  attachedHandle(rootId: string) {
    return this.state.roots.some(root => root.rootId === rootId) ? this.state.access[rootId]?.handle ?? null : null;
  }
  async resolveFile(rootId: string, relPath: string) {
    const root = this.attachedHandle(rootId);
    if (!root) throw new Error(t('collab:library.roots.chooseAgain'));
    try {
      const { directory, name } = await resolveFileParent(root, relPath);
      return await directory.getFileHandle(name);
    } catch (cause) { await this.readFailed(rootId, cause); throw cause; }
  }
  async resolveFileForSave(rootId: string, relPath: string, userAction: boolean): Promise<{ handle?: FileSystemFileHandle; reason?: 'missing' | 'permission' }> {
    const root = this.attachedHandle(rootId);
    if (!root) return {};
    try {
      const allowed = await queryHandlePermission(root, 'readwrite');
      if (allowed && allowed !== 'granted') {
        const authorize = () => this.reauthorize(rootId, { mode: 'readwrite', reindex: false, activate: false });
        // A browser command arriving over SSE needs a click before it can request permission.
        const choice = userAction ? await authorize() : await this.requestDecision?.({
          title: t('collab:workbenchFiles.cliSavePermission'), timeoutMs: 270_000,
          options: [{ value: 'authorize', label: t('collab:library.roots.reauthorize'), primary: true, onChoose: authorize },
            { value: 'saveAs', label: t('collab:documentSessions.saveAs') }],
        });
        if (choice === 'cancel') throw new DOMException('Cancelled', 'AbortError');
        if (choice === 'timeout') throw businessError('DOCUMENT_SAVE_DECISION_TIMEOUT', { name: relPath.split('/').at(-1) ?? relPath });
        if (choice !== 'granted') return { reason: 'permission' };
      }
      return { handle: await this.resolveFile(rootId, relPath) };
    } catch (cause) {
      if (permissionFailure(cause)) return { reason: 'permission' };
      if (errorName(cause) === 'NotFoundError' || errorName(cause) === 'TypeMismatchError') return { reason: 'missing' };
      throw cause;
    }
  }
  async revealHandle(handle: FileSystemFileHandle) {
    this.clearReveal();
    let location = await locateLibraryFile(handle);
    if (!location) {
      const pending = this.state.roots.find(root => this.state.access[root.rootId]?.permission !== 'granted');
      if (pending) {
        // A permission prompt may consume activation; request only one root per user action.
        await this.reauthorize(pending.rootId, { reindex: false });
        if (this.state.access[pending.rootId]?.permission !== 'granted') throw new Error(t('collab:library.roots.chooseAgain'));
        location = await locateLibraryFile(handle);
        if (!location && this.state.roots.some(root => this.state.access[root.rootId]?.permission !== 'granted')) {
          this.state.notice = t('collab:documentMenu.authorizeNext'); this.emit(); return;
        }
      }
    }
    if (!location) throw new Error(t('collab:documentMenu.outsideFolders'));
    await this.revealFile(location.rootId, location.relPath);
  }
  async revealFile(rootId: string, relPath: string) {
    if (this.state.access[rootId]?.permission !== 'granted') await this.reauthorize(rootId, { reindex: false });
    if (this.state.access[rootId]?.permission !== 'granted') throw new Error(t('collab:library.roots.chooseAgain'));
    this.state.activeRootId = rootId;
    this.state.focusRoot = { rootId, relPath: normalizeRelPath(relPath), sequence: (this.state.focusRoot?.sequence ?? 0) + 1 };
    this.state.notice = undefined; this.emit();
  }
  clearReveal() {
    if (!this.state.focusRoot?.relPath) return;
    this.state.focusRoot = { ...this.state.focusRoot, relPath: undefined }; this.emit();
  }
  async remove(rootId: string) {
    await sessionRequest(this.path('rootRemove', rootId), {});
    this.scans.get(rootId)?.abort();
    await removeRootHandle(rootId, this.sessionId);
  }
  reindex(rootId: string, changes?: readonly DirectoryChange[]): Promise<void> {
    const prior = this.lanes.get(rootId) ?? Promise.resolve();
    const next = prior.catch(() => {}).then(() => this.scan(rootId, changes)).finally(() => {
      if (this.lanes.get(rootId) === next) this.lanes.delete(rootId);
    });
    this.lanes.set(rootId, next);
    return next.catch(async cause => { if (!this.disposed) { await this.readFailed(rootId, cause); this.fail(rootId, cause); } });
  }
  private async scan(rootId: string, changes?: readonly DirectoryChange[]) {
    const access = this.state.access[rootId];
    if (this.disposed || this.checking.has(rootId) || !this.state.roots.some(root => root.rootId === rootId && !root.ephemeral) || !access?.handle || access.permission !== 'granted') return;
    // Restore persisted coverage before starting a reopened root's background check.
    if (!this.state.coverage.some(root => root.rootId === rootId)) await this.refreshCoverage();
    const { excludedDirectoryNames } = this;
    const controller = new AbortController(), signal = controller.signal;
    this.scans.set(rootId, controller);
    this.progress(rootId, { phase: 'walking', completed: 0, total: 0 });
    try {
      const manifest = await this.scanner.scan({ directory: access.handle, excludedDirectoryNames, changes }, signal,
        visited => this.progress(rootId, { phase: 'walking', completed: visited, total: 0 }));
      const { entries, complete } = manifest, files = new Map(manifest.files);
      const walkError = manifest.error ? Object.assign(new Error(manifest.error.message), manifest.error) : undefined;
      if (signal.aborted) return;
      const previous = this.known.get(rootId) ?? new Set<string>();
      const removedPaths = changes?.flatMap(change => change.type === 'disappeared' ? [change.relativePathComponents?.join('/')] : change.type === 'moved' ? [change.relativePathMovedFrom?.join('/')] : []).filter((path): path is string => !!path) ?? [];
      const removed = [...new Set([...removedPaths.filter(isNativeArchiveName), ...[...previous].filter(path => removedPaths.some(prefix => path === prefix || path.startsWith(prefix + '/')))])].filter(path => !files.has(path));
      const reply = await sessionRequest<ManifestReply>(this.path('rootManifest', rootId), { mode: !changes && complete ? 'full' : 'partial', entries, ...(changes ? { removed } : {}) }, { signal });
      this.state.coverage = [...this.state.coverage.filter(root => root.rootId !== rootId), reply.coverage];
      const known = !changes && complete ? new Set(files.keys()) : new Set([...previous, ...files.keys()]);
      for (const path of removed) known.delete(path);
      this.known.set(rootId, known);
      this.progress(rootId, { phase: 'uploading', completed: 0, total: reply.needed.length });
      let completed = 0;
      for (const path of reply.needed) {
        const handle = files.get(path);
        if (!handle) continue;
        await this.upload(rootId, path, await handle.getFile(), signal);
        this.progress(rootId, { phase: 'uploading', completed: ++completed, total: reply.needed.length });
      }
      await this.refreshCoverage();
      if (walkError) throw walkError;
      // A completed scan can contain invalid files; their structured failures live in coverage.
      this.progress(rootId, { phase: 'idle', completed, total: completed });
    } catch (cause) { if (!signal.aborted) throw cause; }
    finally { if (this.scans.get(rootId) === controller) this.scans.delete(rootId); }
  }
  canIndex(rootId: string) {
    return !this.checking.has(rootId) && this.state.roots.some(root => root.rootId === rootId && !root.ephemeral);
  }
  async upload(rootId: string, relPath: string, file: File, signal?: AbortSignal, bytes?: Uint8Array) {
    const query = new URLSearchParams({ path: relPath, size: String(file.size), mtimeMs: String(file.lastModified) });
    const reply = await sessionRequest<LibraryUploadReply>(this.path('rootFile', rootId) + '?' + query, undefined, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes ? new Blob([new Uint8Array(bytes)]) : file, signal });
    return reply;
  }
  dispose() { this.disposed = true; this.progressListeners.clear(); window.removeEventListener('focus', this.refreshOnVisible); document.removeEventListener('visibilitychange', this.refreshOnVisible); for (const scan of this.scans.values()) scan.abort(); this.scanner.dispose(); if (clients.get(this.sessionId) === this) clients.delete(this.sessionId); }
}
export async function resolveFileParent(root: FileSystemDirectoryHandle, relPath: string) {
  const parts = normalizeRelPath(relPath).split('/');
  let directory = root;
  for (const part of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(part);
  return { directory, name: parts[parts.length - 1] };
}
const active = () => clients.get(getSessionId());

export function authorizedSaveRoots(sessionId: string) {
  const state = clients.get(sessionId)?.state;
  return (state?.roots ?? []).flatMap(root => {
    const access = state?.access[root.rootId];
    return access?.handle && access.permission === 'granted' ? [{ label: root.label, handle: access.handle }] : [];
  });
}
export function getLibraryRootHandle(rootId: string) { return active()?.attachedHandle(rootId) ?? null; }
export async function resolveLibraryFile(rootId: string, relPath: string): Promise<FileSystemFileHandle> {
  const client = active();
  if (!client) throw new Error(t('collab:library.roots.chooseAgain'));
  client.activate(rootId);
  return client.resolveFile(rootId, relPath);
}
export async function* locateInBrowserRoots(handle: FileSystemHandle, state: Pick<BrowserRootsState, 'roots' | 'access'>, onDenied: (rootId: string, cause: unknown) => Promise<void>) {
  for (const { rootId, label } of state.roots) {
    const access = state.access[rootId];
    if (!access?.handle || access.permission !== 'granted') continue;
    try {
      const parts = await access.handle.resolve(handle);
      if (parts) yield { rootId, path: parts.join('/'), rootLabel: label, depth: parts.length };
    } catch (cause) { if (!permissionFailure(cause)) throw cause; await onDenied(rootId, cause); }
  }
}
export async function locateLibraryFile(handle: FileSystemFileHandle, { durable = false } = {}) {
  const client = active();
  if (client) for await (const { rootId, path } of locateInBrowserRoots(handle, client.state, (id, cause) => client.readFailed(id, cause))) {
    if (!durable || client.state.roots.some(root => root.rootId === rootId && !root.ephemeral)) return { rootId, relPath: path };
  }
  return null;
}
export async function indexSavedLibraryFile(handle: FileSystemFileHandle, bytes: Uint8Array) {
  const location = await locateLibraryFile(handle), client = active();
  if (!location || !client?.canIndex(location.rootId)) return;
  try {
    const reply = await client.upload(location.rootId, location.relPath, await handle.getFile(), undefined, bytes);
    await client.refreshCoverage();
    if (reply.status === 'failed') throw errorFromData(businessErrorData(reply, 'LIBRARY_EXTRACTION_FAILED'));
  }
  catch (cause) { client.fail(location.rootId, cause); throw cause; }
}
