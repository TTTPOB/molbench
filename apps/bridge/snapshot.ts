import type { DocumentSession } from './session.ts';

export type SessionSnapshot = ReturnType<DocumentSession['snapshot']>;
export type SessionReply<Result> = ReturnType<typeof DocumentSession.prototype.reply<Result>>;
export type SessionEditReceipt = ReturnType<DocumentSession['edits']>;
export type SessionExportResult = Awaited<ReturnType<DocumentSession['export']>>;
export type SessionMetadata = ReturnType<DocumentSession['metadata']>;

export type SessionBridgeEvents = {
  state: import('@molbench/protocol').SessionStateUpdate<SessionSnapshot>;
  selection: Parameters<DocumentSession['onSelection']>[0];
  'agent-requests': Parameters<DocumentSession['onAgentRequests']>[0];
  'viewport-command': { requestId: string; command: Parameters<NonNullable<DocumentSession['requestBrowser']>>[0] };
  'flush-request': Omit<Parameters<NonNullable<DocumentSession['requestFlush']>>[0], 'documentKey'> & { documentKey?: unknown };
  'taken-over': Record<string, never>;
};
