import { bridgePath, type SessionInfo, type SessionStateUpdate } from '@molbench/protocol';
import type { DeepLink } from '@molbench/protocol/deepLinks';
import type { SessionSnapshot } from '../../../bridge/snapshot.ts';
import { sessionRequest } from '../session/bridge.ts';
import { knownWorkspaces } from './knownWorkspaces.ts';

export async function matchDeepLink(link: DeepLink, signal: AbortSignal): Promise<SessionInfo | null> {
  signal.throwIfAborted();
  // The summary already contains the mounted roots. Reading it does not claim a browser viewport.
  const matches = await Promise.all(knownWorkspaces().map(async info => {
    const path = bridgePath('stateSummary', { sessionId: info.sessionId });
    const summary = await sessionRequest<SessionStateUpdate<SessionSnapshot>>(path, undefined, { signal })
      .catch((cause: unknown) => {
        if (cause instanceof Error && 'code' in cause && cause.code === 'SESSION_NOT_FOUND') return null;
        // An unreadable workspace could be the only one holding unsaved edits.
        throw cause;
      });
    if (!summary) return null;
    const open = summary.workspace.openedDocuments.some(({ binding }) =>
      binding?.rootLocation?.rootId === link.rootId && binding.rootLocation.relPath === link.path);
    return open || summary.roots.some(root => root.rootId === link.rootId) ? { info, open } : null;
  }));
  signal.throwIfAborted();
  // Promise.all preserves the most-recent-first order within each tier.
  return matches.find(match => match?.open)?.info ?? matches.find(match => match)?.info ?? null;
}
