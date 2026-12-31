import { errorDisplayMessage, t } from '@molbench/i18n/runtime';
import { object } from './bridge.ts';
import type { FailureReceipt } from './errors.ts';
import { diagnosticOptions } from './registry.ts';

/** Generate diagnostics only at the output boundary; receipts never contain prose. */
function hint({ code, params, details, status }: FailureReceipt): string {
  const field = (value: { field: string; alternative?: string }) => '--' + value.field + (value.alternative ? ' or --' + value.alternative : '');
  switch (code) {
    case 'CLI_LIBRARY_ROOT_SELECTION': return t('collab:cliLibrary.rootSelection', params);
    case 'LINK_INVALID_TARGET': return t('collab:cliLink.invalidTarget');
    case 'LINK_FILE_ROOT_REQUIRED': return t('collab:cliLink.rootRequired');
    case 'LINK_TARGET_NOT_FOUND': return t('collab:cliLink.targetNotFound');
    case 'LINK_SEQUENCE_REQUIRED': return t('collab:cliLink.sequenceRequired');
    case 'ROOT_MARKER_INVALID': return params.option ? t('collab:cliLibrary.replaceMarkerHint', params) : errorDisplayMessage({ code, params });
    case 'CLI_SESSION_REQUIRED': return 'No workspace selected. Run "molbench setup" once, or pass --session <id>.';
    case 'SESSION_NOT_FOUND': return 'This workspace does not exist or was deleted. Run "molbench setup" to join or create one.';
    case 'INVALID_SESSION_ID': return 'Not a valid workspace id or link. Copy it again from the workbench ("Connect Agent").';
    case 'SESSION_IN_USE': return 'A browser page is still connected to this workspace. Close it, then delete again.';
    case 'CLI_CONFIRMATION_REQUIRED': return 'This needs confirmation. Run it in a terminal, or pass --yes in scripts.';
    case 'CLI_SETUP_ARGUMENTS': return params.command === 'skill' ? t('collab:cliSkill.arguments') : 'Run "molbench setup --help". In scripts use: molbench setup --bridge <URL> (--new [--label <name>] | --session <id-or-link> | --keep) --yes';
    case 'CLI_SKILL_FILE_FAILED': return t('collab:cliSkill.fileFailed', params);
    case 'CLI_ENVIRONMENT_MISMATCH': return 'This file was opened on ' + params.source + '; save it there. Here, write a copy with export --out <new-path>.';
    case 'CLI_ENVIRONMENT_UNSUPPORTED': return 'Cannot confirm this machine opened the file (opened on ' + params.source + '), so the original is not overwritten. Write a copy with export --out <new-path>.';
    case 'CLI_PY_SCRIPT_REQUIRED': return 'Pass a Python script path or - for stdin; run molbench py --help.';
    case 'CLI_PY_POSIX_REQUIRED': return 'molbench py requires POSIX file descriptors.';
    case 'CLI_PY_START_FAILED': return 'Cannot start Python at ' + params.python + '. Set --python or MOLBENCH_PYTHON.';
    case 'CLI_PY_REQUEST_INVALID': return 'The Python client sent a malformed request. Import the molbench module that molbench py puts on PYTHONPATH; do not write to fd 3 directly.';
    case 'CLI_UNKNOWN_COMMAND': return 'Unknown command "' + params.operation + '".' + (params.suggestion ? ' Did you mean "' + params.suggestion + '"?' : '') + ' Run "molbench help --search <keyword>".';
    case 'CLI_UNKNOWN_FIELD': return params.operation + ' does not take ' + field(params) + '.' + (params.suggestion ? ' Did you mean --' + params.suggestion + '?' : '')
      + ' Allowed options: ' + diagnosticOptions(params.operation, Array.isArray(params.allowed) ? params.allowed : []).map(name => '--' + name).join(', ')
      + '. Run "molbench ' + params.operation + ' --help" for types and examples.';
    case 'CLI_REQUIRED_FIELD': return params.operation + ' requires ' + field(params) + '. Run "molbench ' + params.operation + ' --help" for its type and an example.';
    case 'CLI_INVALID_VALUE': return field(params) + ' expects ' + (params.expected ?? JSON.stringify(params.allowed)) + '.';
    case 'CLI_INVALID_JSON': return field(params) + ' expects valid JSON.';
    case 'CLI_UNEXPECTED_ARGUMENT': return params.operation + ' takes no positional arguments; pass values as --name <value>.';
    case 'CLI_COMMIT_REQUIRED': return 'usage: molbench commit <candidateId> [--doc <documentKey>] [--json]';
    case 'CLI_COMMIT_CONFLICT': return 'Pass the candidate id once, positionally or with --candidateId.';
    case 'CLI_USE_ARGUMENTS': return 'Use molbench use <documentKey>.';
    case 'CLI_WORKSPACE_DOCUMENT_TARGET': return 'inspectWorkspace reads the whole workspace. Top-level document fields describe the active document. Run "molbench inspectWorkspace --content full --json" without --doc and find the entry by documentKey in ' + params.path + '.';
    case 'CLI_DOCUMENT_REQUIRED': return 'Pass --doc <documentKey> or record one with "molbench use <documentKey>".';
    case 'CLI_DOCUMENT_KEY_IS_VIEW': return params.viewKey + ' is a viewKey, not a documentKey. Use --doc ' + params.documentKey + '; close one view with --viewKey ' + params.viewKey + '.';
    case 'DOCUMENT_CLOSE_TARGET_REQUIRED': return 'Pass --doc <documentKey> or --viewKey <viewKey>; closing never defaults to the visible tab.';
    case 'DOCUMENT_VIEW_MISMATCH': return 'The viewKey does not belong to the document named by --doc.';
    case 'CLI_ALL_SEQUENCE_ONLY': return '--all is only meaningful for inspectSequence.';
    case 'CLI_ALL_CONFLICT': return '--all cannot be combined with --sequenceId or --sequenceIds.';
    case 'CLI_OVERWRITE_SAVE_ONLY': return '--overwrite-changed is a boolean flag for save or close-document --save only.';
    case 'CLI_DRY_RUN_UNSUPPORTED': return '--dry-run is only for deleting commands.';
    case 'CLI_DRY_RUN_NOT_DISCARDED': return 'The preview was prepared but discard failed. Run molbench discardPreview --doc ' + params.documentKey + '.';
    case 'CLI_BRIDGE_UNREACHABLE': return 'Cannot reach the MolBench bridge at ' + params.url + '. Check the address with "molbench setup"; in a source checkout start the services with node scripts/dev.ts.';
    case 'CLI_PROTOCOL_MISMATCH': return 'This molbench CLI (protocol ' + params.cli + ') does not match the MolBench service (protocol ' + params.service + '). Install the CLI built from the same version as the service; "molbench --version" shows yours.';
    case 'CLI_BRIDGE_STATE': return 'The bridge returned an invalid state summary (HTTP ' + status + ').';
    case 'CLI_BRIDGE_PAYLOAD': return params.field + ' must be ' + params.expected + '.';
    case 'CLI_STALE_REVISION': return 'The document kept changing while the command was retried, so it was not executed. Read the current content, then decide whether to retry.';
    case 'CLI_FILE_UNREADABLE': return 'Cannot read ' + params.path + '. No request was sent.';
    case 'ARCHIVE_KIND_MISMATCH': return 'Check the file extension: .mbproj for a project or .mbmol for a standalone molecule.';
    case 'INVALID_PROJECT_ARCHIVE': return 'Check that the file is a native MolBench .mbproj or .mbmol file and that it is complete.';
    case 'CLI_NATIVE_FILE_REQUIRED': return 'Choose a native .mbproj or .mbmol file.';
    case 'CLI_FILE_CHANGED_ON_DISK': return 'The disk file changed since it was opened or last saved. Retry with --overwrite-changed, or use export --out <new-path> to save a copy.';
    case 'CLI_SAVE_WRITE_FAILED': return 'Cannot save ' + params.path + '. The document remains unsaved.';
    case 'CLI_EXPORT_PAYLOAD': return 'The session returned no export bytes; no file was written.';
    case 'CLI_EXPORT_TARGET_BOUND': return params.path + ' is bound to document ' + params.documentKey + '. Use molbench save --doc ' + params.documentKey + ', or choose another --out.';
    case 'CLI_EXPORT_EXISTS': return params.path + ' already exists; choose another --out or pass --force.';
    case 'CLI_EXPORT_WRITE_FAILED': return 'Cannot write ' + params.path + '.';
    case 'HUMAN_EDIT_PENDING': return params.browserDisconnected
      ? 'The human browser page is disconnected. Retry in about ' + Number(params.retryAfterMs) / 1000 + ' seconds.'
      : 'Human edits have not reached the session. Wait about ' + Number(params.retryAfterMs) / 1000 + ' seconds, then read the current content and decide whether to retry.';
    case 'AGENT_VIEW_STALE': return 'The document changed since you last read it, so nothing was written. Read it again (inspectSequence or inspectWorkspace), then decide whether to retry.';
    case 'BROWSER_REQUIRED': return 'Open the workbench browser page and retry.';
    default: return code.startsWith('COORDINATE_') ? coordinateHint(details) : errorDisplayMessage({ code, params, details });
  }
}

export function formatFailure(receipt: FailureReceipt): string {
  const { code, params, details } = receipt;
  let message = hint(receipt);
  if (object(details) && details.sequenceRequired) {
    const sequences = Array.isArray(details.sequences) ? details.sequences.filter(object) : [];
    message += sequences.length ? ' Pass --sequenceId; the current document has ' + sequences.map(sequence => '#' + sequence.id + ' ' + sequence.name).join(', ') + '.'
      : ' Pass --sequenceId; run molbench inspectWorkspace to see the opened documents.';
  }
  const context = { ...(Object.keys(params).length ? { params } : {}), ...(details === null ? {} : { details }) };
  return code + ': ' + message + (Object.keys(context).length ? ' ' + JSON.stringify(context) : '');
}
/** Coordinate failures name the exact field to fix, using the located details. */
function coordinateHint(details: FailureReceipt['details']): string {
  const located = object(details) ? details : {};
  const list = (value: unknown) => Array.isArray(value) && value.length ? value.join(', ') : '';
  const at = typeof located.path === 'string' && located.path ? ' at ' + located.path : '';
  const unexpected = list(located.unexpectedKeys), expected = list(located.expectedKeys);
  return 'Invalid coordinates' + at + '.' + (unexpected ? ' Remove ' + unexpected + '.' : '') + (expected ? ' Allowed keys: ' + expected + '.' : '')
    + ' Coordinates are 0-based half-open spans; see the command help for the location shape.';
}
