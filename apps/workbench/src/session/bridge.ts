import { BRIDGE_HTTP_PATHS, bridgePath, scopeBridgePath } from '@molbench/protocol';
import { getSessionId } from '../workspace/sessionContext.ts';
import { errorDisplayMessage } from '@molbench/i18n';
import { businessErrorData, decodeBusinessError, errorFromData, type BusinessErrorData, type BusinessErrorInput } from '@molbench/protocol/errors';
import { sessionWireReplacer, parseSessionWire } from '@molbench/protocol/session';
import type { SessionBridgeEvents, SessionReply } from '../../../bridge/snapshot.ts';

export type ConnectionView = {
  connected: boolean;
  connecting: boolean;
  takenOver: boolean;
  error: string | BusinessErrorData;
  agentRequests?: SessionBridgeEvents['agent-requests']['requests'];
};

type ErrorRead = BusinessErrorInput & Partial<Pick<SessionReply<unknown>, 'stateSeq'>>;
type ViewportCommand = SessionBridgeEvents['viewport-command']['command'];
type BridgeWorkspace = {
  browserId: string; disposed: boolean; disconnected: boolean;
  closeState: () => unknown; openState: (onFailure: (cause: unknown) => void) => Promise<boolean>;
  receiveState: (state: SessionBridgeEvents['state']) => unknown;
  receiveSelection: (selection: SessionBridgeEvents['selection']) => unknown;
  flush: (documentKey?: string) => Promise<unknown>; flushLiveSelection: () => Promise<unknown>;
  receiveSave: (command: Extract<ViewportCommand, { operation: 'save' }>) => unknown;
  runViewportCommand: (command: ViewportCommand) => unknown;
};

// A sandbox transport replaces the network boundary for one page. It never touches
// window.fetch or EventSource, and an unset transport keeps the native behaviour.
export type SessionTransportStream = {
  addEventListener<Name extends keyof SessionBridgeEvents>(name: Name, listener: (event: MessageEvent<string>) => void): void;
  onopen: ((event?: Event) => unknown) | null;
  onerror: ((event?: Event) => unknown) | null;
  readonly readyState: number;
  close(): void;
};
export type SessionTransport = {
  request: (path: string, body: unknown, options: RequestInit) => Promise<unknown>;
  open: (url: string) => SessionTransportStream;
};
let sessionTransport: SessionTransport | undefined;
/** Install an in-page session transport (demo sandbox); pass undefined to restore the network. */
export function installSessionTransport(transport: SessionTransport | undefined) { sessionTransport = transport; }
function nativeStream(url: string): SessionTransportStream {
  const source = new EventSource(url);
  return {
    addEventListener: (name, listener) => { source.addEventListener(name, event => listener(event as MessageEvent<string>)); },
    get onopen() { return source.onopen as SessionTransportStream['onopen']; },
    set onopen(handler) { source.onopen = handler as EventSource['onopen']; },
    get onerror() { return source.onerror as SessionTransportStream['onerror']; },
    set onerror(handler) { source.onerror = handler as EventSource['onerror']; },
    get readyState() { return source.readyState; },
    close() { source.close(); },
  };
}

function requestError(data: unknown, stateSeq?: number, status?: number) {
  const failure = businessErrorData(data, 'SESSION_REQUEST_FAILED');
  // Only a decoded session refusal can invalidate a pending edit branch.
  return Object.assign(errorFromData(failure), { message: errorDisplayMessage(failure),
    stateSeq: failure.code === 'SESSION_REQUEST_FAILED' ? undefined : stateSeq, status });
}

export function sessionError(data: ErrorRead, status?: number) {
  return requestError(data, data.stateSeq, status);
}

export async function sessionRequest<Reply = unknown>(path: string, body?: unknown, options: RequestInit = {}): Promise<Reply> {
  let response: Response, data: Reply & Partial<Pick<SessionReply<unknown>, 'ok' | 'stateSeq'>>;
  const target = '/collab' + (path.includes(':sessionId') ? scopeBridgePath(path, getSessionId()) : path);
  if (sessionTransport) return sessionTransport.request(target, body, options) as Promise<Reply>;
  try {
    response = await fetch(target, body === undefined ? options : {
      ...options, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body, sessionWireReplacer),
    });
    // This is the sole JSON/byte-revival boundary for the owned session endpoint's reply.
    data = parseSessionWire(await response.text());
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    const diagnostic = cause !== null && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string' ? cause.message : undefined;
    throw Object.assign(sessionError({ code: 'SESSION_REQUEST_FAILED', details: { diagnostic } }), { cause });
  }
  if (!response.ok || data.ok === false) throw requestError(data, data?.stateSeq, response.status);
  return data;
}

// EventSource owns ordinary reconnects; a failed state adoption or closed transport needs a fresh stream.
export function connectBridge<View extends ConnectionView>({ w, error, setView }: {
  w: BridgeWorkspace; error: (cause: unknown) => unknown; setView: (update: (value: View) => View) => unknown;
}) {
  let source: SessionTransportStream | undefined, retry: ReturnType<typeof setTimeout> | undefined, closed = false, suspended = false;
  // Transport refusals retry quietly; a baseline this page cannot adopt is shown while retrying,
  // and only that notice is cleared once a baseline is adopted.
  let openFailure: ConnectionView['error'] | undefined;
  const transportFailure = (cause: unknown) => cause !== null && typeof cause === 'object'
    && (('status' in cause && cause.status !== undefined) || ('code' in cause && (cause.code === 'SESSION_REQUEST_FAILED' || cause.code === 'SESSION_RECEIPT_INTERRUPTED')));
  let resolveStartup: (value: unknown) => void, rejectStartup: (cause: unknown) => void;
  const startup = new Promise<unknown>((resolve, reject) => { resolveStartup = resolve; rejectStartup = reject; });
  const close = () => {
    closed = true; clearTimeout(retry); w.closeState(); source?.close();
    window.removeEventListener('pagehide', suspend); window.removeEventListener('pageshow', restore);
    rejectStartup(sessionError({ code: 'SESSION_RECEIPT_INTERRUPTED' }));
  };
  let receivedState = false;
  const reconnect = () => { clearTimeout(retry); retry = setTimeout(connect, 1000); };
  const connect = () => {
    if (closed || suspended || w.disposed || w.disconnected) return;
    const params = new URLSearchParams({ viewport: 'browser', browserId: w.browserId });
    if (receivedState) params.set('resume', '1');
    const url = '/collab' + bridgePath('events', { sessionId: getSessionId() }) + '?' + params;
    const current = source = sessionTransport ? sessionTransport.open(url) : nativeStream(url);
    const listen = <Name extends keyof SessionBridgeEvents>(name: Name, handle: (value: SessionBridgeEvents[Name]) => unknown) => current.addEventListener(name, event => {
      Promise.resolve().then(() => {
        if (!closed && source === current) return handle(parseSessionWire(event.data));
      }).catch(name === 'state' ? failedState : error);
    });
    // HTTP opens even for a retired page. Only a state frame grants this viewport.
    let awaitingState = true;
    current.onopen = () => { awaitingState = true; };
    listen('state', state => {
      if (!awaitingState) return w.receiveState(state);
      awaitingState = false;
      receivedState = true;
      return w.openState(failedState).then(adopted => {
        if (!adopted || source !== current || closed) return;
        const shown = openFailure; openFailure = undefined;
        if (shown) setView(value => value.error === shown ? { ...value, error: '' } : value);
        resolveStartup(adopted);
      });
    });
    const failedState = (cause: unknown) => {
      if (closed || w.disposed || w.disconnected || source !== current) return;
      source = undefined; w.closeState(); current.close();
      if (transportFailure(cause)) setView(value => ({ ...value, connected: false, connecting: true }));
      else {
        const reason = decodeBusinessError(cause)?.code ?? (cause instanceof Error ? cause.name : 'UNKNOWN');
        const shown = openFailure = { code: 'SESSION_STATE_UNREADABLE' as const, params: { reason }, details: {} };
        setView(value => ({ ...value, connected: false, connecting: true, error: shown }));
      }
      reconnect();
    };
    listen('agent-requests', ({ requests }) => setView(value => ({ ...value, agentRequests: requests })));
    listen('selection', value => w.receiveSelection(value));
    listen('flush-request', async ({ reason, documentKey }) => {
      if (reason === 'command' && typeof documentKey === 'string') return w.flush(documentKey);
      await w.flush();
      if (reason === 'takeover') await sessionRequest(BRIDGE_HTTP_PATHS.flushed, { browserId: w.browserId });
    });
    listen('taken-over', () => {
      w.disconnected = true; close();
      // The takeover dialog is the only notice; a separate error would repeat it.
      setView(value => ({ ...value, connected: false, connecting: false, takenOver: true }));
    });
    listen('viewport-command', async ({ requestId, command }) => {
      if (command.operation === 'save') return w.receiveSave(command);
      let response;
      try { response = { ok: true, result: command.operation === 'flushSelection' ? await w.flushLiveSelection() : await w.runViewportCommand(command) }; }
      catch (cause) {
        response = { ok: false, ...businessErrorData(cause, 'VIEWPORT_COMMAND_FAILED') }; error(cause);
      }
      await sessionRequest(bridgePath('browserCommandAck', { requestId, sessionId: getSessionId() }), { ...response, browserId: w.browserId });
    });
    current.onerror = () => {
      if (!closed && !w.disposed && !w.disconnected && source === current) {
        w.closeState();
        setView(value => ({ ...value, connected: false, connecting: false, error: { code: 'SESSION_DISCONNECTED', params: {}, details: {} } }));
        // Rejected HTTP responses close native EventSource instead of scheduling its ordinary reconnect.
        if (current.readyState === EventSource.CLOSED) reconnect();
      }
    };
  };
  // Full navigation may keep a page in the back-forward cache without unmounting React.
  const suspend = () => { suspended = true; clearTimeout(retry); source?.close(); source = undefined; w.closeState(); };
  const restore = (event: PageTransitionEvent) => { if (event.persisted) { suspended = false; connect(); } };
  window.addEventListener('pagehide', suspend); window.addEventListener('pageshow', restore);
  connect();
  return { dispose: close, startup };
}
