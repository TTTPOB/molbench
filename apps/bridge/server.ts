import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Config } from '@molbench/config';
import type { SessionRuntime } from './load-runtime.ts';
import type { SessionSnapshot } from './snapshot.ts';
import type { Command, SessionDetails, SessionInfo } from '@molbench/protocol';
import { DEEP_LINK_VIEWS, isDeepLinkView, parseDeepLinkTarget } from '@molbench/protocol/deepLinks';
export type BridgeEventData = {
  state: import('@molbench/protocol').SessionStateUpdate<SessionSnapshot>;
  selection: Parameters<DocumentSession['onSelection']>[0];
  'agent-requests': Parameters<DocumentSession['onAgentRequests']>[0];
  'viewport-command': { requestId: string; command: Parameters<NonNullable<DocumentSession['requestBrowser']>>[0] };
  'flush-request': Omit<Parameters<NonNullable<DocumentSession['requestFlush']>>[0], 'documentKey'> & { documentKey?: unknown };
  'taken-over': Record<string, never>;
};
type SessionMeta = SessionInfo & Pick<SessionDetails, 'browserOrigin'>;
type PendingSave = NonNullable<Parameters<NonNullable<DocumentSession['requestBrowser']>>[1]>;
type ViewportRequest = { browserId: string | null; resolve: (value: unknown) => void; reject: (error: unknown) => void; save?: PendingSave };
type BridgeOptions = { config?: Config; stateDir?: string; apiBaseUrl?: string; runtime?: SessionRuntime | Promise<SessionRuntime>; workbenchUrl?: string;
  maxBodyBytes?: number; humanEditWaitMs?: number; browserReconnectWaitMs?: number; takeoverWaitMs?: number; interactionTimeoutMs?: number; commandTimeoutMs?: number; idleTimeoutMs?: number };
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
import { randomUUID } from 'node:crypto';
import { createLibraryService } from './library/index.ts';
import { newRootId, normalizeRelPath, type ManifestRequest, ROOT_ID_PATTERN } from '@molbench/protocol';
import { mkdirSync, readFileSync, writeFileSync, renameSync, openSync, closeSync, fsyncSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { EDIT_FLUSH_WAIT_MS } from '@molbench/protocol/session';
import { PROTOCOL_HEADER, PROTOCOL_FINGERPRINT } from '@molbench/protocol/fingerprint';
import { BRIDGE_HTTP_PATHS, requireSessionId, matchBridgePath, sessionStateDelta, businessErrorData, isOperation, validateCommand, validateAcknowledgement, validateViewport, sessionWireReplacer, parseSessionWire } from '@molbench/protocol';
import { loadRuntime } from './load-runtime.ts';
import { DocumentSession, SessionError } from './session.ts';
import { loadConfig, browserConfig, serviceAddress, workbenchOrigins as originsFor } from '@molbench/config';

async function readBytes(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Uint8Array[] = []; let length = 0;
  for await (const chunk of req) { length += chunk.length; if (length > limit) throw new SessionError(413, 'BODY_TOO_LARGE'); chunks.push(chunk); }
  return Buffer.concat(chunks);
}
async function readJson(req: IncomingMessage, limit: number): Promise<unknown> {
  const bytes = await readBytes(req, limit);
  try { return parseSessionWire(bytes.toString('utf8')); }
  catch { throw new SessionError(400, 'INVALID_JSON'); }
}
function send(res: ServerResponse, status: number, body: unknown) { if (!res.destroyed && !res.writableEnded) { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body, sessionWireReplacer)); } }
function event<Event extends keyof BridgeEventData>(res: ServerResponse | null, name: Event, body: BridgeEventData[Event]) { if (res && !res.destroyed && !res.writableEnded) res.write('event: ' + name + '\ndata: ' + JSON.stringify(body, sessionWireReplacer) + '\n\n'); }

function isBrowserOrigin(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const url = URL.parse(value);
  return !!url && (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value;
}

function optionalSequenceId(params: URLSearchParams) {
  const raw = params.get('sequenceId');
  if (raw === null) return undefined;
  const sequenceId = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(sequenceId)) throw new SessionError(400, 'CLI_INVALID_VALUE', { field: 'sequenceId', expected: 'integer' });
  return sequenceId;
}

/** Importing the service never starts a listener or reads user files. */
export function createBridgeServer({ config = loadConfig().config, stateDir = config.bridge.state_dir, apiBaseUrl = config.algorithm_api.url, runtime, workbenchUrl = config.workbench.url, maxBodyBytes = 256 * 1024 * 1024,
  humanEditWaitMs = EDIT_FLUSH_WAIT_MS, browserReconnectWaitMs = 10000, takeoverWaitMs = 1000, interactionTimeoutMs = 300000, commandTimeoutMs = 15000, idleTimeoutMs = 30 * 60 * 1000 }: BridgeOptions = {}) {
  const workbenchOrigins = originsFor(workbenchUrl);
  const library = createLibraryService({ stateDir });
  const ready = Promise.resolve(runtime || loadRuntime());
  type Entry = ReturnType<typeof createEntry>;
  const entries = new Map<string, Entry>();
  function createEntry(info: SessionMeta, directory: string, sessionRuntime: SessionRuntime) {
    let lastActive = Date.now();
    let browser: ServerResponse | null = null, browserId: string | null = null, connecting = 0, takeoverDone: (() => void) | null = null, browserReconnectTimer: NodeJS.Timeout | null = null, selectionPending = false;
    const agents = new Set<ServerResponse>(), viewportRequests = new Map<string, ViewportRequest>();
    const session = new DocumentSession(sessionRuntime, { stateDir: directory, apiBaseUrl, library });
    let previous = session.snapshot();
    session.onState = snapshot => {
      const update = sessionStateDelta(snapshot, previous);
      previous = snapshot;
      const wire = 'event: state\ndata: ' + JSON.stringify(update, sessionWireReplacer) + '\n\n';
      for (const res of [browser, ...agents]) if (res && !res.destroyed && !res.writableEnded) res.write(wire);
    };
    session.onAgentRequests = value => { event(browser, 'agent-requests', value); for (const res of agents) event(res, 'agent-requests', value); };
    session.onSelection = selection => { event(browser, 'selection', selection); for (const res of agents) event(res, 'selection', selection); };
    session.requestFlush = value => event(browser, 'flush-request', value);
    session.requestBrowser = (command, save) => {
      if (!browser || browser.destroyed) throw new SessionError(503, 'BROWSER_REQUIRED');
      const requestId = save?.saveId || randomUUID();
      return new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => { viewportRequests.delete(requestId); if (save) session.saves.delete(save.saveId); reject(new SessionError(503, 'BROWSER_REQUIRED')); }, save ? interactionTimeoutMs : commandTimeoutMs);
        const finish = (callback: (value: unknown) => void) => (value: unknown) => { clearTimeout(timer); viewportRequests.delete(requestId); callback(value); };
        const pending = { browserId, resolve: finish(resolve), reject: finish(reject), save } satisfies ViewportRequest;
        viewportRequests.set(requestId, pending); if (save) Object.assign(save, { browserId, resolve: pending.resolve, reject: pending.reject });
        event(browser, 'viewport-command', { requestId, command });
      });
    };
    const waitForEdits = session.waitForEdits.bind(session);
    session.waitForEdits = (key, options) => {
      const remaining = session.editingRemaining(key);
      if (!browser && remaining) throw new SessionError(409, 'HUMAN_EDIT_PENDING', {
        documentKey: key, browserDisconnected: true, retryAfterMs: remaining });
      return waitForEdits(key, { ...options, timeoutMs: humanEditWaitMs });
    };

    const metadata = () => session.metadata();
    const details = (): SessionDetails => ({ ...info, browserConnected: !!browser, documentCount: session.records.size });
    function requireBrowser(id: unknown) {
      if (!browser) throw new SessionError(503, 'BROWSER_NOT_CONNECTED');
      if (!id || id !== browserId) throw new SessionError(409, 'VIEWPORT_TAKEN_OVER');
    }
    function disconnectRequests(id: string | null) {
      for (const pending of viewportRequests.values()) if (pending.browserId === id) pending.reject(new SessionError(503, 'BROWSER_REQUIRED'));
    }
    const dispose = () => {
      ++connecting; clearTimeout(browserReconnectTimer ?? undefined); browserReconnectTimer = null; takeoverDone?.(); browser?.end(); browser = null;
      for (const res of agents) res.end(); agents.clear();
      for (const pending of viewportRequests.values()) pending.reject(new SessionError(503, 'SESSION_SHUTTING_DOWN'));
      for (const key of session.editing.keys()) session.clearEditing(key);
    };
    return { session, info, active: new Set<Promise<void>>(), deleting: false, get lastActive() { return lastActive; }, set lastActive(value: number) { lastActive = value; }, dispose,
      details,
      canUnload: () => !browser && !agents.size && !viewportRequests.size && !selectionPending && !session.hasPendingWork(),
      handle: async (req: IncomingMessage, res: ServerResponse, url: URL, route: NonNullable<ReturnType<typeof matchBridgePath>>) => {
        if (req.method === 'GET' && route.name === 'link') {
          const params = url.searchParams;
          const view = params.get('view');
          if (view !== null && !isDeepLinkView(view)) throw new SessionError(400, 'CLI_INVALID_VALUE', { field: 'view', allowed: DEEP_LINK_VIEWS });
          const sequenceId = optionalSequenceId(params);
          const target = parseDeepLinkTarget({ range: params.get('range') ?? undefined, annotation: params.get('annotation') ?? undefined,
            primer: params.get('primer') ?? undefined, step: params.get('step') ?? undefined });
          if (!target) throw new SessionError(400, 'LINK_INVALID_TARGET');
          send(res, 200, await session.link({ documentKey: params.get('documentKey') ?? undefined, sequenceId, view: view ?? undefined, target, browserOrigin: info.browserOrigin }));
          return;
        }
        if (req.method === 'GET' && route.name === 'documentOverview') {
          send(res, 200, session.documentOverview(route.params.documentKey, optionalSequenceId(url.searchParams))); return;
        }
        if (req.method === 'GET' && route.name === 'roots') { send(res, 200, await session.libraryRoots()); return; }
        if (req.method === 'POST' && route.name === 'rootFile') {
          session.requireSharedRoot(route.params.rootId);
          const relPath = normalizeRelPath(url.searchParams.get('path') ?? '');
          const sizeText = url.searchParams.get('size'), mtimeText = url.searchParams.get('mtimeMs');
          const size = Number(sizeText), mtimeMs = Number(mtimeText);
          if (sizeText === null || !Number.isSafeInteger(size) || size < 0 || mtimeText === null || !Number.isFinite(mtimeMs) || mtimeMs < 0) throw new SessionError(400, 'ROOT_FILE_INVALID');
          if (size > 256 * 1024 * 1024) throw new SessionError(413, 'BODY_TOO_LARGE');
          const bytes = await readBytes(req, 256 * 1024 * 1024);
          if (bytes.length !== size) throw new SessionError(400, 'ROOT_FILE_SIZE_MISMATCH');
          send(res, 200, await library.upload(route.params.rootId, relPath, size, mtimeMs, bytes)); return;
        }
        if (req.method === 'GET' && (route.name === 'state' || route.name === 'stateSummary')) {
          send(res, 200, route.name === 'state' ? session.snapshot() : session.summary()); return;
        }
        if (req.method === 'GET' && route.name === 'events') {
          const viewport = validateViewport(url.searchParams.get('viewport') || 'agent');
          const id = url.searchParams.get('browserId');
          if (viewport === 'browser' && !id) throw new SessionError(400, 'INVALID_BROWSER_ID');
          res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' }); res.flushHeaders();
          if (viewport === 'agent') { agents.add(res); req.on('close', () => { agents.delete(res); lastActive = Date.now(); }); }
          else {
            // Native retries carry the SSE id; a recreated EventSource uses the query flag.
            const resume = req.headers['last-event-id'] === 'resume' || url.searchParams.get('resume') === '1';
            if (resume && browserId && browserId !== id) { event(res, 'taken-over', {}); res.end(); return; }
            const generation = ++connecting;
            if (browser && browserId !== id) {
              event(browser, 'flush-request', { reason: 'takeover' });
              await new Promise<void>(resolve => { const timer = setTimeout(done, takeoverWaitMs); function done() { clearTimeout(timer); if (takeoverDone === done) takeoverDone = null; resolve(); } takeoverDone = done; });
              if (generation !== connecting || res.destroyed) { res.end(); return; }
              event(browser, 'taken-over', {}); disconnectRequests(browserId);
            }
            if (browser) browser.end();
            clearTimeout(browserReconnectTimer ?? undefined); browserReconnectTimer = null;
            const changedPage = browserId !== id;
            browserId = id; browser = res; selectionPending = false;
            // Unsubmitted local edits belong to the old page, never to a new viewport.
            if (changedPage) for (const key of session.editing.keys()) session.clearEditing(key);
            req.on('close', () => { if (browser === res) {
              browser = null; selectionPending = false; disconnectRequests(id); lastActive = Date.now();
              browserReconnectTimer = setTimeout(() => {
                browserReconnectTimer = null;
                for (const key of session.editing.keys()) session.clearEditing(key);
              }, browserReconnectWaitMs);
              browserReconnectTimer.unref();
            } });
            res.write('id: resume\n');
          }
          event(res, 'state', session.snapshot()); event(res, 'agent-requests', { requests: [...session.agentRequests] }); return;
        }
        if (req.method !== 'POST') throw new SessionError(404, 'NOT_FOUND');
        const body = await readJson(req, maxBodyBytes);
        if (!object(body)) throw new SessionError(400, 'INVALID_REQUEST');
        let result;
        if (route.name === 'session') {
          const { browserOrigin } = body;
          if (!isBrowserOrigin(browserOrigin)) throw new SessionError(400, 'INVALID_BROWSER_ORIGIN');
          if (info.browserOrigin !== browserOrigin) {
            persistMeta(directory, { ...info, browserOrigin });
            info.browserOrigin = browserOrigin;
          }
          send(res, 200, details()); return;
        } else if (route.name === 'roots') {
          session.attachRoot(body); if (!body.ephemeral) await library.touch([body.rootId as string]);
          send(res, 200, await session.libraryRoots()); return;
        } else if (route.name === 'rootIdentity') {
          const pending = new AbortController();
          res.once('close', () => pending.abort());
          send(res, 200, await library.identity(info.sessionId, route.params.rootId, body, pending.signal)); return;
        } else if (route.name === 'rootRemove') {
          session.removeRoot(route.params.rootId); send(res, 200, await session.libraryRoots()); return;
        } else if (route.name === 'rootManifest') {
          const root = session.requireSharedRoot(route.params.rootId);
          send(res, 200, await library.manifest(root.rootId, root.label, root.ephemeral, body as ManifestRequest)); return;
        } else if (route.name === 'rootMove') {
          const root = session.requireRoot(route.params.rootId);
          if (typeof body.oldPath !== 'string' || typeof body.newPath !== 'string') throw new SessionError(400, 'INVALID_REQUEST');
          const oldPath = normalizeRelPath(body.oldPath), newPath = normalizeRelPath(body.newPath);
          if (!root.ephemeral && oldPath !== newPath) await library.recordMove(root.rootId, root.label, oldPath, newPath);
          send(res, 200, { ok: true }); return;
        } else if (route.name === 'referenceHints') {
          const { rootId, path, kind, digest, digestVersion } = body;
          if (typeof rootId !== 'string' || !ROOT_ID_PATTERN.test(rootId) || typeof path !== 'string'
            || (kind !== undefined && kind !== 'PROJECT_TARGET' && kind !== 'MOLECULE_ROOT') || typeof digest !== 'string' || !/^[0-9a-f]{64}$/.test(digest)
            || typeof digestVersion !== 'number' || !Number.isSafeInteger(digestVersion) || digestVersion <= 0) throw new SessionError(400, 'INVALID_REQUEST');
          const roots = session.roots.filter(root => !root.ephemeral);
          const hints = await library.referenceHints(roots.map(root => root.rootId), { rootId, path: normalizeRelPath(path), kind, digest, digestVersion });
          const labels = new Map(roots.map(root => [root.rootId, root.label]));
          const label = (position: NonNullable<typeof hints.moved>) => ({ ...position, rootLabel: labels.get(position.rootId) });
          send(res, 200, { ...hints, moved: hints.moved && label(hints.moved), matching: hints.matching?.map(label) }); return;
        } else if (route.name === 'commands') {
          if (!isOperation(body.operation)) throw new SessionError(400, 'UNKNOWN_OPERATION', {}, { path: 'operation' });
          const checked = validateCommand(body);
          const viewport = validateViewport(body.viewport); if (viewport === 'browser') requireBrowser(body.browserId);
          const command: Command = { ...checked, baseRevision: checked.baseRevision, viewport };
          delete command.browserId; delete command.roundTripMs;
          if (viewport === 'agent' && selectionPending) {
            // A missing viewport reply must not block authoritative session commands.
            let timer: NodeJS.Timeout | undefined;
            try {
              if (!session.requestBrowser) throw new SessionError(503, 'BROWSER_REQUIRED');
              await Promise.race([session.requestBrowser({ operation: 'flushSelection' }), new Promise(resolve => { timer = setTimeout(resolve, 2000); })]);
            }
            catch (error) { if (!object(error) || error.code !== 'BROWSER_REQUIRED') throw error; }
            finally { clearTimeout(timer); }
          }
          if (viewport === 'browser' && ['setDescriptionDraft', 'cancelDescriptionDraft'].includes(body.operation)) session.renewEditing(body.documentKey, body.roundTripMs);
          const receipt = await session.command(command); send(res, 200, receipt); return;
        } else if (route.name === 'selection') {
          if (validateViewport(body.viewport) === 'browser') requireBrowser(body.browserId);
          result = session.selection(body);
        } else if (route.name === 'selectionPending') {
          requireBrowser(body.browserId);
          if (typeof body.pending !== 'boolean') throw new SessionError(400, 'INVALID_REQUEST');
          selectionPending = body.pending; result = { status: 'accepted' };
        } else if (route.name === 'flushed') {
          requireBrowser(body.browserId); takeoverDone?.(); result = { status: 'flushed' };
        } else if (route?.name === 'documentEdits') {
          requireBrowser(body.browserId);
          send(res, 200, session.edits(route.params.documentKey, body)); return;
        } else if (route?.name === 'saveAck') {
          const saveId = route.params.saveId, pending = session.saves.get(saveId);
          if (pending?.owner === 'browser') { requireBrowser(body.browserId); if (pending.browserId !== browserId) throw new SessionError(409, 'VIEWPORT_TAKEN_OVER'); }
          result = session.acknowledgeSave(saveId, body);
        } else if (route?.name === 'browserCommandAck') {
          requireBrowser(body.browserId); const requestId = route.params.requestId, pending = viewportRequests.get(requestId);
          if (!pending || pending.save || pending.browserId !== browserId) throw new SessionError(409, 'UNKNOWN_VIEWPORT_COMMAND');
          const ack = validateAcknowledgement(body);
          if (ack.ok) pending.resolve(ack.result ?? { status: 'applied' }); else pending.reject(new SessionError(422, ack.code || 'VIEWPORT_COMMAND_FAILED', ack.params, ack.details));
          result = { status: 'accepted' };
        } else throw new SessionError(404, 'NOT_FOUND');
        send(res, 200, { ok: true, ...metadata(), result });
      },
    };
  }
  function directoryFor(sessionId: string) { return join(stateDir, 'sessions', requireSessionId(sessionId)); }
  function persistMeta(directory: string, { sessionId: _sessionId, ...meta }: SessionMeta) {
    try {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const target = join(directory, 'meta.json'), temporary = target + '.tmp';
      writeFileSync(temporary, JSON.stringify(meta), { mode: 0o600 });
      const file = openSync(temporary, 'r'); try { fsyncSync(file); } finally { closeSync(file); }
      renameSync(temporary, target);
      const fd = openSync(directory, 'r'); try { fsyncSync(fd); } finally { closeSync(fd); }
    } catch (cause) { throw new SessionError(500, 'SESSION_PERSIST_FAILED', {}, { diagnostic: String(cause) }); }
  }
  async function load(sessionId: string) {
    requireSessionId(sessionId);
    const sessionRuntime = await ready;
    const cached = entries.get(sessionId);
    if (cached) { if (cached.deleting) throw new SessionError(404, 'SESSION_NOT_FOUND'); return cached; }
    const directory = directoryFor(sessionId);
    let meta: unknown;
    try { meta = JSON.parse(readFileSync(join(directory, 'meta.json'), 'utf8')); }
    catch (error) { if (object(error) && error.code === 'ENOENT') throw new SessionError(404, 'SESSION_NOT_FOUND'); throw error; }
    if (!object(meta) || typeof meta.label !== 'string' || typeof meta.createdAt !== 'string'
      || (meta.browserOrigin !== undefined && !isBrowserOrigin(meta.browserOrigin))) throw new SessionError(500, 'SESSION_PERSIST_FAILED');
    const entry = createEntry({ sessionId, label: meta.label, createdAt: meta.createdAt, browserOrigin: meta.browserOrigin }, directory, sessionRuntime);
    entries.set(sessionId, entry); return entry;
  }
  const idleTimer = setInterval(() => {
    for (const [id, entry] of entries) if (!entry.deleting && !entry.active.size && Date.now() - entry.lastActive >= idleTimeoutMs && entry.canUnload()) {
      entry.dispose(); entries.delete(id);
    }
  }, Math.max(10, Math.min(idleTimeoutMs, 60000)));
  idleTimer.unref();
  const server = Object.assign(http.createServer(async (req, res) => {
    let entry: Entry | undefined;
    try {
      const host = req.headers.host?.toLowerCase();
      const address = server.address();
      if (address === null) throw new SessionError(403, 'UNTRUSTED_HOST');
      const port = typeof address === 'string' ? undefined : address.port;
      const trustedHosts = [...workbenchOrigins.map(origin => new URL(origin).host), '127.0.0.1:' + port, 'localhost:' + port];
      if (!trustedHosts.some(trusted => trusted === host)) throw new SessionError(403, 'UNTRUSTED_HOST');
      if (req.headers.origin !== undefined && !workbenchOrigins.includes(req.headers.origin)) throw new SessionError(403, 'UNTRUSTED_ORIGIN');
      const cliProtocol = req.headers[PROTOCOL_HEADER];
      if (cliProtocol !== undefined && cliProtocol !== PROTOCOL_FINGERPRINT) throw new SessionError(409, 'CLI_PROTOCOL_MISMATCH', { cli: cliProtocol, service: PROTOCOL_FINGERPRINT });
      if (typeof req.url !== 'string') throw new SessionError(400, 'INVALID_REQUEST');
      const url = new URL(req.url, 'http://127.0.0.1'), path = url.pathname, route = matchBridgePath(path);
      if (req.method === 'POST') {
        const raw = route?.name === 'rootFile';
        if (req.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== (raw ? 'application/octet-stream' : 'application/json')) throw new SessionError(415, raw ? 'BINARY_CONTENT_TYPE_REQUIRED' : 'JSON_CONTENT_TYPE_REQUIRED');
      }
      if (req.method === 'GET' && path === BRIDGE_HTTP_PATHS.config) { send(res, 200, browserConfig(config)); return; }
      if (req.method === 'GET' && path === BRIDGE_HTTP_PATHS.health) { send(res, 200, { ok: true }); return; }
      if (req.method === 'POST' && route?.name === 'sessions') {
        const body = await readJson(req, maxBodyBytes);
        if (!object(body) || (body.label !== undefined && typeof body.label !== 'string')) throw new SessionError(400, 'INVALID_SESSION_LABEL');
        const label = typeof body.label === 'string' ? body.label.trim() : '';
        if (label.length > 64) throw new SessionError(400, 'INVALID_SESSION_LABEL');
        const sessionId = newRootId(), info = { sessionId, label: label || sessionId.slice(0, 6), createdAt: new Date().toISOString() };
        const sessionRuntime = await ready, directory = directoryFor(sessionId);
        persistMeta(directory, info);
        const created = createEntry(info, directory, sessionRuntime); entries.set(sessionId, created);
        send(res, 201, info); return;
      }
      if (!route?.params.sessionId) throw new SessionError(404, 'NOT_FOUND');
      entry = await load(route.params.sessionId); entry.lastActive = Date.now();
      if (req.method === 'GET' && route.name === 'session') { send(res, 200, entry.details()); return; }
      if (req.method === 'POST' && route.name === 'sessionDelete') {
        if (entry.details().browserConnected) throw new SessionError(409, 'SESSION_IN_USE');
        entry.deleting = true;
        try {
          await Promise.allSettled(entry.active); entry.dispose();
          rmSync(directoryFor(entry.info.sessionId), { recursive: true }); entries.delete(entry.info.sessionId);
        } catch (error) { entry.deleting = false; throw error; }
        send(res, 200, { ok: true }); return;
      }
      const pending = entry.handle(req, res, url, route); entry.active.add(pending);
      try { await pending; } finally { entry.active.delete(pending); entry.lastActive = Date.now(); }
    } catch (error) {
      const failure = object(error) ? error : {};
      const code = typeof failure.code === 'string' ? failure.code : undefined;
      const status = typeof failure.status === 'number' ? failure.status : (code ? 422 : 500);
      const details = { code, params: failure.params, details: object(failure.details) ? failure.details : undefined, message: typeof failure.message === 'string' ? failure.message : undefined };
      send(res, status, { ok: false, ...(entry && code !== 'BROWSER_NOT_CONNECTED' ? entry.session.metadata() : {}), ...businessErrorData(details, 'SESSION_INTERNAL_ERROR') });
      if (status === 500 && code !== 'SESSION_PERSIST_FAILED') console.error(error);
    }
  }), { ready });
  const close = server.close.bind(server);
  server.close = callback => {
    clearInterval(idleTimer); for (const entry of entries.values()) entry.dispose(); entries.clear();
    close(error => { void library.close().then(() => callback?.(error), cause => callback?.(cause instanceof Error ? cause : new Error(String(cause)))); });
    server.closeIdleConnections(); return server;
  };
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { config } = loadConfig();
  const address = serviceAddress(config.bridge.url);
  const server = createBridgeServer({ config });
  try { await server.ready; server.listen(address.port, address.host, () => console.log(`Session listening at ${address.url} (local only)`)); }
  catch (error) { console.error('Session startup failed:', error); process.exitCode = 1; }
  server.on('error', error => { console.error('Session startup failed:', error); process.exitCode = 1; });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
}
