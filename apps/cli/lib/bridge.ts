import { decodeBusinessError } from '@molbench/protocol/errors';
import type { RevisionSnapshot } from '@molbench/protocol/revisions';
import type { OperationName } from '@molbench/protocol/operations';
import type { ReferenceHintQuery, ReferenceHints } from '@molbench/protocol/schema';
import type { CommandResult } from '../../bridge/session.ts';
import type { SessionReply } from '../../bridge/snapshot.ts';
import { bridgePath, requireSessionId, expectedCommandRevision, sessionWireReplacer, parseSessionWire } from '@molbench/protocol';
import { PROTOCOL_HEADER, PROTOCOL_FINGERPRINT } from '@molbench/protocol/fingerprint';
import { CliError, EXIT } from './errors.ts';
import { timeoutClass } from './registry.ts';

export const DEFAULT_TIMEOUTS = { command: 30_000, calculation: 140_000, interaction: 330_000 };
const ATTEMPTS = 3;
export const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

// Shared checked reads for fields consumed from the local HTTP boundary.
export function readRecord(value: unknown, field = 'result'): Record<string, unknown> {
  if (!object(value)) throw new CliError('CLI_BRIDGE_PAYLOAD', { params: { field, expected: 'object' }, exitCode: EXIT.command });
  return value;
}
export function readList(value: unknown, field = 'result'): unknown[] {
  if (!Array.isArray(value)) throw new CliError('CLI_BRIDGE_PAYLOAD', { params: { field, expected: 'array' }, exitCode: EXIT.command });
  return value;
}
export function readText(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new CliError('CLI_BRIDGE_PAYLOAD', { params: { field, expected: 'string' }, exitCode: EXIT.command });
  return value;
}
export function readNumber(value: unknown, field: string): number {
  if (typeof value !== 'number') throw new CliError('CLI_BRIDGE_PAYLOAD', { params: { field, expected: 'number' }, exitCode: EXIT.command });
  return value;
}

// Preserve opaque published metadata without claiming that it is a complete domain DTO.
function readBaseState(value: unknown) {
  const base = readRecord(value, 'baseState');
  return Object.assign({}, base, { revision: readNumber(base.revision, 'baseState.revision') });
}
function readPublishedState(source: Record<string, unknown>, revision: number) {
  const workspace = readRecord(source.workspace, 'workspace');
  const active = source.activeDocument === null ? null : readRecord(source.activeDocument, 'activeDocument');
  const pending = workspace.pendingDocument == null ? workspace.pendingDocument : readRecord(workspace.pendingDocument, 'pendingDocument');
  const selections = readRecord(source.selections, 'selections');
  const state = Object.assign({}, source, { revision,
    baseState: source.baseState === null ? null : readBaseState(source.baseState),
    activeDocument: active === null ? null : Object.assign({}, active, { documentKey: readText(active.documentKey, 'activeDocument.documentKey') }),
    selections: Object.assign({}, selections, { browser: readRecord(selections.browser, 'selections.browser'), agent: readRecord(selections.agent, 'selections.agent') }),
    views: readList(source.views, 'views').map(value => {
      const view = readRecord(value, 'view');
      return Object.assign({}, view, { viewKey: readText(view.viewKey, 'view.viewKey'), documentKey: readText(view.documentKey, 'view.documentKey'), kind: readText(view.kind, 'view.kind') });
    }),
    workspace: Object.assign({}, workspace, {
      pendingDocument: pending == null ? pending : Object.assign({}, pending, { candidateId: pending.candidateId }),
      openedDocuments: readList(workspace.openedDocuments, 'openedDocuments').map(value => {
        const document = readRecord(value, 'document');
        return Object.assign({}, document, { documentKey: readText(document.documentKey, 'document.documentKey'), kind: readText(document.kind, 'document.kind'),
          baseState: readBaseState(document.baseState), binding: document.binding == null ? document.binding : readRecord(document.binding, 'document.binding') });
      }),
      sequences: readList(workspace.sequences, 'sequences').map(value => {
        const sequence = readRecord(value, 'sequence');
        return Object.assign({}, sequence, { length: readNumber(sequence.length, 'sequence.length') });
      }),
    }),
  });
  return state satisfies RevisionSnapshot;
}
export type PublishedState = ReturnType<typeof readPublishedState>;

/**
 * The one place that derives a write revision from published state. Content
 * commands name their target document's content revision; workspace commands
 * (open/close/activate and cross-document reads) name the workspace revision.
 * The shared wire helper decides the scope, so the CLI cannot drift from the
 * bridge.
 */
export function baseRevisionFor(state: PublishedState, command: Parameters<typeof expectedCommandRevision>[1]) {
  const workspaceRevision = typeof state.workspaceRevision === 'number' && Number.isSafeInteger(state.workspaceRevision) ? state.workspaceRevision : state.revision;
  const expected = expectedCommandRevision(state, command, workspaceRevision);
  return Number.isSafeInteger(expected) ? expected : workspaceRevision;
}

/** Base state of the addressed document; workspace-level previews have none. */
export function documentBaseState(state: PublishedState, documentKey: unknown) {
  if (documentKey === undefined || documentKey === null) return state.baseState;
  const opened = state.workspace?.openedDocuments?.find(document => document.documentKey === documentKey);
  return opened ? opened.baseState : state.baseState;
}

/** Pending open/new candidates belong to the workspace, not to a document. */
export function isWorkspaceCandidate(state: PublishedState, candidateId: unknown) {
  return state.workspace?.pendingDocument?.candidateId === candidateId;
}

/** A view is not an owner document key; report its explicit owner instead of aliasing it. */
export function validateDocumentKey(state: PublishedState, key: unknown) {
  if (key === undefined || key === null) return undefined;
  if (state.workspace?.openedDocuments?.some(document => document.documentKey === key)) return key;
  const view = state.views.find(item => item.viewKey === key);
  if (view) throw new CliError('CLI_DOCUMENT_KEY_IS_VIEW', { params: { viewKey: String(key), documentKey: view.documentKey } });
  return key;
}

export function activeDocumentKey(state: PublishedState) {
  return state.activeDocument?.documentKey;
}

const timeoutFor = (operation: OperationName, timeouts: typeof DEFAULT_TIMEOUTS) => timeouts[timeoutClass(operation)];

export const commandError = (input: unknown, status: number) => {
  const failure = decodeBusinessError(input);
  if (!failure) return new CliError('CLI_COMMAND_FAILED', { status, exitCode: EXIT.command });
  return new CliError(failure.code, { status, params: failure.params, details: failure.details, exitCode: EXIT.command });
};

export async function requestBridge<Reply = unknown>(url: string, path: string, { method = 'GET', body, rawBody, timeoutMs = DEFAULT_TIMEOUTS.command, fetch: fetchImpl = globalThis.fetch }: { method?: string; body?: unknown; rawBody?: Uint8Array; timeoutMs?: number; fetch?: typeof globalThis.fetch } = {}) {
  const options: RequestInit = { method, headers: { 'Content-Type': 'application/json', [PROTOCOL_HEADER]: PROTOCOL_FINGERPRINT }, signal: AbortSignal.timeout(timeoutMs) };
  if (rawBody !== undefined) { options.body = Buffer.from(rawBody); options.headers = { ...options.headers, 'Content-Type': 'application/octet-stream' }; }
  else if (body !== undefined) options.body = JSON.stringify(body, sessionWireReplacer);
  let response;
  try {
    response = await fetchImpl(url + path, options);
  } catch (error) {
    throw new CliError('CLI_BRIDGE_UNREACHABLE', { params: { url: url, reason: object(error) && typeof error.code === 'string' ? error.code : undefined }, exitCode: EXIT.unreachable });
  }
  let payload: Reply | null;
  try { payload = parseSessionWire(await response.text()); } catch { payload = null; }
  // Every caller would misread a foreign protocol; fail here before any response is interpreted.
  if (object(payload) && payload.code === 'CLI_PROTOCOL_MISMATCH') throw commandError(payload, response.status);
  return { status: response.status, payload };
}

/** HTTP/SSE client for the local bridge; the only place that knows the protocol. */
export class BridgeClient {
  declare url: string;
  declare sessionId: string;
  declare fetch: typeof globalThis.fetch;
  declare timeouts: typeof DEFAULT_TIMEOUTS;
  declare request?: (method: string, path: string, body: unknown, timeoutMs: number) => Promise<{ status: number; payload: unknown }>;
  constructor({ url, sessionId, fetch: fetchImpl = globalThis.fetch, timeouts = DEFAULT_TIMEOUTS, request }: { url: string; sessionId: string; fetch?: typeof globalThis.fetch; timeouts?: typeof DEFAULT_TIMEOUTS; request?: BridgeClient['request'] }) {
    this.url = url.replace(/\/+$/, '');
    this.sessionId = requireSessionId(sessionId);
    this.fetch = fetchImpl;
    this.timeouts = timeouts;
    this.request = request;
  }

  async #json<Reply = unknown>(method: string, path: string, body: unknown, timeoutMs: number) {
    if (this.request) {
      const response = await this.request(method, path, body, timeoutMs);
      return { status: response.status, payload: response.payload as Reply | null };
    }
    return requestBridge<Reply>(this.url, path, { method, body, timeoutMs, fetch: this.fetch });
  }

  /** Lightweight published metadata, including revision, views and document base states. */
  async state() {
    const { status, payload } = await this.#json('GET', bridgePath('stateSummary', { sessionId: this.sessionId }), undefined, this.timeouts.command);
    if (status !== 200 || !object(payload) || typeof payload.revision !== 'number') {
      if (object(payload) && typeof payload.code === 'string') throw commandError(payload, status);
      throw new CliError('CLI_BRIDGE_STATE', { status, exitCode: EXIT.command });
    }
    return readPublishedState(payload, payload.revision);
  }

  async link(query: URLSearchParams) {
    const path = bridgePath('link', { sessionId: this.sessionId }) + '?' + query;
    const { status, payload } = await this.#json('GET', path, undefined, this.timeouts.command);
    if (status !== 200 || !object(payload) || payload.ok !== true) throw commandError(payload, status);
    const result = readRecord(payload.result);
    return { ok: true as const,
      result: { link: readText(result.link, 'result.link'), relative: result.relative === true },
      revision: readNumber(payload.revision, 'revision'), workspaceRevision: readNumber(payload.workspaceRevision, 'workspaceRevision'),
      stateSeq: readNumber(payload.stateSeq, 'stateSeq') };
  }

  async referenceHints(query: ReferenceHintQuery) {
    const { status, payload } = await this.#json<ReferenceHints>('POST', bridgePath('referenceHints', { sessionId: this.sessionId }), query, this.timeouts.command);
    if (status !== 200 || !payload) throw commandError(payload, status);
    return payload;
  }

  /** Acknowledge real file IO; a failed receipt never creates a save point. */
  async acknowledgeSave(saveId: string, receipt: unknown) {
    const { status, payload } = await this.#json('POST', bridgePath('saveAck', { sessionId: this.sessionId, saveId }), receipt, this.timeouts.command);
    if (!object(payload) || !payload.ok) throw commandError(payload, status);
    return payload.result;
  }

  /**
   * Send one command with the current revision. A stale revision is retried
   * only when nothing executed, so a rejected write is never replayed blindly.
   */
  async commandReceipt(command: Record<string, unknown>, { state: published }: { state?: PublishedState } = {}) {
    let state = published ?? await this.state();
    const operation = command.operation as OperationName;
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const body = { baseRevision: baseRevisionFor(state, command), ...command, viewport: 'agent' };
      const response = await this.#json<SessionReply<unknown>>('POST', bridgePath('commands', { sessionId: this.sessionId }), body, timeoutFor(operation, this.timeouts));
      const { status, payload } = response;
      if (status === 409 && decodeBusinessError(payload)?.code === 'STALE_REVISION' && command.baseRevision === undefined && attempt < ATTEMPTS - 1) {
        state = await this.state();
        continue;
      }
      return response;
    }
    throw new CliError('CLI_STALE_REVISION', { exitCode: EXIT.command });
  }

  async command<Operation extends OperationName>(operation: Operation, params?: Record<string, unknown>, options: { state?: PublishedState } = {}) {
    const { status, payload } = await this.commandReceipt({ operation, ...params }, options);
    if (object(payload) && payload.ok) return { result: payload.result as CommandResult<Operation>, revision: payload.revision, workspaceRevision: payload.workspaceRevision, stateSeq: payload.stateSeq };
    throw commandError(payload, status);
  }
}
