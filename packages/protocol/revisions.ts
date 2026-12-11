// Wire-level revision helpers shared by the local bridge and the browser page.
// Pure data only: apps/bridge/server.ts imports this file from Node, so it must not
// reference browser/Node globals.
//
// Content revision is per document. Selection/caret changes advance the viewport's
// selectionVersion; display changes stay viewport-local. workspaceRevision covers
// structural document/tab changes, active-owner switches and workspace candidates.
import type { Revision } from './schema.generated.ts';
import { OPERATIONS, isOperation } from './operations.ts';

// Dependency port only: the bridge snapshot producer is checked with satisfies, not duplicated here.
export type RevisionSnapshot = {
  baseState?: Pick<Revision, 'revision'> | null;
  activeDocument?: { documentKey?: string | null } | null;
  roots?: readonly unknown[];
  views: readonly { viewKey: string; documentKey: string; kind: string }[];
  workspace?: {
    openedDocuments?: readonly { documentKey: string; kind: string; baseState?: Pick<Revision, 'revision'> | null }[] | null;
    pendingDocument?: { candidateId?: unknown } | null;
  } | null;
};
type ContentSnapshot = Omit<RevisionSnapshot, 'views'>;
type CommandSelector = { operation?: unknown; documentKey?: unknown; viewKey?: unknown; candidateId?: unknown };
const integer = (value: unknown): value is number => Number.isSafeInteger(value);

/** Published content revision of one document; null when the body cannot answer for it. */
export function documentContentRevision(body: ContentSnapshot, documentKey: unknown) {
  if (!documentKey) return null;
  const opened = body.workspace?.openedDocuments?.find(document => document.documentKey === documentKey);
  const revision = opened?.baseState?.revision
    ?? (body.activeDocument?.documentKey === documentKey ? body.baseState?.revision : undefined);
  return integer(revision) ? revision : null;
}

/** Owner addressed directly, or by an explicit close-view target. */
export function commandDocumentKey(body: Pick<RevisionSnapshot, 'views' | 'activeDocument'>, command: CommandSelector) {
  if (command.documentKey) return command.documentKey;
  if (command.operation === 'closeDocument' && command.viewKey) return body.views.find(view => view.viewKey === command.viewKey)?.documentKey ?? null;
  return body.activeDocument?.documentKey ?? null;
}

/** Content revision of the visible document; null on an empty workspace or degraded body. */
export function activeContentRevision(body: ContentSnapshot) {
  const revision = documentContentRevision(body, body.activeDocument?.documentKey) ?? body.baseState?.revision;
  return Number.isSafeInteger(revision) ? revision : null;
}

/**
 * A command's baseRevision scope: 'workspace' for open/create/close/activate and
 * cross-document reads, 'document' for one document's content.
 */
export function commandScope(body: ContentSnapshot, command: CommandSelector) {
  if (isOperation(command.operation) && OPERATIONS[command.operation].workspaceScoped) return 'workspace';
  if (command.documentKey) return 'document';
  const pending = body.workspace?.pendingDocument;
  if (pending && command.operation === 'discardPreview') return 'workspace';
  if (pending && command.operation === 'commitCandidate' && command.candidateId === pending.candidateId) return 'workspace';
  return 'document';
}

/** The revision a command must name; null means its content revision is unavailable. */
export function expectedCommandRevision(body: ContentSnapshot, command: CommandSelector, workspaceRevision: number) {
  if (commandScope(body, command) === 'workspace') return workspaceRevision;
  return command.documentKey ? documentContentRevision(body, command.documentKey) : activeContentRevision(body);
}

/** Structure-only fingerprint: tab/document sets, the active owner and the pending open candidate. */
export function workspaceFingerprint(body: RevisionSnapshot) {
  return JSON.stringify({
    roots: body.roots ?? [],
    views: body.views.map(view => [view.viewKey, view.documentKey, view.kind]),
    activeDocument: body.activeDocument?.documentKey ?? null,
    openedDocuments: (body.workspace?.openedDocuments ?? []).map(document => [document.documentKey, document.kind]),
    pendingDocument: body.workspace?.pendingDocument?.candidateId ?? null,
  });
}
