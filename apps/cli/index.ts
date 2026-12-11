// Batched Node scripts import this module instead of re-implementing the wire
// client: one transport, one revision rule, one document resolver, one help source.
export { BridgeClient, activeDocumentKey, baseRevisionFor, documentBaseState, isWorkspaceCandidate, validateDocumentKey } from './lib/bridge.ts';
export { formatResult } from './lib/format.ts';
export { execute } from './lib/execute.ts';
export type { CommandRequest, ExecuteOptions, SuccessReceipt } from './lib/execute.ts';
export { CliError, failureReceipt } from './lib/errors.ts';
export type { FailureReceipt } from './lib/errors.ts';
export { COMMAND_GROUPS, HELP_DOCS, OPERATIONS, PARAM_HELP, commandNames, groupedCommands, needsExplicitDocument, operationHelp, optionNames, paramHelp, policyFor } from './lib/registry.ts';
export { commandHelp, globalHelp, useHelp } from './lib/help.ts';
