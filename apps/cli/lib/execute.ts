import { resolveConnection } from '@molbench/config';
import { requireSessionId } from '@molbench/protocol';
import type { OperationName } from '@molbench/protocol/operations';
import { CliError, commandFailure } from './errors.ts';
import { BridgeClient, activeDocumentKey, documentBaseState, isWorkspaceCandidate, type PublishedState } from './bridge.ts';
import { readStoredDocument, resolveDocument, storeDocument } from './document.ts';
import { validateCommandCoordinates } from './coordinates.ts';
import { dryRunUnsupported, runDryRun } from './dryrun.ts';
import { completeSave, prepareFileCommand, writeExportFile } from './files.ts';
import { openedReferenceEdges, prepareProjectReferenceCommand } from './project-references.ts';
import { commandNames, isCommand, isDeletionCommand, needsExplicitDocument, policyFor } from './registry.ts';
import { suggestCommand } from './suggest.ts';

export type CommandRequest = {
  operation: string;
  params?: Record<string, unknown>;
  doc?: string;
  all?: boolean;
  dryRun?: boolean;
  overwriteChanged?: boolean;
};
export type ExecuteOptions = { cwd?: string; env?: NodeJS.ProcessEnv; bridge?: string; session?: string; fetch?: typeof globalThis.fetch };
export type SuccessReceipt = { ok: true; result: unknown; revision: number | null; workspaceRevision: number | null; stateSeq: number | null };

export function commandName(operation: string): OperationName {
  if (!isCommand(operation)) throw new CliError('CLI_UNKNOWN_COMMAND', { params: { operation, suggestion: suggestCommand(operation, [...commandNames(), 'use', 'help', 'py']) } });
  return operation;
}

// Receipts use ordinary JSON in every frontend, including library callers.
function jsonValue(value: unknown): unknown {
  if (value instanceof Uint8Array) return Buffer.from(value).toString('base64');
  if (Array.isArray(value)) return value.map(jsonValue);
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([, child]) => child !== undefined).map(([key, child]) => [key, jsonValue(child)]));
  return value;
}

function receipt(result: unknown, state?: { revision?: unknown; workspaceRevision?: unknown; stateSeq?: unknown }): SuccessReceipt {
  return { ok: true, result: jsonValue(result), revision: typeof state?.revision === 'number' ? state.revision : null,
    workspaceRevision: typeof state?.workspaceRevision === 'number' ? state.workspaceRevision : null,
    stateSeq: typeof state?.stateSeq === 'number' ? state.stateSeq : null };
}

/** Execute structured commands through the same document and file semantics for every frontend. */
export async function execute(request: CommandRequest, options: ExecuteOptions = {}): Promise<SuccessReceipt> {
  try { return await executeCommand(request, options); }
  catch (cause) { throw commandFailure(cause); }
}

async function executeCommand({ operation, params: input = {}, doc, all = false, dryRun = false, overwriteChanged = false }: CommandRequest, options: ExecuteOptions): Promise<SuccessReceipt> {
  const cwd = options.cwd ?? process.cwd();
  const connection = resolveConnection({ cwd, env: options.env, bridge: options.bridge, session: options.session });
  if (!connection.sessionId) throw new CliError('CLI_SESSION_REQUIRED');
  const target = { ...connection, sessionId: requireSessionId(connection.sessionId) };
  if (operation === 'use') {
    const key = input.documentKey;
    if (key === undefined) return receipt({ documentKey: readStoredDocument(cwd, target) });
    if (typeof key !== 'string' || !key) throw new CliError('CLI_INVALID_VALUE', { params: { field: 'documentKey', expected: 'string' } });
    return receipt({ documentKey: key, path: storeDocument(cwd, key, target) });
  }
  const name = commandName(operation);
  const params = { ...input };
  if (name === 'inspectWorkspace' && (doc !== undefined || params.documentKey !== undefined)) {
    throw new CliError('CLI_WORKSPACE_DOCUMENT_TARGET', { params: {
      documentKey: String(doc ?? params.documentKey), topLevel: 'activeDocument',
      fetch: { operation: name, params: { content: 'full' } }, path: 'result.workspace.openedDocuments',
    } });
  }
  if (overwriteChanged && name !== 'save' && !(name === 'closeDocument' && params.save === true)) throw new CliError('CLI_OVERWRITE_SAVE_ONLY');
  if (all && name !== 'inspectSequence') throw new CliError('CLI_ALL_SEQUENCE_ONLY');
  if (dryRun && !isDeletionCommand(name)) throw dryRunUnsupported();
  const fileContext = { cwd, env: options.env };
  const destination = prepareFileCommand(name, params, fileContext);
  const client = new BridgeClient({ url: target.bridge, sessionId: target.sessionId, ...(options.fetch ? { fetch: options.fetch } : {}) });
  const state = await client.state();
  const workspaceCandidate = name === 'commitCandidate' && isWorkspaceCandidate(state, params.candidateId);
  const closingView = name === 'closeDocument' && params.viewKey !== undefined;
  if (name === 'closeDocument' && !closingView && !doc && !readStoredDocument(cwd, target)) throw new CliError('DOCUMENT_CLOSE_TARGET_REQUIRED');
  const resolved = resolveDocument({ state, explicit: doc ?? params.documentKey, stored: closingView && !doc ? null : readStoredDocument(cwd, target), needsExplicit: needsExplicitDocument(name) && !workspaceCandidate && !closingView });
  if (resolved.error) throw new CliError(resolved.error.code);
  const view = closingView ? state.views.find(view => view.viewKey === params.viewKey) : null;
  if (view && doc && resolved.documentKey !== view.documentKey) throw new CliError('DOCUMENT_VIEW_MISMATCH', { params: { documentKey: doc, viewKey: String(params.viewKey) } });
  const documentKey = policyFor(name).documentFree || workspaceCandidate ? undefined : closingView ? view?.documentKey : resolved.documentKey;
  if (documentKey !== undefined && (!closingView || doc)) params.documentKey = documentKey;
  validateCommandCoordinates(params, state, name);
  if (name === 'closeDocument' && !closingView) {
    const root = state.views.find(view => view.documentKey === documentKey && (view.kind === 'project' || view.kind === 'molecule'));
    if (!root) throw new CliError('DOCUMENT_SESSIONS_NO_DOCUMENT', { params: { documentKey: documentKey == null ? null : String(documentKey) } });
    params.viewKey = root.viewKey;
  }
  if (all) {
    if (params.sequenceId !== undefined || params.sequenceIds !== undefined) throw new CliError('CLI_ALL_CONFLICT');
    params.all = true;
  }
  if (name === 'commitCandidate' && !workspaceCandidate) params.baseState ??= documentBaseState(state, documentKey);
  params.actor ??= 'agent';
  if (dryRun) {
    const result = await runDryRun({ name, params, state, client, documentKey });
    return receipt(result, await client.state());
  }
  try {
    let commandState = state;
    const closingRoot = name === 'closeDocument' && state.views.some(view => view.viewKey === params.viewKey && (view.kind === 'project' || view.kind === 'molecule'));
    if (closingRoot && params.save === true && params.discard !== true
      && state.workspace.openedDocuments.find(document => document.documentKey === documentKey)?.binding?.owner === 'cli') {
      const saved = await client.command('save', { documentKey, actor: params.actor }, { state });
      await completeSave(saved.result, client, { overwriteChanged, env: options.env });
      commandState = await client.state();
      delete params.save;
    }
    if (policyFor(name).readsProjectReferences) await prepareProjectReferenceCommand(name, params, commandState, client, fileContext);
    const response = await client.command(name, params, { state: commandState });
    let result: unknown = response.result;
    if (name === 'open' && result && typeof result === 'object' && 'documentKey' in result) {
      const { documentKey: openedKey } = result;
      const opened = await client.state();
      const document = opened.workspace.openedDocuments.find(doc => doc.documentKey === openedKey);
      if (document?.kind === 'project' && openedReferenceEdges(document).length) {
        const inspect = { documentKey: document.documentKey };
        try {
          await prepareProjectReferenceCommand('inspectProjectReferences', inspect, opened, client, fileContext);
          const checked = await client.command('inspectProjectReferences', inspect, { state: opened });
          return receipt({ ...result, referenceObservations: checked.result }, checked);
        } catch (cause) {
          if (!(cause instanceof CliError)) throw cause;
          // Open already succeeded. Report the distinct refresh failure with it.
          return receipt({ ...result, referenceInspectionError: { code: cause.code, params: cause.params, details: cause.details } }, response);
        }
      }
    }
    if (name === 'save') {
      result = await completeSave(result, client, { overwriteChanged, env: options.env, destination: destination?.kind === 'save' ? destination : undefined });
      return receipt(result, await client.state());
    }
    if (destination?.kind === 'export') result = writeExportFile(result, destination, state.workspace.openedDocuments, { env: options.env });
    return receipt(result, response);
  } catch (cause) { throw sequenceFailure(cause, state, documentKey); }
}

function sequenceFailure(cause: unknown, state: PublishedState, documentKey: unknown) {
  const error = commandFailure(cause);
  const details = error.details;
  const missing = error.code === 'INVALID_REQUEST' && details !== null && typeof details === 'object'
    && 'field' in details && details.field === 'sequenceId' && 'missing' in details && details.missing === true;
  if (error.status !== 422 || !missing && !['ANALYSIS_SEQUENCE_REQUIRED', 'WORKBENCH_FILES_MOLECULE_REQUIRED'].includes(error.code)) return error;
  return new CliError(error.code, { status: error.status, params: error.params, exitCode: error.exitCode, details: {
    ...(details !== null && typeof details === 'object' ? details : {}),
    sequenceRequired: true, documentKey,
    sequences: documentKey === activeDocumentKey(state) ? state.workspace.sequences.slice(0, 8).map(({ id, name }) => ({ id, name })) : [],
  } });
}
