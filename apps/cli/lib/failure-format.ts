import { errorDisplayMessage, t } from '@molbench/i18n/runtime';
import { object } from './bridge.ts';
import type { FailureReceipt } from './errors.ts';
import { diagnosticOptions } from './registry.ts';

/** Generate diagnostics only at the output boundary; receipts never contain prose. */
export function formatFailure({ code, params, details, status }: FailureReceipt): string {
  const field = '--' + params.field + (params.alternative ? ' or --' + params.alternative : '');
  const hints: Record<string, string> = {
    CLI_LIBRARY_ROOT_SELECTION: t('collab:cliLibrary.rootSelection', params),
    LINK_INVALID_TARGET: t('collab:cliLink.invalidTarget'),
    LINK_FILE_ROOT_REQUIRED: t('collab:cliLink.rootRequired'),
    LINK_TARGET_NOT_FOUND: t('collab:cliLink.targetNotFound'),
    LINK_SEQUENCE_REQUIRED: t('collab:cliLink.sequenceRequired'),
    ROOT_NOT_ATTACHED: errorDisplayMessage({ code, params }),
    ROOT_EPHEMERAL: errorDisplayMessage({ code, params }),
    ROOT_MARKER_INVALID: params.option ? t('collab:cliLibrary.replaceMarkerHint', params) : errorDisplayMessage({ code, params }),
    SEQUENCE_NOT_FOUND: errorDisplayMessage({ code, params }),
    CLI_SESSION_REQUIRED: 'No workspace selected. Run "molbench setup" once, or pass --session <id>.',
    SESSION_NOT_FOUND: 'This workspace does not exist or was deleted. Run "molbench setup" to join or create one.',
    INVALID_SESSION_ID: 'Not a valid workspace id or link. Copy it again from the workbench ("Connect Agent").',
    SESSION_IN_USE: 'A browser page is still connected to this workspace. Close it, then delete again.',
    CLI_CONFIRMATION_REQUIRED: 'This needs confirmation. Run it in a terminal, or pass --yes in scripts.',
    CLI_SETUP_ARGUMENTS: params.command === 'skill' ? t('collab:cliSkill.arguments') : 'Run "molbench setup --help". In scripts use: molbench setup --bridge <URL> (--new [--label <name>] | --session <id-or-link> | --keep) --yes',
    CLI_SKILL_FILE_FAILED: t('collab:cliSkill.fileFailed', params),
    CLI_ENVIRONMENT_MISMATCH: 'This file was opened on ' + params.source + '; save it there. Here, write a copy with export --out <new-path>.',
    CLI_ENVIRONMENT_UNSUPPORTED: 'Cannot confirm this machine opened the file (opened on ' + params.source + '), so the original is not overwritten. Write a copy with export --out <new-path>.',
    CLI_PY_SCRIPT_REQUIRED: 'Pass a Python script path or - for stdin; run molbench py --help.',
    CLI_PY_POSIX_REQUIRED: 'molbench py requires POSIX file descriptors.',
    CLI_PY_START_FAILED: 'Cannot start Python at ' + params.python + '. Set --python or MOLBENCH_PYTHON.',
    CLI_PY_REQUEST_INVALID: 'The Python client sent a malformed request. Import the molbench module that molbench py puts on PYTHONPATH; do not write to fd 3 directly.',
    CLI_UNKNOWN_COMMAND: 'Unknown command "' + params.operation + '".' + (params.suggestion ? ' Did you mean "' + params.suggestion + '"?' : '') + ' Run "molbench help --search <keyword>".',
    CLI_UNKNOWN_FIELD: params.operation + ' does not take ' + field + '.' + (params.suggestion ? ' Did you mean --' + params.suggestion + '?' : '')
      + ' Allowed options: ' + diagnosticOptions(params.operation, Array.isArray(params.allowed) ? params.allowed : []).map(name => '--' + name).join(', ')
      + '. Run "molbench ' + params.operation + ' --help" for types and examples.',
    CLI_REQUIRED_FIELD: params.operation + ' requires ' + field + '. Run "molbench ' + params.operation + ' --help" for its type and an example.',
    CLI_INVALID_VALUE: field + ' expects ' + (params.expected ?? JSON.stringify(params.allowed)) + '.',
    CLI_INVALID_JSON: field + ' expects valid JSON.',
    CLI_UNEXPECTED_ARGUMENT: params.operation + ' takes no positional arguments; pass values as --name <value>.',
    CLI_COMMIT_REQUIRED: 'usage: molbench commit <candidateId> [--doc <documentKey>] [--json]',
    CLI_COMMIT_CONFLICT: 'Pass the candidate id once, positionally or with --candidateId.',
    CLI_USE_ARGUMENTS: 'Use molbench use <documentKey>.',
    CLI_WORKSPACE_DOCUMENT_TARGET: 'inspectWorkspace reads the whole workspace. Top-level document fields describe the active document. Run "molbench inspectWorkspace --content full --json" without --doc and find the entry by documentKey in ' + params.path + '.',
    CLI_DOCUMENT_REQUIRED: 'Pass --doc <documentKey> or record one with "molbench use <documentKey>".',
    CLI_DOCUMENT_KEY_IS_VIEW: params.viewKey + ' is a viewKey, not a documentKey. Use --doc ' + params.documentKey + '; close one view with --viewKey ' + params.viewKey + '.',
    DOCUMENT_CLOSE_TARGET_REQUIRED: 'Pass --doc <documentKey> or --viewKey <viewKey>; closing never defaults to the visible tab.',
    DOCUMENT_VIEW_MISMATCH: 'The viewKey does not belong to the document named by --doc.',
    CLI_ALL_SEQUENCE_ONLY: '--all is only meaningful for inspectSequence.',
    CLI_ALL_CONFLICT: '--all cannot be combined with --sequenceId or --sequenceIds.',
    CLI_OVERWRITE_SAVE_ONLY: '--overwrite-changed is a boolean flag for save or close-document --save only.',
    CLI_DRY_RUN_UNSUPPORTED: '--dry-run is only for deleting commands.',
    CLI_DRY_RUN_NOT_DISCARDED: 'The preview was prepared but discard failed. Run molbench discardPreview --doc ' + params.documentKey + '.',
    CLI_BRIDGE_UNREACHABLE: 'Cannot reach the MolBench bridge at ' + params.url + '. Check the address with "molbench setup"; in a source checkout start the services with node scripts/dev.ts.',
    CLI_PROTOCOL_MISMATCH: 'This molbench CLI (protocol ' + params.cli + ') does not match the MolBench service (protocol ' + params.service + '). Install the CLI built from the same version as the service; "molbench --version" shows yours.',
    CLI_BRIDGE_STATE: 'The bridge returned an invalid state summary (HTTP ' + status + ').',
    CLI_BRIDGE_PAYLOAD: params.field + ' must be ' + params.expected + '.',
    CLI_STALE_REVISION: 'The document kept changing while the command was retried, so it was not executed. Read the current content, then decide whether to retry.',
    CLI_FILE_UNREADABLE: 'Cannot read ' + params.path + '. No request was sent.',
    ARCHIVE_KIND_MISMATCH: 'Check the file extension: .mbproj for a project or .mbmol for a standalone molecule.',
    INVALID_PROJECT_ARCHIVE: 'Check that the file is a native MolBench .mbproj or .mbmol file and that it is complete.',
    CLI_NATIVE_FILE_REQUIRED: 'Choose a native .mbproj or .mbmol file.',
    CLI_FILE_CHANGED_ON_DISK: 'The disk file changed since it was opened or last saved. Retry with --overwrite-changed, or use export --out <new-path> to save a copy.',
    CLI_SAVE_BROWSER_BOUND: errorDisplayMessage({ code, params }),
    CLI_SAVE_TARGET_BOUND: errorDisplayMessage({ code, params }),
    CLI_SAVE_EXISTS: errorDisplayMessage({ code, params }),
    CLI_SAVE_FORCE_REQUIRES_PATH: errorDisplayMessage({ code, params }),
    CLI_SAVE_PATH_CONFLICT: errorDisplayMessage({ code, params }),
    WORKBENCH_FILES_REQUIRED_EXTENSION: errorDisplayMessage({ code, params }),
    REFERENCE_EPHEMERAL_ROOT: errorDisplayMessage({ code, params }),
    CLI_SAVE_WRITE_FAILED: 'Cannot save ' + params.path + '. The document remains unsaved.',
    CLI_EXPORT_PAYLOAD: 'The session returned no export bytes; no file was written.',
    CLI_EXPORT_TARGET_BOUND: params.path + ' is bound to document ' + params.documentKey + '. Use molbench save --doc ' + params.documentKey + ', or choose another --out.',
    CLI_EXPORT_EXISTS: params.path + ' already exists; choose another --out or pass --force.',
    CLI_EXPORT_WRITE_FAILED: 'Cannot write ' + params.path + '.',
    EXTERNAL_REQUESTS_DISABLED: errorDisplayMessage({ code: 'EXTERNAL_REQUESTS_DISABLED' }),
    COMMAND_UNKNOWN_PARAMS: errorDisplayMessage({ code: 'COMMAND_UNKNOWN_PARAMS', params }),
    HUMAN_EDIT_PENDING: params.browserDisconnected
      ? 'The human browser page is disconnected. Retry in about ' + Number(params.retryAfterMs) / 1000 + ' seconds.'
      : 'Human edits have not reached the session. Wait about ' + Number(params.retryAfterMs) / 1000 + ' seconds, then read the current content and decide whether to retry.',
    AGENT_VIEW_STALE: 'The document changed since you last read it, so nothing was written. Read it again (inspectSequence or inspectWorkspace), then decide whether to retry.',
    BROWSER_REQUIRED: 'Open the workbench browser page and retry.',
  };
  let message = code.startsWith('COORDINATE_') ? coordinateHint(details) : hints[code] ?? 'Command rejected' + (status === null ? '.' : ' (HTTP ' + status + ')') + '; nothing was changed. See code, params and details below.';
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
