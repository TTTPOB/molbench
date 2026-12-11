import { fail } from './errors.ts';
import { SessionProtocolError } from './session.ts';

export const SESSION_ID_PATTERN = /^[a-z2-7]{26}$/;
export function isSessionId(value: unknown): value is string { return typeof value === 'string' && SESSION_ID_PATTERN.test(value); }
export function requireSessionId(value: unknown): string {
  if (!isSessionId(value)) throw new SessionProtocolError('INVALID_SESSION_ID', {}, { path: 'sessionId' });
  return value;
}
export const SESSION_ERROR_STATUS = Object.freeze({ INVALID_SESSION_ID: 400, SESSION_NOT_FOUND: 404, SESSION_IN_USE: 409 });
export type SessionInfo = { sessionId: string; label: string; createdAt: string };
export type SessionDetails = SessionInfo & { browserConnected: boolean; documentCount: number; browserOrigin?: string };
export function workspacePath(sessionId: string) { return '/s/' + requireSessionId(sessionId); }
/** Accept an id or a workspace URL, including a URL behind a proxy prefix. */
export function parseWorkspaceLink(input: string): string | null {
  const text = input.trim();
  if (isSessionId(text)) return text;
  let path: string;
  try { path = new URL(text, 'http://molbench.local').pathname; }
  catch (error) { if (error instanceof TypeError) return null; throw error; }
  const id = /(?:^|\/)s\/([a-z2-7]{26})(?:\/|$)/.exec(path)?.[1];
  return isSessionId(id) ? id : null;
}

// The server, clients and architecture lint share this one HTTP route vocabulary.
export const BRIDGE_HTTP_PATHS = Object.freeze({
  config: '/config', health: '/health', sessions: '/sessions', session: '/sessions/:sessionId', sessionDelete: '/sessions/:sessionId/delete',
  state: '/s/:sessionId/state', stateSummary: '/s/:sessionId/state/summary', events: '/s/:sessionId/events',
  commands: '/s/:sessionId/commands', link: '/s/:sessionId/link', selection: '/s/:sessionId/selection',
  roots: '/s/:sessionId/roots', rootRemove: '/s/:sessionId/roots/:rootId/remove',
  rootManifest: '/s/:sessionId/roots/:rootId/manifest', rootFile: '/s/:sessionId/roots/:rootId/files',
  rootIdentity: '/s/:sessionId/roots/:rootId/identity',
  rootMove: '/s/:sessionId/roots/:rootId/move', referenceHints: '/s/:sessionId/reference-hints',
  selectionPending: '/s/:sessionId/browser/selection-pending', flushed: '/s/:sessionId/browser/flushed',
  documentEdits: '/s/:sessionId/documents/:documentKey/edits',
  documentOverview: '/s/:sessionId/documents/:documentKey/overview',
  saveAck: '/s/:sessionId/saves/:saveId/ack',
  browserCommandAck: '/s/:sessionId/browser/commands/:requestId/ack',
});
export const BRIDGE_HTTP_ROUTE_PATTERNS = Object.freeze(Object.fromEntries(Object.entries(BRIDGE_HTTP_PATHS)
  .map(([key, path]) => [key, new RegExp('^' + path.replace(/:([a-zA-Z]+)/g, '(?<$1>[^/]+)') + '$')])));
export type BridgeRouteName = keyof typeof BRIDGE_HTTP_PATHS;
const isBridgeRouteName = (name: string): name is BridgeRouteName => Object.hasOwn(BRIDGE_HTTP_PATHS, name);

/** Construct a bridge-relative path, encoding each parameter as one URL segment. */
export function bridgePath(name: string, params: Readonly<Record<string, string>> = {}) {
  if (!isBridgeRouteName(name)) fail('INVALID_BRIDGE_ROUTE', { path: 'name', expectedValues: Object.keys(BRIDGE_HTTP_PATHS) });
  return BRIDGE_HTTP_PATHS[name].replace(/:([a-zA-Z]+)/g, (_match, key) => {
    if (typeof params[key] !== 'string' || !params[key]) fail('INVALID_BRIDGE_ROUTE', { path: 'params.' + key, missing: true });
    if (key === 'sessionId') requireSessionId(params[key]);
    return encodeURIComponent(params[key]);
  });
}
/** Bind an existing route template without changing its other encoded parameters. */
export function scopeBridgePath(path: string, sessionId: string) { return path.replace(':sessionId', requireSessionId(sessionId)); }
type BoundSessionPath<Path extends string> = Path extends `${infer Prefix}:sessionId${infer Tail}` ? `${Prefix}${string}${Tail}` : Path;
export type BoundBridgePaths = { [Key in BridgeRouteName]: BoundSessionPath<typeof BRIDGE_HTTP_PATHS[Key]> };
export function bindBridgePaths(sessionId: string): BoundBridgePaths {
  return Object.fromEntries(Object.entries(BRIDGE_HTTP_PATHS).map(([key, path]) => [key, scopeBridgePath(path, sessionId)])) as BoundBridgePaths;
}
/** Match the same route vocabulary and recover decoded parameter values. */
export function matchBridgePath(pathname: string) {
  for (const [name, pattern] of Object.entries(BRIDGE_HTTP_ROUTE_PATTERNS)) {
    const match = pattern.exec(pathname);
    if (match) return { name, params: Object.fromEntries(Object.entries(match.groups || {}).map(([key, value]) => [key, decodeURIComponent(value)])) };
  }
  return null;
}
