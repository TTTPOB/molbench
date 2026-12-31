import { businessError, businessErrorData, decodeBusinessError, errorFromData, type ErrorArgs, type ErrorCode } from '@molbench/protocol/errors';
import { randomUUID } from 'node:crypto';
import { createEffectiveContent } from '@molbench/core/editor/effectiveContent';
import { defaultRowDisplay } from '@molbench/core/editor/types';
import { renderCircularMapSvg, renderLinearMapSvg } from '@molbench/ui/static-map';
import { contentValue, previewContent, selectPreviewCandidate } from '@molbench/protocol/content';
import { workspaceContent } from './content.ts';
import { ProjectReferenceObservations, referenceCapability } from './project-references.ts';
import type { SessionRuntime } from './load-runtime.ts';
import { JOURNAL_VERSION, migrateJournal } from './journal-migrations.ts';
import { ROOT_ID_PATTERN, type LibraryRoot, type RootMount, type RootCoverage, type LibrarySearchParams } from '@molbench/protocol';
import type { createLibraryService } from './library/index.ts';
import type { Command, DocumentOverview } from '@molbench/protocol';
import { encodeDeepLink, type DeepLink } from '@molbench/protocol/deepLinks';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import type { Revision, Molecule, MoleculeRecord, Entry } from '@molbench/protocol/schema';
import type { AlgorithmRequest } from '@molbench/utils/sequenceFiles';
import type { ExportOmission } from '@molbench/protocol/schema';
import { createSnapshotReader, type SnapshotSource, type ProjectedSession } from './session-projection.ts';
import { createViewportSelections, dirty, displayName, sessionReply } from './session-state.ts';
import type { AddOptions, AgentAnalysis, Binding, Capture, CapturedRecord, Controller, DocumentCapabilities, DocumentResultMap,
  DocumentView, EditAccepted, EditReceipt, FailedRecord, PendingOpen, ReplyMetadata, SessionRecord } from './session-state.ts';
type CommandFor<Operation extends Command['operation']> = Extract<Command, { operation: Operation }>;
type DocumentExecutionInput<Input extends Command> = Omit<Parameters<SessionRuntime['executeDocumentCommand']>[0], 'command'> & { command: Input };
type DocumentOperation = keyof DocumentResultMap;
type DocumentBusinessResult = DocumentResultMap[DocumentOperation];
type By = 'browser' | 'agent';
import { commandOutcome, isAgentAnalysisOperation } from '@molbench/protocol/operations';
type AgentRequest = { operation: Command['operation']; documentKey: unknown; startedAt: number };
type SaveRequest = { operation: 'save'; saveId: string; documentKey: string; binding: Binding | null; name: string; type: string; contentBase64: string; saveAs: boolean; descriptionHistoryCandidateId?: string };
type BrowserCommand = (Command & { operation: 'setAnnotationViewSettings' }) | SaveRequest | { operation: 'flushSelection' };
type PendingSave = { saveId: string; documentKey: string; owner: 'browser' | 'cli'; baseState: Revision; historyEntryId: string; materialState: ReturnType<Controller['getStateAt']>; binding: Binding | null; request: SaveRequest; browserId?: string | null; resolve?: (result: ReturnType<DocumentSession['reply']>) => void; reject?: (error: Error) => void };
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = (value: unknown): value is number => Number.isSafeInteger(value);
import { editLeaseMs, EDIT_FLUSH_WAIT_MS } from '@molbench/protocol/session';
import { isDeepStrictEqual } from 'node:util';
import { existsSync, readFileSync, mkdirSync, openSync, writeFileSync, fsyncSync, closeSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serialize, deserialize } from 'node:v8';
import { sessionStateDelta, OPERATIONS, expectedCommandRevision, commandDocumentKey, commandScope, validateAcknowledgement, validateBinding, validateEditBatch, validateSelection, normalizeViewportSelection, selectionAfterMoleculeChange, deletionImpact, workspaceFingerprint } from '@molbench/protocol';

export function sessionFailure<C extends ErrorCode>(status: number, code: C, ...args: ErrorArgs<NoInfer<C>>) {
  return Object.assign(businessError(code, ...args), { status });
}
function reject<C extends ErrorCode>(condition: unknown, status: number, code: C, ...args: ErrorArgs<NoInfer<C>>): asserts condition {
  if (!condition) throw sessionFailure(status, code, ...args);
}
const selectionGeometries = new WeakMap<object, { draft: ReturnType<Controller['getState']>['draft']; values: Map<unknown, (CoordinateContext & {molecule:Molecule}) | null> }>();
export class DocumentSession {
  declare runtime: SessionRuntime;
  declare stateDir: string;
  declare apiBaseUrl: string;
  declare stateSeq: number;
  declare readSnapshot: ReturnType<typeof createSnapshotReader>;
  declare records: Map<unknown, SessionRecord>;
  declare documents: DocumentView[];
  roots: LibraryRoot[] = [];
  declare library: ReturnType<typeof createLibraryService> | undefined;
  failedRecords = new Map<string, FailedRecord>();
  declare activeDocument: string | null;
  declare workspaceRevision: number;
  declare pendingOpen: PendingOpen | null;
  declare agentModified: Set<string>;
  declare activeDocumentChange: SnapshotSource['activeDocumentChange'];
  declare agentAnalyses: Map<string, AgentAnalysis>;
  readonly referenceObservations = new ProjectReferenceObservations();
  declare agentRequests: Set<AgentRequest>;
  declare editing: Map<unknown, { until: number; timer: NodeJS.Timeout }>;
  declare editWaiters: Map<unknown, Set<() => void>>;
  declare saves: Map<string, PendingSave>;
  declare journal: string;
  declare notice: SnapshotSource['notice'];
  declare onState: (state: ProjectedSession) => void;
  declare onSelection: (event: ReturnType<DocumentSession['selection']>) => void;
  declare onAgentRequests: (value: { requests: AgentRequest[] }) => void;
  declare requestBrowser: ((command: BrowserCommand, save?: PendingSave) => Promise<unknown>) | null;
  declare requestFlush: ((request: { reason: string; documentKey: unknown }) => void) | undefined;
  constructor(runtime: SessionRuntime, { stateDir, apiBaseUrl, library }: { stateDir: string; apiBaseUrl: string; library?: ReturnType<typeof createLibraryService> }) {
    this.library = library;
    this.runtime = runtime; this.stateDir = stateDir; this.apiBaseUrl = apiBaseUrl;
    this.stateSeq = 0; this.readSnapshot = createSnapshotReader(runtime); this.onAgentRequests = () => { };
    this.records = new Map(); this.documents = []; this.activeDocument = null; this.workspaceRevision = 0; this.pendingOpen = null;
    this.agentModified = new Set(); this.activeDocumentChange = null; this.agentAnalyses = new Map(); this.agentRequests = new Set(); this.editing = new Map(); this.editWaiters = new Map(); this.saves = new Map(); this.onState = () => { }; this.onSelection = () => { }; this.requestBrowser = null;
    this.journal = join(stateDir, 'session.journal'); this.notice = null;
    if (existsSync(this.journal)) {
      const bytes = readFileSync(this.journal);
      let saved: { journalVersion?: unknown } | null | undefined;
      try {
        saved = deserialize(bytes);
        const migrated = migrateJournal(saved);
        if (migrated !== null) {
          this.restore(migrated);
          return;
        }
      } catch (cause) {
        throw new Error(`Could not recover session journal ${resolve(this.journal)} (journalVersion=${saved?.journalVersion ?? 'unknown'}, expected=${JOURNAL_VERSION})`, { cause });
      }
      const path = resolve(this.journal + '.incompatible-' + Date.now());
      renameSync(this.journal, path);
      this.notice = { code: 'SESSION_JOURNAL_INCOMPATIBLE', params: { path } };
      console.error('SESSION_JOURNAL_INCOMPATIBLE ' + path + ' journalVersion=' + (saved?.journalVersion ?? 'missing') + ' expected=' + JOURNAL_VERSION);
    }
  }
  requireRoot(rootId: string) {
    const root = this.roots.find(root => root.rootId === rootId);
    reject(root, 404, 'ROOT_NOT_ATTACHED', { rootId }); return root;
  }
  attachRoot(body: Record<string, unknown>) {
    reject(typeof body.rootId === 'string' && ROOT_ID_PATTERN.test(body.rootId) && typeof body.label === 'string' && !!body.label.trim()
      && typeof body.ephemeral === 'boolean', 400, 'ROOT_INVALID');
    const rootId = body.rootId, label = body.label.trim(), ephemeral = body.ephemeral;
    let mount: RootMount | undefined;
    if (body.mount !== undefined) {
      reject(object(body.mount), 400, 'ROOT_MOUNT_INVALID');
      const binding = validateBinding({ bindingId: 'root', owner: 'cli', displayName: label, diskState: { size: 0, mtimeMs: 0 }, cliPath: body.mount.path, cliEnvironment: body.mount.cliEnvironment });
      reject(binding.owner === 'cli', 400, 'ROOT_MOUNT_INVALID');
      mount = { path: binding.cliPath, cliEnvironment: binding.cliEnvironment };
    }
    const previous = this.roots.find(root => root.rootId === rootId);
    const mounts = [...(previous?.mounts ?? [])];
    if (mount) {
      const environment = mount.cliEnvironment;
      const index = mounts.findIndex(value => environment.id !== null ? value.cliEnvironment.id === environment.id
        : value.cliEnvironment.id === null && value.cliEnvironment.label === environment.label);
      if (index < 0) mounts.push(mount); else mounts[index] = mount;
    }
    const root: LibraryRoot = { rootId, label, ephemeral, mounts };
    if (body.browser === true || previous?.browser) root.browser = true;
    let roots = this.roots;
    if (typeof body.replaceRootId === 'string' && body.replaceRootId !== rootId) {
      roots = roots.flatMap(value => {
        if (value.rootId !== body.replaceRootId) return [value];
        const { browser, ...rest } = value;
        const remaining = mount ? rest.mounts.filter(existing => existing.cliEnvironment.id !== mount.cliEnvironment.id || existing.path !== mount.path) : rest.mounts;
        const keepBrowser = !!browser && body.browser !== true;
        return keepBrowser || remaining.length ? [{ ...rest, mounts: remaining, ...(keepBrowser ? { browser: true } : {}) }] : [];
      });
    }
    if (roots !== this.roots || !isDeepStrictEqual(previous, root)) this.commit(() => {
      this.roots = previous ? roots.map(value => value.rootId === rootId ? root : value) : [...roots, root];
    });
  }
  removeRoot(rootId: string) {
    this.requireRoot(rootId);
    this.commit(() => { this.roots = this.roots.filter(root => root.rootId !== rootId); });
  }
  requireSharedRoot(rootId: string) {
    const root = this.requireRoot(rootId);
    reject(!root.ephemeral, 409, 'ROOT_EPHEMERAL', { rootId });
    return root;
  }
  rootCoverage(roots: LibraryRoot[], coverage: RootCoverage[]): RootCoverage[] {
    const byId = new Map(coverage.map(value => [value.rootId, value]));
    return roots.map(({ rootId, label, ephemeral }) => ({
      ...(byId.get(rootId) ?? { status: 'absent', total: 0, indexed: 0, failed: [], lastCompleteWalkAt: null, skippedLong: [] }), rootId, label, ephemeral,
    }));
  }
  async libraryRoots() {
    reject(this.library, 503, 'LIBRARY_UNAVAILABLE');
    const roots = this.roots;
    return { roots, coverage: this.rootCoverage(roots, await this.library.coverage(roots.filter(root => !root.ephemeral).map(root => root.rootId))) };
  }
  documentSession(key: unknown = this.activeDocument) { return this.records.get(key) || this.records.get(this.documents.find(d => d.key === key)?.sessionKey); }
  /** Unresolved choices must survive idle time; other sidecars follow restart semantics. */
  hasPendingWork() {
    return !!this.pendingOpen || !!this.saves.size || !!this.editing.size || !!this.editWaiters.size || !!this.agentRequests.size
      || [...this.records.values()].some(record => !!record.c.getState().preview);
  }
  capture(transient = false): Capture {
    return {
      roots: this.roots, workspaceRevision: this.workspaceRevision, documents: [...this.documents, ...[...this.failedRecords.values()].flatMap(failure => failure.views)], activeDocument: this.activeDocument, pendingOpen: transient ? this.pendingOpen : null,
      records: [...this.records.values()].map(({ c, editReceipts, ...record }): CapturedRecord => ({
        ...(transient ? record : {
          key: record.key, kind: record.kind, name: record.name, binding: record.binding,
          unsavedContent: record.unsavedContent,
          agentSeenContentVersion: record.agentSeenContentVersion
        }),
        ...(editReceipts ? { editReceipts: transient ? editReceipts : new Map([...editReceipts].map(([browserId, { batchId, result }]) => [browserId, { batchId, result }])) } : {}),
        recovery: c.captureRecovery({ includePreview: transient })
      })).concat([...this.failedRecords.values()].map(failure => failure.record))
    };
  }
  controller(recovery: ReturnType<Controller['captureRecovery']>, transientPreview?: ReturnType<Controller['captureRecovery']>['recovery']['preview']) { return this.runtime.createCollabController({ recovery, transientPreview }); }
  restore(saved: Capture, transient = false) {
    this.roots = saved.roots; this.workspaceRevision = saved.workspaceRevision; this.documents = saved.documents; this.activeDocument = saved.activeDocument; this.pendingOpen = saved.pendingOpen;
    const previousFailures = this.failedRecords;
    this.failedRecords = new Map(); this.records = new Map();
    for (const captured of saved.records) {
      const { recovery, ...record } = captured;
      const previous = transient ? previousFailures.get(record.key) : undefined;
      if (previous) { this.failedRecords.set(record.key, previous); continue; }
      let c: Controller;
      try { c = this.controller(recovery, transient ? recovery.recovery.preview : undefined); }
      catch (cause) {
        if (transient) throw cause;
        this.failedRecords.set(record.key, { record: captured, views: saved.documents.filter(view => view.sessionKey === record.key),
          error: businessErrorData(cause) });
        continue;
      }
      const selections = transient ? record.selections : createViewportSelections();
      reject(selections, 500, 'SESSION_PERSIST_FAILED', { reason: 'transient recovery is missing viewport selections' });
      this.records.set(record.key, { ...record, selections, c });
    }
    this.documents = saved.documents.filter(view => this.records.has(view.sessionKey));
    if (!this.documents.some(view => view.key === this.activeDocument)) this.activeDocument = this.documents[0]?.key ?? null;
  }
  persist() {
    try {
      mkdirSync(this.stateDir, { recursive: true, mode: 0o700 });
      const temporary = this.journal + '.tmp', fd = openSync(temporary, 'w', 0o600);
      try { writeFileSync(fd, serialize({ journalVersion: JOURNAL_VERSION, ...this.capture() })); fsyncSync(fd); } finally { closeSync(fd); }
      renameSync(temporary, this.journal);
      const directory = openSync(this.stateDir, 'r'); try { fsyncSync(directory); } finally { closeSync(directory); }
    } catch (cause) { const error = object(cause) ? cause : {}; throw sessionFailure(500, 'SESSION_PERSIST_FAILED', { reason: String(error.code || error.message || cause) }); }
  }
  commit<Value>(change: () => Value, { by = null, afterPersist }: { by?: By | null; afterPersist?: () => void } = {}) {
    const before = this.capture(true), fingerprint = workspaceFingerprint(this.snapshot());
    let result: Value;
    try { result = change(); if (fingerprint !== workspaceFingerprint(this.snapshot())) this.workspaceRevision++; this.persist(); }
    catch (error) { this.restore(before, true); throw error; }
    const activeKey = this.documentSession()?.key;
    if (by === 'agent') for (const previous of before.records) {
      const current = this.records.get(previous.key);
      if (current && current.key !== activeKey && current.c.getState().baseState.revision !== previous.recovery.recovery.baseState.revision) this.agentModified.add(current.key);
    }
    if (by === 'browser' && activeKey) this.agentModified.delete(activeKey);
    if (by && before.activeDocument !== this.activeDocument) this.activeDocumentChange = { by, viewKey: this.activeDocument, seq: (this.activeDocumentChange?.seq || 0) + 1 };
    for (const key of this.agentModified) if (!this.records.has(key)) this.agentModified.delete(key);
    for (const [key, analysis] of this.agentAnalyses) if (this.records.get(key)?.c.getContentVersion() !== analysis.contentVersion) this.agentAnalyses.delete(key);
    this.referenceObservations.prune(this.records, this.runtime);
    afterPersist?.();
    this.publishState();
    return result;
  }
  metadata(): ReplyMetadata {
    return { stateSeq: this.stateSeq, revision: this.documentSession()?.c.getState().baseState.revision ?? this.workspaceRevision, workspaceRevision: this.workspaceRevision };
  }
  reply<Result>(result: Result) { return sessionReply(this.metadata(), result); }
  snapshot() { return this.readSnapshot(this); }
  summary() { const snapshot = this.snapshot(); return sessionStateDelta(snapshot, snapshot); }
  publishState() {
    this.stateSeq++;
    const snapshot = this.snapshot(); this.onState(snapshot); return snapshot;
  }
  assertRevision(command: Parameters<typeof expectedCommandRevision>[1] & { readonly baseRevision?: unknown }) {
    const snapshot = this.snapshot(), expected = expectedCommandRevision(snapshot, command, this.workspaceRevision);
    if (command.documentKey) reject(this.records.get(command.documentKey), 422, 'DOCUMENT_SESSIONS_NO_DOCUMENT', { documentKey: String(command.documentKey) });
    reject(expected !== null, 422, 'DOCUMENT_SESSIONS_NO_DOCUMENT');
    reject(integer(command.baseRevision) && command.baseRevision >= 0, 400, 'INVALID_BASE_REVISION');
    reject(expected === command.baseRevision, 409, 'STALE_REVISION', { expected, received: command.baseRevision });
  }
  requireRecord(key?: unknown) { const r = key === undefined ? this.documentSession() : this.records.get(key); reject(r, 422, 'DOCUMENT_SESSIONS_NO_DOCUMENT', { documentKey: key == null ? null : String(key) }); return r; }
  documentOverview(documentKey: string, sequenceId?: number): DocumentOverview {
    const record = this.requireRecord(documentKey);
    const view = this.documents.find(tab => tab.sessionKey === documentKey
      && (tab.kind === 'project-node' ? tab.sequenceId === sequenceId : sequenceId === undefined));
    reject(view, 422, 'DOCUMENT_VIEW_MISMATCH', { documentKey, sequenceId });
    const { project, baseState, history } = record.c.getState();
    const position = { contentRevision: baseState.revision, historyEntryId: history.entries[history.cursor].id };
    if (view.kind === 'project') {
      const { strategy, target, replayRecipes, keepInputBaselines } = project;
      const visibleSources = this.runtime.visibleProjectSources({ ...strategy, target, replayRecipes, keepInputBaselines });
      const visibleIds = new Set(visibleSources.map(source => source.id));
      return { kind: view.kind, ...position,
        materials: strategy.sequences.filter(sequence => sequence.molecular_content && visibleIds.has(sequence.id)).length,
        steps: visibleSources.filter(this.runtime.isBuildStep).length,
        pendingSteps: this.runtime.pendingIds(project).filter(id => visibleIds.has(id)).length };
    }
    const data = this.runtime.projectBaseSequenceData(project, view.sequenceId);
    const features = Array.from(this.runtime.mapAnnotations(data, { includeHidden: false }), ({ name, type, location }) => ({ name, type, location }));
    return { kind: view.kind, ...position, length: data.sequence.length, circular: !!data.circular, map: { features } };
  }
  async link({ documentKey, sequenceId, view, target, browserOrigin }: {
    documentKey?: string; sequenceId?: number; view?: DeepLink['view']; target: DeepLink['target']; browserOrigin?: string;
  }) {
    const record = this.requireRecord(documentKey);
    const rootLocation = record.binding?.rootLocation;
    reject(rootLocation, 422, 'LINK_FILE_ROOT_REQUIRED');
    this.requireSharedRoot(rootLocation.rootId);
    const { project, draft } = record.c.getState();
    const document = record.c.captureRecovery().document ?? { kind: record.kind };
    reject(record.kind !== 'project' || sequenceId !== undefined, 422, 'LINK_SEQUENCE_REQUIRED');
    const material = this.runtime.deepLinkMaterial(project, document, sequenceId);
    reject(material, 422, 'SEQUENCE_NOT_FOUND', { sequenceId: document.kind === 'molecule' && 'rootMoleculeId' in document ? document.rootMoleculeId ?? null : sequenceId ?? null });
    const resolved = this.runtime.deepLinkTargetWithFallback(project, material, target, draft);
    reject(resolved, 422, 'LINK_TARGET_NOT_FOUND');
    const metadata = this.metadata();
    const digest = await this.runtime.deepLinkDigest(project, material, draft);
    const link = encodeDeepLink({ rootId: rootLocation.rootId, path: rootLocation.relPath,
      material: record.kind === 'project' ? sequenceId : undefined, view, target: resolved, digest }, browserOrigin);
    return { ok: true, ...metadata, result: { link, relative: browserOrigin === undefined } };
  }
  assertDescription(record: SessionRecord) { record.c.assertDescriptionCommitted(); }
  renewEditing(key: unknown, roundTripMs: unknown) {
    this.requireRecord(key);
    const duration = editLeaseMs(roundTripMs);
    clearTimeout(this.editing.get(key)?.timer);
    const timer = setTimeout(() => this.clearEditing(key), duration); timer.unref();
    this.editing.set(key, { until: Date.now() + duration, timer });
  }
  editingRemaining(key: unknown) {
    const remaining = Math.max(0, (this.editing.get(key)?.until ?? 0) - Date.now());
    if (!remaining) this.clearEditing(key);
    return remaining;
  }
  clearEditing(key: unknown) { clearTimeout(this.editing.get(key)?.timer); this.editing.delete(key); for (const done of this.editWaiters.get(key) || []) done(); this.editWaiters.delete(key); }
  rememberAgentContentVersions(versions: Iterable<readonly [unknown, number]>) {
    const changed = [...versions].map(([key, contentVersion]) => ({ record: this.records.get(key), contentVersion }))
      .filter((item): item is { record: SessionRecord; contentVersion: number } => !!item.record && item.record.agentSeenContentVersion !== item.contentVersion);
    if (!changed.length) return;
    const before = changed.map(({ record }) => record.agentSeenContentVersion);
    for (const { record, contentVersion } of changed) record.agentSeenContentVersion = contentVersion;
    try { this.persist(); }
    catch (error) { changed.forEach(({ record }, index) => { record.agentSeenContentVersion = before[index]; }); throw error; }
  }
  async waitForEdits(key: unknown, { flush = false, timeoutMs = EDIT_FLUSH_WAIT_MS } = {}) {
    const retryAfterMs = this.editingRemaining(key);
    if (!retryAfterMs) return;
    reject(flush, 409, 'HUMAN_EDIT_PENDING', { documentKey: String(key), retryAfterMs });
    this.requestFlush?.({ reason: 'command', documentKey: key });
    await new Promise<void>(resolve => {
      const timer = setTimeout(done, timeoutMs); const list = this.editWaiters.get(key) || new Set(); const self = this;
      function done() { clearTimeout(timer); list.delete(done); if (!list.size) self.editWaiters.delete(key); resolve(); }
      list.add(done); this.editWaiters.set(key, list);
    });
    reject(!this.editingRemaining(key), 409, 'HUMAN_EDIT_PENDING', { documentKey: String(key), retryAfterMs: this.editingRemaining(key) });
  }
  edits(key: unknown, input: unknown) {
    const original = this.requireRecord(key);
    try {
      const body = validateEditBatch(input);
      this.renewEditing(key, body.roundTripMs);
      const accepted = original.editReceipts?.get(body.browserId);
      if (accepted?.batchId === body.batchId) {
        // Recovery retains the business result, never an old process's stateSeq.
        accepted.receipt ||= this.reply(accepted.result);
        return accepted.receipt;
      }
      this.assertRevision({ operation: 'beginDraft', documentKey: key, baseRevision: body.baseRevision });
      const c = original.c.fork();
      for (const step of body.steps) {
        const state = c.getState();
        if (step.type === 'undo' || step.type === 'redo') c.dispatch({ ...step, type: 'jump', cursor: state.history.cursor + (step.type === 'undo' ? -1 : 1) });
        else c.dispatch(step);
      }
      const result = { status: 'accepted', documentKey: original.key, baseState: c.getState().baseState } satisfies EditAccepted;
      const acceptedBatch: EditReceipt = { batchId: body.batchId, result };
      const editReceipts = new Map(original.editReceipts);
      editReceipts.set(body.browserId, acceptedBatch);
      this.commit(() => { const previous = original.c; original.c = c; original.editReceipts = editReceipts; this.normalizeSelections(original, previous); }, { by: 'browser' });
      acceptedBatch.receipt = this.reply(result);
      return acceptedBatch.receipt;
    } catch (error) {
      if (object(error) && typeof error.status === 'number' && error.status < 500) this.clearEditing(original.key);
      throw error;
    }
  }
  selection(input: unknown) {
    const body = validateSelection(input); const r = this.requireRecord(body.documentKey), viewport = body.viewport || 'agent';
    const selectionVersion = r.selections[viewport].selectionVersion + 1;
    const selection = normalizeViewportSelection(body.selection, this.selectionGeometry(r.c, body.selection?.sequenceId));
    const event = { documentKey: r.key, viewport, selection, selectionVersion };
    r.selections = { ...r.selections, [viewport]: { selection, selectionVersion } };
    this.onSelection(event); return event;
  }
  async decode(command: Command) {
    const file = command.file;
    const readEnvelope = () => this.runtime.validateNativeEnvelope(command.envelope);
    if (command.envelope && file === undefined) return { envelope: readEnvelope(), fileName: undefined };
    reject(object(file) && typeof file.name === 'string', 400, 'INVALID_FILE');
    if (command.envelope) return { envelope: readEnvelope(), fileName: file.name };
    reject(typeof file.contentBase64 === 'string', 400, 'INVALID_FILE');
    reject(/\.(mbproj|mbmol)$/i.test(file.name), 422, 'WORKBENCH_FILES_NATIVE_ONLY');
    try { return { envelope: await this.runtime.parseProjectArchive(Buffer.from(file.contentBase64, 'base64'), { kind: /\.mbmol$/i.test(file.name) ? 'molecule' : 'project', lazy: true }), fileName: file.name }; }
    catch (cause) { if (object(cause) && decodeBusinessError(cause) && 'params' in cause) cause.params = { ...Object(cause.params), nativeFileName: file.name }; throw cause; }
  }
  binding(command: Command) {
    const file: Record<string, unknown> = Object(command.file || {});
    reject(!Object.hasOwn(file, 'bindingId'), 400, 'INVALID_FILE_BINDING');
    if (command.binding) {
      const binding = validateBinding(command.binding);
      reject(binding.owner === 'browser' && !Object.hasOwn(file, 'path') && !Object.hasOwn(file, 'diskState'), 400, 'INVALID_FILE_BINDING');
      return binding;
    }
    if (Object.hasOwn(file, 'path')) return validateBinding({ bindingId: randomUUID(), owner: 'cli', displayName: file.name, cliPath: file.path, diskState: file.diskState, cliEnvironment: file.cliEnvironment, rootLocation: file.rootLocation });
    reject(!Object.hasOwn(file, 'diskState'), 400, 'INVALID_FILE_BINDING');
    return null;
  }
  add(envelope: NonNullable<Parameters<SessionRuntime['createCollabController']>[0]>['envelope'], { binding = null, name, unsavedContent = false }: AddOptions = {}) {
    const existing = binding && [...this.records.values()].find(r => r.binding?.bindingId === binding.bindingId || binding.owner === 'cli' && r.binding?.owner === 'cli' && binding.cliEnvironment.id !== null && r.binding.cliEnvironment.id === binding.cliEnvironment.id && r.binding.cliPath === binding.cliPath);
    if (existing) { this.activeDocument = existing.key; return { documentKey: existing.key, reused: true }; }
    const c = this.runtime.createCollabController(envelope ? { envelope } : {}), document = c.captureRecovery().document;
    const kind = document?.kind || 'project', key = kind + ':' + randomUUID();
    const record = {
      key, kind, c, name: name || c.getState().project.name || null,
      binding, selections: createViewportSelections(), unsavedContent
    };
    this.records.set(key, record); this.documents = [...this.documents, {
      key, sessionKey: key, kind: kind === 'molecule' ? 'molecule' : 'project', name: record.name,
      ...(document?.kind === 'molecule' ? { sequenceId: document.rootMoleculeId } : {})
    }];
    this.activeDocument = key; return { documentKey: key, reused: false };
  }
  activate(command: Command) {
    const record = this.requireRecord(command.documentKey), project = record.c.getState().project;
    const hasSequence = command.sequenceId !== undefined;
    const params = { documentKey: record.key, viewKey: command.viewKey ?? null, sequenceId: command.sequenceId ?? null };
    reject(command.viewKey === undefined || typeof command.viewKey === 'string' && command.viewKey.length > 0, 422, 'DOCUMENT_VIEW_MISMATCH', params);
    if (hasSequence) reject(project.strategy.sequences.some((sequence: MoleculeRecord) => sequence.id === command.sequenceId), 422, 'SEQUENCE_NOT_FOUND', { ...params, sequenceId: command.sequenceId });
    const material = hasSequence && record.kind === 'project'
      ? this.runtime.currentMaterialDocument({ kind: 'project-node', sequenceId: command.sequenceId }, project) : null;
    const sequenceId = material?.sequenceId ?? command.sequenceId;
    const existing = hasSequence ? this.documents.find(document => document.sessionKey === record.key && document.sequenceId === sequenceId) : null;
    const viewKey = command.viewKey ?? (hasSequence ? existing?.key || record.key + ':sequence:' + sequenceId : record.key);
    let tab = this.documents.find(document => document.key === viewKey);
    if (tab) {
      reject(tab.sessionKey === record.key && (!hasSequence || tab.sequenceId === sequenceId), 422, 'DOCUMENT_VIEW_MISMATCH', params);
    } else {
      reject(hasSequence, 422, 'ANALYSIS_SEQUENCE_REQUIRED', params);
      reject(record.kind === 'project', 422, 'DOCUMENT_VIEW_MISMATCH', params);
      const created: DocumentView = { ...material, key: viewKey, sessionKey: record.key, kind: 'project-node', sequenceId };
      tab = created;
      this.documents = [...this.documents, created];
    }
    this.activeDocument = tab.key;
    return { status: 'activated', documentKey: record.key, viewKey: tab.key };
  }
  async command<Operation extends Command['operation']>(command: Command<Operation>): Promise<CommandReply<Operation>> {
    if (command.viewport === 'browser') return this.executeCommand(command);
    if (command.operation === 'inspectWorkspace') return this.executeCommand(command);
    const request = { operation: command.operation, documentKey: commandDocumentKey(this.snapshot(), command), startedAt: Date.now() };
    this.agentRequests.add(request); this.onAgentRequests({ requests: [...this.agentRequests] });
    try { return await this.executeCommand(command); }
    finally { this.agentRequests.delete(request); this.onAgentRequests({ requests: [...this.agentRequests] }); }
  }
  async waitForCommand(command: Command) {
    const by: By = command.viewport === 'browser' ? 'browser' : 'agent';
    const operation = command.operation, definition = OPERATIONS[operation]; reject(definition, 400, 'UNKNOWN_OPERATION');
    const initial = this.snapshot(), key = commandDocumentKey(initial, command), scope = commandScope(initial, command);
    const flushPolicy = 'flushHumanEdits' in definition ? definition.flushHumanEdits : undefined;
    const flush = flushPolicy === 'always' || flushPolicy === 'save' && command.save === true;
    if (by === 'agent' && key && definition.waitsForHumanEdits) await this.waitForEdits(key, { flush });
    return { by, operation, definition, scope, flush, key };
  }
  prepareCommand(command: Command, { by, operation, definition, scope, flush, key }: Awaited<ReturnType<DocumentSession['waitForCommand']>>) {
    this.assertRevision(command);
    if (by === 'agent' && key && definition.waitsForHumanEdits && scope === 'document' && !flush && operation !== 'commitCandidate') {
      const record = this.requireRecord(key), currentContentVersion = record.c.getContentVersion(), seenContentVersion = record.agentSeenContentVersion ?? null;
      reject(seenContentVersion === currentContentVersion, 409, 'AGENT_VIEW_STALE', { currentContentVersion, seenContentVersion });
    }
    const basisWorkspace = this.workspaceRevision;
    return { by, operation, definition, scope, flush, basisWorkspace };
  }
  async documentTransaction<Input extends Command<DocumentOperation>, Result extends DocumentBusinessResult>(command: Input, { by, operation, definition, scope, flush, basisWorkspace }: Awaited<ReturnType<DocumentSession['prepareCommand']>>, execute: (input: DocumentExecutionInput<Input>) => Promise<Result>) {
    const original = this.requireRecord(command.documentKey);
    const basis = original.c.getState().baseState;
    if (command.referenceReadPackage) reject(command.baseState && isDeepStrictEqual(command.baseState, basis), 409, 'STALE_REVISION');
    const readsReferences = definition.readsProjectReferences;
    const reference = readsReferences ? referenceCapability(this.runtime, original.binding, command, this.roots) : undefined;
    const referenceBlocks = command.operation === 'previewRecompute' ? this.referenceObservations.blocks(original, this.runtime) : undefined;
    const bindingId = original.binding?.bindingId;
    // A new calculation supersedes the previous candidates before asynchronous work.
    // Reuse the preview identity field as the request token, including on failure.
    const sourcePreview = command.operation === 'previewTaskDraft' || command.operation === 'previewOperation' || command.operation === 'previewPrimerDesign' || command.operation === 'previewMaterial' && !command.candidateId;
    if (sourcePreview) this.runtime.createDocumentCommandExecutors({ record: original, command, workspace: this, apiBaseUrl: this.apiBaseUrl }).validateSourcePreview();
    const previewId = sourcePreview ? randomUUID() : null;
    if (previewId) this.commit(() => {
      original.c.beginPreview({ previewId, baseState: basis, method: command.operation });
      original.replayResult = null; original.replayBaseState = null;
    }, { by });
    const agentRead = by === 'agent' && definition.readOnly && !definition.waitsForHumanEdits;
    const readBasis = agentRead && operation !== 'inspectProjectReferences' ? new Map([...this.records].map(([key, record]) => [key, record.c.getContentVersion()])) : null;
    const activePreview = operation === 'inspectProjectReferences' || operation === 'previewRecompute' ? original.c.getState().preview?.previewId : undefined;
    const record = { ...original, c: original.c.fork(), referenceCapability: reference, referenceBlocks };
    const documentCommand = { ...command, actor: command.viewport === 'browser' ? 'human' : 'agent',
      ...(command.operation === 'inspectProjectReferences' && this.editingRemaining(original.key) ? { followMoves: false } : {}) };
    const context = { record, command: documentCommand, workspace: this, apiBaseUrl: this.apiBaseUrl };
    let result: Result;
    try { result = await execute(context); }
    catch (error) {
      const current = this.records.get(original.key);
      // A failed calculation must not leave its computing frame behind.
      // A newer preview or a content change owns its own state and must survive.
      if (previewId && current?.c.getState().preview?.previewId === previewId) {
        this.commit(() => current.c.dispatch({ type: 'discardPreview' }), { by });
      }
      if (readsReferences && current && current.binding?.bindingId === bindingId && isDeepStrictEqual(current.c.getState().baseState, basis)
        && this.referenceObservations.rememberStructure(current, error, this.runtime)) this.publishState();
      throw error;
    }
    const current = this.records.get(original.key);
    if (previewId) reject(current?.c.getState().preview?.previewId === previewId, 409, 'STALE_PREVIEW');
    reject(current && isDeepStrictEqual(current.c.getState().baseState, basis), 409, 'STALE_REVISION');
    if (scope === 'workspace') reject(this.workspaceRevision === basisWorkspace, 409, 'STALE_REVISION');
    if (readBasis) {
      const sources = result && typeof result === 'object' ? [('left' in result ? result.left : undefined), ('right' in result ? result.right : undefined)] : [];
      const targets: unknown[] = sources.flatMap(source => source && typeof source === 'object' && 'documentKey' in source && source.documentKey ? [source.documentKey] : []);
      this.rememberAgentContentVersions([...readBasis].filter(([key]) => (targets.length ? targets : [original.key]).includes(key)));
    }
    if (result && typeof result === 'object' && 'newDocumentEnvelope' in result && result.newDocumentEnvelope) {
      const { newDocumentEnvelope, ...receipt } = result;
      return this.reply(this.commit(() => {
        current.c = record.c;
        const opened = this.add(newDocumentEnvelope, { unsavedContent: true });
        return { ...receipt, ...opened, baseState: this.requireRecord(opened.documentKey).c.getState().baseState };
      }, { by }));
    }
    const outcome = commandOutcome<DocumentResultMap, DocumentOperation>(command.operation, result);
    if (readsReferences) reject(current.binding?.bindingId === bindingId, 409, 'STALE_REVISION');
    if (outcome.operation === 'inspectProjectReferences') {
      const publish = () => this.referenceObservations.publish(current, outcome.result, this.runtime);
      if (outcome.result.references.some(reference => reference.locationUpdated)) {
        reject(current.c.getState().preview?.previewId === activePreview && !this.editingRemaining(current.key), 409, 'STALE_REVISION');
        this.commit(() => {
          current.c = record.c;
          if (by === 'agent') current.agentSeenContentVersion = current.c.getContentVersion();
        }, { by, afterPersist: publish });
      } else {
        if (by === 'agent') this.rememberAgentContentVersions([[current.key, record.c.getContentVersion()]]);
        publish();
        this.publishState();
      }
      return this.reply(result);
    }
    if (command.operation === 'previewRecompute') {
      // Recomputing on a fork must not overwrite a newer preview or restore a discarded one.
      reject(current.c.getState().preview?.previewId === activePreview, 409, 'STALE_PREVIEW');
      this.runtime.assertRecomputeReferences(current.c.getState().project, this.referenceObservations.blocks(current, this.runtime));
    }
    if (command.viewport !== 'browser' && isAgentAnalysisOperation(outcome.operation)) {
      switch (outcome.operation) {
        case 'analyzeJunctions': case 'checkDesign':
          this.agentAnalyses.set(original.key, { contentVersion: record.c.getContentVersion(), value: { ...outcome, at: Date.now() } }); this.publishState(); break;
        default: { const unhandled: never = outcome.operation; return unhandled; }
      }
    }
    if (isDeepStrictEqual(record.c.getState().baseState, basis) && isDeepStrictEqual(record.c.getState().preview, original.c.getState().preview)
      && isDeepStrictEqual(record.replayResult, original.replayResult)) return this.reply(result);
    // Viewport selections remain independent; all document input belongs to the controller.
    this.commit(() => {
      const previous = current.c; current.c = record.c; this.reconcileMaterialViews(current, previous); current.replayResult = record.replayResult; current.replayBaseState = record.replayBaseState;
      if (by === 'agent' && definition.waitsForHumanEdits && scope === 'document' && !flush) current.agentSeenContentVersion = current.c.getContentVersion();
    }, { by }); return this.reply(result);
  }
  openPreview(pending: PendingOpen) {
    return { previewId: pending.previewId, baseState: null, status: 'ready' as const, workspacePreview: true as const,
      candidates: [{ candidateId: pending.candidateId, kind: pending.kind === 'new' ? 'new-project' as const : 'open-project' as const, label: pending.name, warnings: [], envelope: pending.envelope }] };
  }
  createCommandExecutors() {
    const prepareOpen = async (command: CommandFor<'open' | 'previewOpenFile' | 'previewOpenProject' | 'previewNewProject'>) => {
      const { envelope, fileName } = command.operation === 'previewNewProject' ? { envelope: this.runtime.createCollabController({}).exportProject(), fileName: undefined } : await this.decode(command);
      const binding = this.binding(command);
      return { envelope, fileName, binding };
    };
    const previewOpen = async (command: CommandFor<'previewOpenFile' | 'previewOpenProject' | 'previewNewProject'>) => {
      const { by } = this.prepareCommand(command, await this.waitForCommand(command));
      const { envelope, fileName, binding } = await prepareOpen(command);
      this.assertRevision(command);
      const result = this.commit(() => {
        const candidateId = 'workspace-' + randomUUID();
        this.pendingOpen = { previewId: randomUUID(), candidateId, kind: command.operation === 'previewNewProject' ? 'new' : 'open', envelope, binding, name: command.name || fileName || envelope.project.name || null, unsavedContent: command.operation === 'previewNewProject' };
        return this.openPreview(this.pendingOpen);
      }, { by });
      return this.reply(result);
    };
    const exportFile = async (command: CommandFor<'export' | 'exportNativeFile'>) => {
      const { by } = this.prepareCommand(command, await this.waitForCommand(command)), original = this.requireRecord(command.documentKey);
      const revision = original.c.getContentVersion(), result = await this.export(original, command);
      if (by === 'agent') this.rememberAgentContentVersions([[original.key, revision]]);
      return this.reply(result);
    };
    return {
      searchLibrary: async (command: CommandFor<'searchLibrary'>) => {
        this.prepareCommand(command, await this.waitForCommand(command));
        reject(this.library, 503, 'LIBRARY_UNAVAILABLE');
        const roots = command.roots ? [...new Set(command.roots)].map(rootId => this.requireRoot(rootId)) : this.roots;
        const rootIds = roots.filter(root => !root.ephemeral).map(root => root.rootId);
        const result = await this.library.search(rootIds, command as LibrarySearchParams, roots.length);
        return this.reply({ ...result, coverage: this.rootCoverage(roots, result.coverage) });
      },
      setAnnotationViewSettings: async (command: CommandFor<'setAnnotationViewSettings'>) => {
        this.prepareCommand(command, await this.waitForCommand(command));
        reject(this.requestBrowser, 503, 'BROWSER_REQUIRED');
        return this.reply(await this.requestBrowser(command));
      },
      inspectPreview: async (command: CommandFor<'inspectPreview'>) => {
        const { by } = this.prepareCommand(command, await this.waitForCommand(command));
        const pending = this.pendingOpen;
        const record = command.documentKey ? this.requireRecord(command.documentKey) : this.documentSession();
        const preview = pending?.previewId === command.previewId ? this.openPreview(pending) : record?.c.getState().preview;
        reject(preview && preview.status === 'ready' && preview.previewId === command.previewId, 422, 'PREVIEW_NOT_FOUND', { previewId: command.previewId });
        const selected = selectPreviewCandidate(preview, command.candidateId);
        const retained = 'method' in preview && preview.method === 'replay_project' && record?.replayResult ? { ...record.replayResult, preview: selected } : selected;
        const owner = 'workspacePreview' in preview ? undefined : record;
        const content = previewContent(retained, command.content, owner?.key);
        if (by === 'agent' && owner) this.rememberAgentContentVersions([[owner.key, owner.c.getContentVersion()]]);
        return this.reply(content);
      },
      inspectWorkspace: async (command: CommandFor<'inspectWorkspace'>) => {
        const { by } = this.prepareCommand(command, await this.waitForCommand(command));
        const snapshot = workspaceContent(this.summary(), key => this.requireRecord(key).c.getState(), this.runtime.describeScheme, command.content);
        if (by === 'agent') this.rememberAgentContentVersions([...this.records.values()].map(record => [record.key, record.c.getContentVersion()]));
        return this.reply(snapshot);
      },
      open: async (command: CommandFor<'open'>) => {
        const { by } = this.prepareCommand(command, await this.waitForCommand(command)), { envelope, fileName, binding } = await prepareOpen(command);
        this.assertRevision(command);
        return this.reply(this.commit(() => this.add(envelope, { binding, name: command.name || fileName, unsavedContent: !command.file && command.unsavedContent === true }), { by }));
      },
      previewOpenFile: previewOpen,
      previewOpenProject: previewOpen,
      previewNewProject: previewOpen,
      commitCandidate: async (command: CommandFor<'commitCandidate'>) => {
        const prepared = this.prepareCommand(command, await this.waitForCommand(command)), pending = this.pendingOpen;
        if (pending && pending.candidateId === command.candidateId && !command.documentKey) {
          const result = this.commit(() => { const result = this.add(pending.envelope, pending); this.pendingOpen = null; return { ...result, baseState: this.requireRecord(result.documentKey).c.getState().baseState, outputIds: [], candidateId: pending.candidateId, kind: pending.kind === 'new' ? 'new-project' : 'open-project', label: pending.name, warnings: [], historyImpact: null }; }, { by: prepared.by });
          return this.reply(result);
        }
        const record = this.requireRecord(command.documentKey);
        this.referenceObservations.checkCandidate(record);
        if (record.c.getState().preview?.method === 'recompute') {
          this.runtime.assertRecomputeReferences(record.c.getState().project, this.referenceObservations.blocks(record, this.runtime));
        }
        return this.documentTransaction(command, prepared, input => this.runtime.createDocumentCommandExecutors(input).commitDocumentCandidate(input.command));
      },
      discardPreview: async (command: CommandFor<'discardPreview'>) => {
        const prepared = this.prepareCommand(command, await this.waitForCommand(command));
        if (this.pendingOpen && !command.documentKey) { this.commit(() => { this.pendingOpen = null; }, { by: prepared.by }); return this.reply({ status: 'discarded' as const }); }
        return this.documentTransaction(command, prepared, input => this.runtime.createDocumentCommandExecutors(input).discardDocumentPreview(input.command));
      },
      activateDocument: async (command: CommandFor<'activateDocument'>) => {
        const { by } = this.prepareCommand(command, await this.waitForCommand(command));
        return this.reply(this.commit(() => this.activate(command), { by }));
      },
      save: async (command: CommandFor<'save'>) => {
        this.prepareCommand(command, await this.waitForCommand(command));
        return this.save(this.requireRecord(command.documentKey), command);
      },
      convert: async (command: CommandFor<'convert'>) => {
        this.prepareCommand(command, await this.waitForCommand(command));
        const { kind, file, record } = command;
        reject(kind === 'molecule' || kind === 'project', 422, 'WORKBENCH_FILES_NATIVE_ONLY');
        const parsed = await this.runtime.readMaterialFile(file, { request: this.algorithmRequest });
        reject(parsed.sequences.length, 422, 'SEQUENCE_PARSE_FAILED', { name: String(file.name) });
        const envelope = this.runtime.materialFileEnvelope(parsed, kind, record);
        const bytes = await this.runtime.serializeProjectArchive(envelope);
        return this.reply({ kind, record, recordCount: parsed.sequences.length, contentBase64: Buffer.from(bytes).toString('base64'),
          warning: parsed.warning, warnings: this.runtime.metadataLossNotices(parsed.metadataLosses) });
      },
      export: exportFile,
      exportNativeFile: exportFile,
      closeDocument: async (command: CommandFor<'closeDocument'>) => {
        reject(command.documentKey || command.viewKey, 422, 'DOCUMENT_CLOSE_TARGET_REQUIRED');
        const viewKey = command.viewKey ?? null;
        const closing = this.documents.find(view => command.viewKey !== undefined ? view.key === viewKey : view.sessionKey === command.documentKey && (view.kind === 'project' || view.kind === 'molecule'));
        reject(closing && (!command.documentKey || closing.sessionKey === command.documentKey), 422, command.viewKey === undefined ? 'DOCUMENT_SESSIONS_NO_DOCUMENT' : 'DOCUMENT_VIEW_MISMATCH', { documentKey: command.documentKey ?? null, viewKey });
        const { by, basisWorkspace } = this.prepareCommand(command, await this.waitForCommand(command)), original = this.requireRecord(closing.sessionKey);
        const owner = closing.kind === 'project' || closing.kind === 'molecule';
        if (command.dryRun) return this.reply({
          status: 'dry-run', dryRun: true, documentKey: original.key, dirty: dirty(original), hasDraft: !!original.c.getState().draft, taskDraft: owner ? original.c.getState().taskDraft : null,
          deletionImpact: owner && dirty(original) ? deletionImpact([{ what: 'historyEntry', ids: original.c.getState().history.entries.map((e: Entry) => e.id), names: original.c.getState().history.entries.map((e: Entry) => this.runtime.displayLabel(e, original.c.getState().project) ?? null), where: { documentKey: original.key }, count: original.c.getState().history.entries.length }], { documentKey: original.key }) : null
        });
        reject(!owner || command.discard || !original.c.getState().taskDraft, 409, 'TASK_DRAFT_ACTIVE', { documentKey: original.key });
        if (owner && !command.discard && dirty(original)) {
          if (command.save) {
            if (original.binding?.owner === 'cli' && command.viewport !== 'browser') throw sessionFailure(409, 'SAVE_REQUIRED', { documentKey: original.key });
            await this.save(original, command);
            reject(!dirty(original), 409, 'DOCUMENT_HAS_UNSAVED_INPUT', { documentKey: original.key });
          } else throw sessionFailure(409, 'DOCUMENT_HAS_UNSAVED_INPUT', { documentKey: original.key });
        }
        reject(command.discard || !owner || !original.c.getState().history.requiresDraftResolution, 422, 'DOCUMENT_SESSIONS_RESOLVE_BEFORE_CLOSE');
        reject(this.workspaceRevision === basisWorkspace, 409, 'STALE_REVISION');
        this.commit(() => {
          const key = closing.key;
          this.documents = this.documents.filter(d => owner ? d.sessionKey !== original.key : d.key !== key);
          if (owner) { this.records.delete(original.key); this.clearEditing(original.key); }
          if (!this.documents.some(d => d.key === this.activeDocument)) this.activeDocument = this.documents[0]?.key || null;
        }, { by }); return this.reply({ status: 'closed', documentKey: original.key, viewKey: closing.key });
      },
      duplicateProject: async (command: CommandFor<'duplicateProject'>) => {
        const { by } = this.prepareCommand(command, await this.waitForCommand(command)), original = this.requireRecord(command.documentKey);
        this.assertDescription(original);
        reject(!original.c.getState().draft, 422, 'DRAFT_ACTIVE');
        const envelope = original.c.exportProject();
        envelope.history = this.runtime.createTimeline(envelope.project, { limit: original.c.getState().history.limit, timestamp: Date.now() });
        return this.reply(this.commit(() => this.add(envelope, { name: command.name || original.name, unsavedContent: true }), { by }));
      },
    };
  }
  async executeCommand<Operation extends Command['operation']>(command: Command<Operation>): Promise<CommandReply<Operation>> {
    reject(OPERATIONS[command.operation], 400, 'UNKNOWN_OPERATION');
    const commands = this.createCommandExecutors();
    // Operation validation and disjoint-table coverage ensure same-key dispatch; TypeScript cannot retain that relation across both tables.
    type Execute = (input: Command<Operation>) => CommandReply<Operation> | Promise<CommandReply<Operation>>;
    const execute: Execute = isSessionCommand(command, commands)
      ? (commands as unknown as Record<string, Execute>)[command.operation]
      : (async (input: CommandFor<CoreOperation>) => {
        const prepared = this.prepareCommand(input, await this.waitForCommand(input));
        return this.documentTransaction(input, prepared, options => this.runtime.executeDocumentCommand(options));
      }) as unknown as Execute;
    if (command.operation.startsWith('preview') || command.operation === 'inspectPreview' || command.operation === 'inspectWorkspace') contentValue(command.content, ['meta', 'full'], 'meta');
    const receipt = await execute(command);
    if (command.operation.startsWith('preview') && object(receipt) && 'result' in receipt) {
      const workspacePreview = object(receipt.result) && receipt.result.workspacePreview;
      return { ...receipt, result: previewContent(receipt.result, command.content, workspacePreview ? undefined : command.documentKey || this.documentSession()?.key) } as CommandReply<Operation>;
    }
    return receipt;
  }
  selectionGeometry(controller: Controller, sequenceId: unknown) {
    if (sequenceId == null) return null;
    const state = controller.getState();
    let cache = selectionGeometries.get(state.project);
    if (!cache || cache.draft !== state.draft) {
      cache = { draft: state.draft, values: new Map() }; selectionGeometries.set(state.project, cache);
    }
    if (!cache.values.has(sequenceId)) {
      let geometry = null;
      if (state.project.strategy.sequences.some((sequence: MoleculeRecord) => sequence.id === sequenceId)) {
        const data = this.runtime.selectedSequenceData(controller, sequenceId);
        geometry = { length: data.sequence.length, circular: !!data.circular, molecule:data };
      }
      cache.values.set(sequenceId, geometry);
    }
    return cache.values.get(sequenceId);
  }
  normalizeSelections(record: SessionRecord, previousController: Controller, previousSelections = record.selections) {
    for (const viewport of ['browser', 'agent'] as const) {
      const previous = record.selections[viewport], old = previousSelections[viewport].selection;
      const geometry=this.selectionGeometry(record.c,previous.selection?.sequenceId),oldGeometry=this.selectionGeometry(previousController,old?.sequenceId);
      const selection = normalizeViewportSelection(selectionAfterMoleculeChange(previous.selection,oldGeometry?.molecule,geometry?.molecule),geometry,oldGeometry);
      if (!isDeepStrictEqual(previous.selection, selection)) record.selections = {
        ...record.selections,
        [viewport]: { selection, selectionVersion: previous.selectionVersion + 1 }
      };
    }
  }
  reconcileMaterialViews(record: SessionRecord, previousController: Controller) {
    const project = record.c.getState().project, previousSelections = record.selections;
    this.documents = this.documents.flatMap(document => {
      if (document.sessionKey !== record.key || document.kind !== 'project-node') return [document];
      const current = this.runtime.currentMaterialDocument(document, project);
      if (current && current.sequenceId !== document.sequenceId) {
        for (const viewport of ['browser', 'agent'] as const) {
          const previous = record.selections[viewport];
          if (previous.selection?.sequenceId === document.sequenceId) record.selections = {
            ...record.selections,
            [viewport]: { selection: { ...previous.selection, sequenceId: current.sequenceId }, selectionVersion: previous.selectionVersion + 1 }
          };
        }
      }
      return current ? [current] : [];
    });
    this.normalizeSelections(record, previousController, previousSelections);
    if (!this.documents.some(d => d.key === this.activeDocument)) this.activeDocument = record.key;
  }
  private algorithmRequest: AlgorithmRequest = (path, options) => fetch(this.apiBaseUrl.replace(/\/$/, '') + path.replace(/^\/api/, ''), options);
  private async exportMap(record: SessionRecord, command: Partial<Command>) {
    const { sequenceId, kind, textMode, width = 1000, language = 'zh' } = command;
    reject(typeof sequenceId === 'number' && Number.isSafeInteger(sequenceId), 422, 'ANALYSIS_SEQUENCE_REQUIRED');
    reject((kind === 'linear' || kind === 'circular') && (textMode === 'text' || textMode === 'paths')
      && Number.isSafeInteger(width) && width >= 160 && (language === 'zh' || language === 'en'), 422, 'SVG_OPTIONS_INVALID');
    reject(!this.runtime.pendingIds(record.c.getState().project).includes(sequenceId), 422, 'SVG_MATERIAL_PENDING', { sequenceId });
    const molecule = this.runtime.selectedSequenceData(record.c, sequenceId);
    const content = createEffectiveContent()(molecule);
    reject(content.length, 422, 'SVG_MATERIAL_EMPTY');
    const render = kind === 'linear' ? renderLinearMapSvg : renderCircularMapSvg;
    const contentVersion = record.c.getContentVersion();
    try {
      // Keep the analysis dependency graph off the startup path of every session worker.
      const { createRowAnalysis } = await import('@molbench/core/editor/analysis');
      const svg = await render({ sequenceId, contentVersion, analysis: createRowAnalysis()(content),
        display: defaultRowDisplay, width, language, textMode });
      return { name: (molecule.name || 'DNA-' + sequenceId) + '-' + kind + '.svg', type: 'image/svg+xml', text: svg };
    } catch (error) {
      throw sessionFailure(422, 'SVG_RENDER_FAILED', { reason: error instanceof Error ? error.message : String(error) });
    }
  }
  async export(record: SessionRecord, command: Partial<Command> = {}) {
    this.assertDescription(record);
    if (command.format !== 'svg') {
      reject(command.width === undefined && command.textMode === undefined && command.language === undefined
        && command.kind !== 'linear' && command.kind !== 'circular', 422, 'SVG_OPTIONS_INVALID');
    }
    if (command.candidateId) {
      const file = await this.runtime.replayNativeFile(record.c, { ...command, candidateId: command.candidateId, baseState: command.baseState, sequenceId: command.sequenceId, name: command.name });
      return { name: file.name, type: file.type, contentBase64: Buffer.from(file.bytes).toString('base64') };
    }
    if (command.format && command.format !== 'native') {
      reject(!record.c.getState().draft, 422, 'DRAFT_ACTIVE');
      let text, name, omissions: ExportOmission[] = [], type = 'text/plain';
      if (command.format === 'svg') ({ text, name, type } = await this.exportMap(record, command));
      else if (command.format === 'primers') { text = this.runtime.exportPrimerTsv(record.c.exportProject().project); name = 'primers.tsv'; type = 'text/tab-separated-values'; }
      else {
        reject(command.format === 'fasta' || command.format === 'genbank', 422, 'EXPORT_FORMAT_REQUIRED');
        reject(Number.isSafeInteger(command.sequenceId), 422, 'ANALYSIS_SEQUENCE_REQUIRED');
        const data = this.runtime.projectSequenceExport(record.c.exportProject().project.strategy, Number(command.sequenceId), this.runtime.selectedSequenceData(record.c, command.sequenceId));
        ({ text, omissions } = await this.runtime.exportSequence(data, command.format, { request: this.algorithmRequest }));
        name = (data.name || 'DNA-' + command.sequenceId) + (command.format === 'fasta' ? '.fasta' : '.gb');
      }
      return { name, type, contentBase64: Buffer.from(text).toString('base64'), ...(omissions.length ? { omissions } : {}) };
    }
    const kind = command.kind || record.kind;
    reject(kind === 'project' || kind === 'molecule', 422, 'WORKBENCH_FILES_NATIVE_ONLY');
    if (kind === 'molecule' && command.viewport !== 'browser') reject(Number.isSafeInteger(command.sequenceId) || record.kind === 'molecule', 422, 'WORKBENCH_FILES_MOLECULE_REQUIRED');
    return this.nativeSaveFile(record, record.c.exportProject(), kind, command);
  }
  private async nativeSaveFile(record: SessionRecord, envelope: ReturnType<SessionRecord['c']['exportProject']>, kind: 'project' | 'molecule', command: Partial<Command> = {}) {
    const bytes = await this.runtime.serializeProjectArchive(envelope, { kind, ...(command.sequenceId != null ? { rootMoleculeId: command.sequenceId } : {}) });
    const name = (command.name || displayName(record) || (kind === 'molecule' ? 'molecule' : 'molbench-project')).replace(/\.(mbproj|mbmol)$/i, '') + (kind === 'molecule' ? '.mbmol' : '.mbproj');
    return { name, type: this.runtime.PROJECT_ARCHIVE_MIME, contentBase64: Buffer.from(bytes).toString('base64') };
  }
  async save(record: SessionRecord, command: Command) {
    const descriptionHistoryCandidateId = command.operation === 'save' ? command.descriptionHistoryCandidateId : undefined;
    if (descriptionHistoryCandidateId !== undefined) {
      reject(command.viewport === 'browser' && command.actor === 'human' && record.kind === 'project', 422, 'INVALID_REQUEST');
    } else this.assertDescription(record);
    reject(!record.c.getState().history.requiresDraftResolution, 422, 'WORKBENCH_FILES_RESOLVE_DRAFT_SHORT');
    const pathSave = command.operation === 'save' && command.viewport === 'agent' && command.cliPathSave;
    const baseState = record.c.getState().baseState, state = record.c.getState(), historyEntryId = state.history.entries[state.history.cursor].id;
    // A retained draft baseline can be cancelled without changing the navigable history entry.
    const materialState = { project: state.project, draft: state.draft };
    const file = descriptionHistoryCandidateId === undefined ? await this.export(record)
      : await this.nativeSaveFile(record, record.c.exportProject(descriptionHistoryCandidateId), 'project');
    const saveId = randomUUID();
    reject(this.records.get(record.key) === record, 409, 'STALE_REVISION');
    if (pathSave) reject(record.binding?.owner !== 'browser', 422, 'CLI_SAVE_BROWSER_BOUND');
    const owner = pathSave || record.binding?.owner === 'cli' && command.viewport !== 'browser' && !command.saveAs ? 'cli' : 'browser';
    const request: SaveRequest = { operation: 'save', saveId, documentKey: record.key, binding: record.binding, ...file, descriptionHistoryCandidateId, saveAs: !!command.saveAs || !record.binding || owner === 'browser' && record.binding.owner === 'cli' && !record.binding.rootLocation };
    const pending: PendingSave = { saveId, documentKey: record.key, owner, baseState, historyEntryId, materialState, binding: record.binding, request };
    this.saves.set(saveId, pending);
    if (owner === 'cli') return this.reply({ status: 'write-required', ...request });
    reject(this.requestBrowser, 503, 'BROWSER_REQUIRED');
    try { return await this.requestBrowser(request, pending); }
    finally { this.saves.delete(saveId); }
  }
  acknowledgeSave(saveId: string, body: unknown) {
    const save = this.saves.get(saveId); reject(save, 409, 'UNKNOWN_SAVE');
    const ack = validateAcknowledgement(body);
    const fail = (error: Error): never => { this.saves.delete(saveId); save.reject?.(error); throw error; };
    if (!ack.ok) return fail(Object.assign(errorFromData(ack), { status: 422 }));
    const record = this.requireRecord(save.documentKey);
    if (record.binding?.bindingId !== save.binding?.bindingId) return fail(sessionFailure(409, 'DOCUMENT_SAVE_BINDING_CHANGED'));
    let binding = validateBinding(ack.binding);
    if (save.owner === 'browser' && binding.owner === 'cli' && !save.request.saveAs && save.binding?.owner === 'cli' && save.binding.rootLocation) {
      reject(binding.bindingId === save.binding.bindingId, 400, 'INVALID_FILE_BINDING');
      // The browser can update the disk receipt, not the CLI path or its identity.
      binding = { ...save.binding, diskState: binding.diskState };
    } else reject(binding.owner === save.owner, 400, 'INVALID_FILE_BINDING');
    reject(![...this.records.values()].some(r => r.key !== record.key && r.binding?.bindingId === binding.bindingId), 409, 'FILE_ALREADY_OPEN');
    this.commit(() => {
      record.c.acknowledgeSaved({ baseState: save.baseState, historyEntryId: save.historyEntryId, materialState: save.materialState });
      record.binding = binding; record.name = binding.displayName; record.unsavedContent = false;
    });
    const state = record.c.getState(), result = { status: 'saved', documentKey: record.key, fileName: binding.displayName, dirty: dirty(record), savedBaseState: state.savedBaseState, savedHistoryEntryId: state.savedHistoryEntryId };
    this.saves.delete(saveId); save.resolve?.(this.reply(result)); return result;
  }
}

export type SessionCommandExecutors = ReturnType<DocumentSession['createCommandExecutors']>;
export type SessionOperation = keyof SessionCommandExecutors;
function isSessionCommand(command: Command, table: SessionCommandExecutors): command is CommandFor<SessionOperation> {
  return Object.hasOwn(table, command.operation);
}

type CoreCommandExecutors = DocumentCapabilities['commands'];
type CoreOperation = keyof CoreCommandExecutors;
type ReplyResult<Value> = unknown extends Value ? unknown : Value extends { result: infer Result } ? Result : never;
type CommandResults = { [Operation in CoreOperation]: Awaited<ReturnType<CoreCommandExecutors[Operation]>> }
  & { [Operation in SessionOperation]: ReplyResult<Awaited<ReturnType<SessionCommandExecutors[Operation]>>> };
export type CommandResult<Operation extends Command['operation']> = CommandResults[Operation];
type CommandReplies = { [Operation in CoreOperation]: ReturnType<typeof DocumentSession.prototype.reply<CommandResult<Operation>>> }
  & { [Operation in SessionOperation]: Awaited<ReturnType<SessionCommandExecutors[Operation]>> };
export type CommandReply<Operation extends Command['operation']> = CommandReplies[Operation];
type NoCommandGap<Operation extends never> = Operation;
export type CommandExecutorCoverage = NoCommandGap<Exclude<Command['operation'], CoreOperation | SessionOperation> | Exclude<CoreOperation | SessionOperation, Command['operation']>>;
export type CommandExecutorOwnership = NoCommandGap<Extract<CoreOperation, SessionOperation>>;
