import type { OperationName } from '@molbench/protocol/operations';
import { EXIT } from './errors.ts';
import { t } from '@molbench/i18n/runtime';

import { DEFAULT_TIMEOUTS } from './bridge.ts';
import {
  HELP_DOCS, groupedCommands, needsExplicitDocument, oneOfFields, operationHelp,
  optionNames, paramHelp, policyFor, requiredFields,
} from './registry.ts';

export const libraryHelp = () => t('collab:cliLibrary.help');

// Help is rendered from the shared operation registry: the command list, option
// types, examples, conventions and result shapes all come from operation metadata,
// so a new operation (or a changed field) shows up here without a second list.
const pad = (text: string, size: number) => (text.length >= size ? text + '  ' : text.padEnd(size));

const wrap = (text: string, size: number) => {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/)) {
    if (line && line.length + word.length + 1 > size) { lines.push(line); line = word; }
    else line = line ? line + ' ' + word : word;
  }
  if (line) lines.push(line);
  return lines;
};

const optionLabel = (field: string) => '--' + (field === 'documentKey' ? 'doc' : field);

// Wrap a paragraph under a prefix, keeping the continuation aligned under the text.
const paragraph = (text: string, prefix: string, continuation: string, size = 118) => {
  const chunks = wrap(text, size - prefix.length);
  return [prefix + chunks[0], ...chunks.slice(1).map(chunk => continuation + chunk)];
};

// Option descriptions start after a fixed column; long ones wrap under themselves.
const renderOption = (name: OperationName, field: string) => {
  const info = paramHelp(name, field);
  const type = info?.type ? ' <' + info.type + '>' : '';
  const label = optionLabel(field) + type;
  const first = '  ' + pad(label, 34) + ' ';
  const continuation = ' '.repeat(first.length);
  const limit = 118 - continuation.length;
  const lines = wrap(info?.description ?? '', limit);
  if (info?.example) {
    // Keep "e.g. <value>" together instead of splitting the marker from its value.
    const extra = ' e.g. ' + info.example;
    const lastLine = lines.at(-1);
    if (lastLine !== undefined && lastLine.length + extra.length <= limit) lines[lines.length - 1] += extra;
    else lines.push(extra.trim());
  }
  return [first + (lines[0] ?? ''), ...lines.slice(1).map(line => continuation + line)].join('\n');
};

const documentLine = (name: OperationName) => {
  const policy = policyFor(name);
  if (policy.documentFree) return 'not required: this command works at workspace level.';
  if (!policy.readOnly) return 'required: pass --doc <documentKey> or record one with "molbench use <documentKey>" (changes content).';
  if (policy.projectChange) return 'required: pass --doc <documentKey> or record one with "molbench use <documentKey>" (prepares a project candidate).';
  if (policy.documentScoped) return "the human's active document by default; --doc reads another opened document.";
  return "the human's active document; --doc addresses another opened document.";
};

const timeoutLine = (name: OperationName) => {
  const timeout = policyFor(name).timeout;
  return timeout + ' (' + (DEFAULT_TIMEOUTS[timeout] / 1000) + ' s HTTP budget)';
};

// The marker states the real basis: the command needs an explicit document (because
// it changes content or prepares a project candidate), not that it is "write".
const marker = (name: OperationName) => (needsExplicitDocument(name) ? ' (needs --doc)' : '');

const nextLines = (name: OperationName) => {
  const help = operationHelp(name);
  if (help?.candidates === 'workspace') return ['  next: molbench commitCandidate <candidateId>   (workspace candidate: no --doc)'];
  if (help?.candidates === true) return ['  next: molbench commitCandidate <candidateId> --doc <documentKey>   (or molbench discardPreview)'];
  if (name === 'commitCandidate') return ['  next: the content is current; read it back with molbench inspectSequence.'];
  if (name === 'discardPreview') return ['  next: nothing changed; run the preview again when ready.'];
  if (name === 'previewEdit') return ['  next: record this edit with applyEdit (same fields), or preview a project change instead.'];
  if (name === 'beginDraft' || name === 'applyEdit') return ['  next: molbench confirmDraft to keep the draft, or molbench cancelDraft to discard it.'];
  if (name === 'confirmDraft' || name === 'cancelDraft') return ['  next: read the result with molbench inspectSequence.'];
  return [];
};

const workflow = () => [
  'Workflow',
  '  Start with molbench inspectWorkspace --content meta --json for compact JSON discovery.',
  '  Read with the inspect*/search/compare commands. Direct canvas edits use one shared',
  '  draft: beginDraft -> applyEdit -> confirmDraft or cancelDraft. setAnnotationsHidden',
  '  records one fine step directly, in the same-target draft or in place without one.',
  '  Other project changes use a preview candidate: a preview* command prepares',
  '  candidates and changes nothing, commitCandidate <candidateId> confirms one, and',
  '  discardPreview drops it. The CLI reads /state before every command and derives',
  '  baseRevision itself; a STALE_REVISION rejection executed nothing and is retried up',
  '  to 3 times (other refusals are never replayed). GET /state is transport metadata,',
  '  not an Agent content read: inspectWorkspace --content meta --json or inspect the target before',
  '  content writes, and read again if AGENT_VIEW_STALE reports a newer revision.',
  '  Commands marked (needs --doc) change content or prepare a project-content candidate,',
  '  so they address an opened document with --doc <documentKey> or by recording it once',
  '  with "molbench use <documentKey>". The marker follows that document need, not a',
  '  write classification: a preview that can only target the visible document is not',
  '  marked. Read commands use the document the human is viewing. Open/new project',
  '  candidates are workspace-level: commit them by id alone.',
  '  --dry-run answers "what would this delete?" for a deleting command: it runs the',
  '  real preview, prints the impact (what, how many, where, what survives Undo) and the',
  '  history cost, then discards the preview. It is refused for commands that delete',
  '  nothing. A discarded preview advances stateEpoch, so preview again before committing.',
  '  While the shared draft is unresolved, previews and project changes are refused',
  '  (SHARED_DRAFT_RESOLUTION_REQUIRED or a WORKBENCH_COMMANDS_RESOLVE_DRAFT_* code):',
  '  run confirmDraft or cancelDraft first. The CLI stores neither revision nor',
  '  candidates, so a stale preview is never replayed: preview again and commit the',
  '  new candidateId.',
];

const globalOptions = ({ bridge }: { bridge: string }) => [
  'Global options (every command)',
  '  --session <id>        workspace (then MOLBENCH_SESSION, then home connection); run molbench setup',
  "  --doc <documentKey>   address an opened document; read commands default to the human's active document",
  '  --json                global output mode: before or after the command; print results as JSON',
  '                        help remains text; failures remain CODE: message on stderr',
  '  --dry-run             report what a deleting command would remove; changes nothing',
  '  --bridge <url>        bridge address (default from unified config: ' + bridge + ')',
  "  --help, -h            this list, or one command's help",
  '',
  'Option values',
  '  true/false/null become booleans/null, integers and 1,2,3 lists become numbers,',
  '  values starting with { or [ are parsed as JSON, and @path reads the value from a',
  '  file (JSON or plain text) relative to the current directory.',
];

const conventions = () => [
  'Conventions',
  '  Coordinates use --span {"start":N,"end":M}, --location {"operator":"join","parts":[...]}',
  '  or --boundary {"position":N}. Spans are 0-based half-open and unrolled; on N=10,',
  '  a full turn anchored at 4 is --span {"start":4,"end":14}. Annotation Location parts',
  '  use {span:{start,end},strand:1|-1|0} or {boundary:{position},strand:1|-1|0}.',
  '  Old range/segments/position/afterBase DNA flags and wrapped start>end are not accepted.',
  '  New manual and annealed materials require --source with output_name; new oligos',
  '  require names. Browser forms can fill blanks in their own locale before preview;',
  '  the session does not translate stored names when a viewport language changes.',
  '  Authoritative definitions and result shapes: ' + HELP_DOCS.api + ' and ' + HELP_DOCS.bridge + '.',
];

const errorsSection = () => [
  'Errors',
  '  Errors go to stderr as "CODE: message". Exit ' + EXIT.ok + ' success, ' + EXIT.usage + ' CLI usage (CLI_*), ' + EXIT.command
    + ' apps/bridge/browser refusal, ' + EXIT.unreachable + ' bridge unreachable.',
  '  A 409 STALE_REVISION is retried automatically because nothing executed; other',
  '  refusals are final. AGENT_VIEW_STALE requires an explicit content read and a new',
  '  decision, not automatic replay. HUMAN_EDIT_PENDING gives retryAfterMs; a disconnected',
  '  human page also reports the remaining edit lease. Both exit 2. A stale preview must be',
  '  previewed again. "molbench <command>',
  '  --help" lists the codes worth handling for that command.',
];

/** Top-level help: workflow, grouped commands with a one-line purpose, global rules. */
export function globalHelp({ bridge }: { bridge: string }) {
  const lines = ['molbench - command line client for the local MolBench bridge.', '',
    'Usage', '  molbench [--json] <command> [options]',
    '  molbench setup [--bridge URL] [--new [--label LABEL] | --session ID_OR_LINK | --keep] [--yes]',
    t('collab:cliSkill.entry'),
    t('collab:cliLink.entry'),
    '  molbench session show | show-id   print the workspace this CLI uses (show-id: id only, offline)',
    '  molbench session delete [ID] [--yes]   permanently delete an offline workspace', '  molbench <command> --help',
    '  molbench use [<documentKey>]      record the document write commands target',
    '  molbench py [--python <path>] [--session <id>] script.py [args...]   chain commands in one Python script; see py --help',
    '  molbench --version                 CLI build and protocol; must match the service', '',
    libraryHelp(), '', ...workflow(), ''];
  for (const group of groupedCommands()) {
    if (!group.commands.length) continue;
    lines.push(group.title);
    for (const name of group.commands) {
      lines.push(...paragraph((operationHelp(name)?.summary ?? '') + marker(name), '  ' + pad(name, 28), ' '.repeat(30)));
    }
    lines.push('');
  }
  lines.push(...globalOptions({ bridge }), '', ...conventions(), '', ...errorsSection());
  return lines.join('\n');
}

/** Help for the CLI-only "use" command (it records a document for later commands). */
export function useHelp() {
  return ['molbench use - record the document that (needs --doc) commands target.', '',
    'Usage', '  molbench use <documentKey>', '  molbench use', '',
    'Records the key in .agent-work/molbench/current-document.json under the workspace root,',
    'so previews and writes can address that document without repeating --doc.',
    'Without an argument it prints the recorded key.',
    '--json may go before or after use: prints {documentKey} (null when unset),',
    'or {documentKey,path} after recording a key. Help remains text.'].join('\n');
}

/** Python launcher help uses the same command help source as argv commands. */
export function pyHelp() {
  return [
    'molbench py - run a Python script that calls MolBench commands directly (POSIX, Python >= 3.10).',
    'Use it to chain commands (preview -> commit), pass large or structured parameters as',
    'Python objects, and keep receipts in variables. Each call behaves exactly like the same CLI command.', '',
    'Usage', '  molbench py [--python <path>] [--bridge <url>] script.py [args...]',
    '  molbench py - <<\'EOF\' ... EOF', '',
    'Example',
    '  import molbench',
    '  with molbench.connect() as mb:',
    '      mb.use("<documentKey>")                      # default document for later calls',
    '      preview = mb.previewProjectDetails(description="new text")',
    '      candidate = preview.result["candidates"][0]["candidateId"]',
    '      try:',
    '          done = mb.commitCandidate(candidateId=candidate)',
    '      except molbench.MolbenchError as error:',
    '          print(error.code, error.params)          # e.g. HISTORY_CAPACITY_REQUIRED',
    '          raise',
    '      print(done.revision, done.result["outputIds"])', '',
    'Calls',
    '  mb.<command>(**params)        any command from molbench --help; same parameter names',
    '  mb.command(name, **params)    the same, with the command name as a string',
    '  doc="<documentKey>"           per-call document; mb.use(key) sets the default',
    '  mb.help(name)                 the text of molbench <name> --help', '',
    'Results',
    '  Success returns a receipt: .result (plain dict/list), .revision, .workspaceRevision, .stateSeq.',
    '  Failure raises MolbenchError with .code, .params, .details, .status; retry decisions use',
    '  .code and .params, never message text. An uncaught error exits nonzero.', '',
    'Process',
    '  stdin, stdout and stderr belong to your script; print() never mixes with MolBench data.',
    '  One request at a time (no threads). The script exit status becomes the molbench exit status.',
    '  Python: --python, then MOLBENCH_PYTHON, then python3 on PATH.',
    '  Options before the script path are for molbench; everything after it goes to the script.',
  ].join('\n');
}

/** One command's help: purpose, document/timeout, typed options, examples, output, errors. */
export function commandHelp(name: OperationName) {
  const help = operationHelp(name);
  const lines = ['molbench ' + name + ' - ' + (help?.summary ?? 'no description in the operation registry.'), '',
    'Usage', '  molbench ' + name + ' [options]'];
  if (name === 'commitCandidate') lines.push('  molbench commit <candidateId> [--doc <documentKey>] [--json]');
  lines.push('', 'Document', '  ' + documentLine(name), '', 'Timeout', '  ' + timeoutLine(name));

  const required = requiredFields(name);
  const oneOf = oneOfFields(name);
  const grouped = new Set([...required, ...oneOf.flat(), 'documentKey', 'label', 'actor', 'baseState']);
  const family = policyFor(name);
  if (required.length) {
    lines.push('', 'Required');
    for (const field of required) lines.push(renderOption(name, field));
  }
  if (oneOf.length) {
    lines.push('', 'Required (give one)');
    for (const field of oneOf.flat()) lines.push(renderOption(name, field));
  }
  const optional = optionNames(name).filter(field => !grouped.has(field));
  if (optional.length) {
    lines.push('', 'Options');
    for (const field of optional) lines.push(renderOption(name, field));
  }
  // Common wire fields stay out of the command-specific list: only show the ones that
  // do something for this command (a preview label, a pinned baseState, a history actor).
  const common = help?.candidates ? ['label', 'actor', 'baseState']
    : (family.readOnly ? [] : ['actor']);
  if (common.length) {
    lines.push('', 'Common options (recorded with this command)');
    for (const field of common) lines.push(renderOption(name, field));
  }
  lines.push('', 'CLI options');
  if (!family.documentFree) lines.push('  ' + pad('--doc <documentKey>', 34) + ' address another opened document (see Document above)');
  lines.push('  ' + pad('--json', 34) + ' global output mode (before or after command); print the complete result as JSON');
  if (family.deletion) lines.push('  ' + pad('--dry-run', 34) + ' report what this command would remove and change nothing');
  if (name === 'save' || name === 'closeDocument') lines.push('  ' + pad('--overwrite-changed', 34) + ' consent to replace a changed disk file for this save only (close requires --save); export --out <new-path> saves a copy');
  if (name === 'commitCandidate') {
    lines.push('  ' + pad('--allow-truncate', 34) + ' Agent commit: consent to discard committed redo (needs a clean save point)');
    lines.push('  ' + pad('--allow-trim', 34) + ' Agent commit: consent to trim the oldest history steps (needs a clean save point)');
  }
  // previewDraft is the draft preview itself, not a preview refused by an open draft.
  const draftGated = /^preview/.test(name) && !family.workspaceScoped && name !== 'previewEdit' && name !== 'previewDraft';
  if (help?.notes?.length || draftGated) {
    lines.push('', 'Notes');
    for (const note of help?.notes ?? []) lines.push(...paragraph(note, '  - ', '    '));
    if (draftGated) lines.push(...paragraph('Refused while the shared draft is unresolved; run confirmDraft or cancelDraft first.', '  - ', '    '));
  }
  if (family.deletion) {
    lines.push('', 'Dry run');
    const how = family.dryRun === 'field'
      ? 'Sends the dryRun request only: the command reports what it would discard and keeps everything.'
      : family.dryRun === 'previewDraft'
        ? 'Previews the same candidate confirmDraft would commit, prints its impact, then discards it.'
        : 'Prepares the preview, prints the impact a commit would apply, then discards it.';
    lines.push(...paragraph(how, '  ', '  '));
    lines.push(...paragraph('The discarded preview advances stateEpoch, so any other prepared candidate becomes stale; preview it again before committing.', '  ', '  '));
  }
  if (name === 'commitCandidate') {
    lines.push('', 'History consent');
    lines.push(...paragraph('An Agent commit never waits for a human dialog. When it would discard committed redo or trim history it fails immediately with the exact cost, and only --allow-truncate / --allow-trim at a clean save point let it proceed; save the project first (molbench save). The human page keeps its own confirmation dialog.', '  ', '  '));
  }
  if (help?.coordinates) {
    lines.push('', 'Coordinates', '  ' + help.coordinates + '. Authoritative: ' + HELP_DOCS.api + '.');
  }
  if (help?.examples?.length) {
    lines.push('', 'Examples');
    for (const example of help.examples) lines.push('  ' + example);
  }
  if (help?.result) lines.push('', 'Output', ...paragraph(help.result, '  ', '  '));
  if (help?.errors && Object.keys(help.errors).length) {
    lines.push('', 'Errors');
    for (const [code, action] of Object.entries(help.errors)) lines.push(...paragraph(action, '  ' + pad(code, 40), ' '.repeat(42)));
  }
  const next = nextLines(name);
  if (next.length) lines.push('', 'Next', ...next);
  lines.push('', 'Run "molbench --help" for the workflow, command groups and global options.');
  return lines.join('\n');
}
