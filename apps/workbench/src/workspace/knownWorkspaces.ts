import { isSessionId, type SessionInfo } from '@molbench/protocol';

const prefix = 'molbench.session.';
const lastKey = 'molbench.last-session';
const recordKey = (id: string) => prefix + id + '.known';

// Only the last target is global. Each known workspace owns its own metadata entry.
export function lastWorkspace(): string | null {
  const value = localStorage.getItem(lastKey);
  return isSessionId(value) ? value : null;
}
export function knownWorkspaces(): SessionInfo[] {
  return Object.keys(localStorage).filter(key => key.startsWith(prefix) && key.endsWith('.known')).flatMap(key => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(key) || 'null');
      if (!value || typeof value !== 'object' || !('sessionId' in value) || !isSessionId(value.sessionId)
        || !('label' in value) || typeof value.label !== 'string' || !('createdAt' in value) || typeof value.createdAt !== 'string') return [];
      return [{ sessionId: value.sessionId, label: value.label, createdAt: value.createdAt }];
    } catch { return []; } // Damaged recent metadata is not document recovery.
  });
}
export function rememberWorkspace(info: SessionInfo) {
  localStorage.setItem(recordKey(info.sessionId), JSON.stringify(info));
  localStorage.setItem(lastKey, info.sessionId);
}
export function forgetWorkspace(id: string) {
  localStorage.removeItem(recordKey(id));
  if (lastWorkspace() === id) localStorage.removeItem(lastKey);
}
