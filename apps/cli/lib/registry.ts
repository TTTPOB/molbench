// The command surface comes from the shared operation registry: this package
// never keeps its own operation list or field list.
import { COMMAND_GROUPS, COMMON_PARAMS, HELP_DOCS, OPERATIONS, PARAM_HELP, operationHelp, paramHelp } from '@molbench/protocol';

import type { OperationName } from '@molbench/protocol/operations';
export { COMMAND_GROUPS, COMMON_PARAMS, HELP_DOCS, OPERATIONS, PARAM_HELP, operationHelp, paramHelp };

// Bridge protocol and document addressing are resolved by the CLI, not passed as wire flags.
const REVISION_FIELD = 'baseRevision';
const DOCUMENT_FIELD = 'documentKey';
export const RESERVED_FLAGS = Object.freeze(['all', 'doc', 'bridge', 'session', 'help', 'dry-run', 'allow-truncate', 'allow-trim', 'overwrite-changed']);

// Reserved flags that set one declared wire field under a CLI spelling. The wire field
// itself stays out of the option list, so there is exactly one way to spell it.
export const FLAG_FIELDS = Object.freeze({ 'allow-truncate': 'allowTruncate', 'allow-trim': 'allowTrim' });

export const commandNames = () => Object.keys(OPERATIONS).filter(isCommand);
export const isCommand = (name: string): name is OperationName => Object.hasOwn(OPERATIONS, name);
export const policyFor = (name: OperationName) => OPERATIONS[name];

/** Wire body fields this command declares, excluding the CLI-managed revision. */
const wireFields = (name: OperationName) => [...Object.keys(COMMON_PARAMS), ...Object.keys(OPERATIONS[name].params)].filter((field: string) => field !== REVISION_FIELD);

// The CLI derives these itself: the document comes from --doc/use, and a dry run is
// requested with --dry-run so the wire field never becomes a second spelling.
const CLI_MANAGED_FIELDS = new Set([DOCUMENT_FIELD, 'dryRun', 'allowTruncate', 'allowTrim', 'cliPathSave', 'referenceReadPackage']);

/** Fields a caller may set explicitly; the document is addressed with --doc. */
export const optionNames = (name: OperationName) => wireFields(name).filter(field => !CLI_MANAGED_FIELDS.has(field)
  && !(name === 'open' && ['file', 'envelope', 'binding', 'name'].includes(field)));

/** Preview or commit commands that change project content must name their document. */
export const needsExplicitDocument = (name: OperationName) => {
  const policy = OPERATIONS[name];
  return !policy.readOnly || policy.projectChange === true;
};

/** Long calculations get the bridge's longer acknowledgement budget. */
export const timeoutClass = (name: OperationName) => OPERATIONS[name].timeout;

/** Commands of one workflow group, in name order. */
const groupCommands = (group: string) => commandNames().filter(name => operationHelp(name)?.group === group).sort();

/** Show a command in the grouped list only when the registry placed it in a group. */
export const groupedCommands = () => COMMAND_GROUPS.map(group => ({ ...group, commands: groupCommands(group.id) }));

/** Required fields for one command, split from the "at least one of" groups. */
export const requiredFields = (name: OperationName) => operationHelp(name)?.required ?? [];
export const oneOfFields = (name: OperationName) => operationHelp(name)?.oneOf ?? [];

/** Commands whose preview/candidate can remove content or history. */
export const deletionCommands = () => commandNames().filter(name => OPERATIONS[name].deletion === true).sort();
export const isDeletionCommand = (name: OperationName) => OPERATIONS[name]?.deletion === true;

/** How a dry run reports one command: 'preview' | 'previewDraft' | 'field'. */
export const dryRunMode = (name: OperationName) => OPERATIONS[name]?.dryRun ?? 'preview';

/** Deletion kinds a rendered report can contain, in report order. */
export { DELETION_WHAT } from '@molbench/protocol';
