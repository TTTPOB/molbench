import { parseWorkspaceLink, requireSessionId } from '@molbench/protocol';

// A sandbox page can pin the session id without a /s/<id> location.
let pinnedSessionId: string | undefined;
export function pinSessionId(sessionId: string | undefined) { pinnedSessionId = sessionId; }

// A workspace switch navigates the whole page; no live runtime changes its session.
export function getSessionId(): string {
  return pinnedSessionId ?? requireSessionId(parseWorkspaceLink(window.location.href));
}

export function sessionStoragePrefix(): string {
  return 'molbench.session.' + getSessionId() + '.';
}
