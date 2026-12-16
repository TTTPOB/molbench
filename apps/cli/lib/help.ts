import type { OperationName } from '@molbench/protocol/operations';
import { EXIT } from './errors.ts';
import { t } from '@molbench/i18n/runtime';

import { DEFAULT_TIMEOUTS } from './bridge.ts';
import {
  COMMON_PARAMS, HELP_DOCS, acceptsDocument, commandNames, groupedCommands, needsExplicitDocument, oneOfFields, operationHelp,
  optionNames, paramHelp, policyFor, requiredFields,
} from './registry.ts';

import { linkHelp } from './link.ts';
import { setupHelp, setupSkillHelp, sessionHelp, sessionUsage } from './setup.ts';

const rootUsage: Record<string, () => string> = {
  add: () => t('collab:cliLibrary.rootAdd'),
  list: () => t('collab:cliLibrary.rootList'),
  remove: () => t('collab:cliLibrary.rootRemove'),
};
const indexUsage = () => t('collab:cliLibrary.indexUsage');
const searchUsage = () => t('collab:cliLibrary.searchUsage');
export function libraryHelp() {
  const usage = [...Object.values(rootUsage), indexUsage, searchUsage];
  return [t('collab:cliLibrary.heading'), ...usage.map(render => '  ' + render()), t('collab:cliLibrary.openResult')].join('\n');
}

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
  if (name === 'closeDocument') return 'choose a view with --viewKey or a document with --doc or molbench use.';
  if (name === 'commitCandidate') return [
    'Workspace open or new project: pass only the candidate ID, without --doc.',
    'Document candidate: --doc or molbench use selects the source document.',
    'Read documentKey in the receipt to identify the actual target.',
  ].join('\n  ');
  if (operationHelp(name)?.candidates === 'workspace') return 'workspace preview: no source document. Commit with the candidate ID alone.';
  if (policy.documentFree) return 'not required: this command works at workspace level.';
  if (!policy.readOnly) return 'required: pass --doc <documentKey> or record one with "molbench use <documentKey>" (changes content).';
  if (policy.projectChange) return 'required: select the source document with --doc <documentKey> or molbench use <documentKey>.';
  if (policy.documentScoped) return "the human's active document by default; --doc reads another opened document.";
  return "the human's active document; --doc addresses another opened document.";
};

const timeoutLine = (name: OperationName) => {
  const timeout = policyFor(name).timeout;
  return timeout + ' (' + (DEFAULT_TIMEOUTS[timeout] / 1000) + ' s HTTP budget)';
};

// The marker states the real basis: the command needs an explicit document (because
// it changes content or prepares a project candidate), not that it is "write".
const marker = (name: OperationName) => name === 'closeDocument' ? ' (--viewKey or --doc)'
  : name === 'commitCandidate' ? ' (--doc for document candidates)'
  : (needsExplicitDocument(name) ? ' (needs --doc)' : '');

const nextLines = (name: OperationName) => {
  const help = operationHelp(name);
  if (name === 'previewReplay') return ['  next: molbench exportNativeFile --doc <documentKey> --candidateId <candidateId> --json'];
  if (help?.candidates === 'workspace') return ['  next: molbench commitCandidate <candidateId>   (workspace candidate: no --doc)'];
  if (help?.candidates === true) return ['  next: molbench commitCandidate <candidateId> --doc <documentKey>   (or molbench discardPreview --doc <documentKey>)'];
  if (name === 'commitCandidate') return ['  next: the content is current; read it back with molbench inspectSequence.'];
  if (name === 'discardPreview') return ['  next: nothing changed; run the preview again when ready.'];
  if (name === 'previewEdit') return ['  next: record this edit with applyEdit (same fields), or preview a project change instead.'];
  if (name === 'beginDraft' || name === 'applyEdit') return ['  next: molbench confirmDraft to keep the draft, or molbench cancelDraft to discard it.'];
  if (name === 'confirmDraft' || name === 'cancelDraft') return ['  next: read the result with molbench inspectSequence.'];
  return [];
};

const workflow = () => [
  'Workflow',
  '  molbench inspectWorkspace --content meta --json lists open documents. Reads default to the active one.',
  '  For (needs --doc), pass --doc <documentKey> or set a default with molbench use <documentKey>.',
  '  Shared edits: beginDraft -> applyEdit -> confirmDraft or cancelDraft before project changes.',
  '  A preview candidate leaves content unchanged. commitCandidate <candidateId> confirms one;',
  '  discardPreview drops it. For a stale candidate, preview again to get a new id.',
  '  --dry-run reports deletion impact and history cost, then discards the preview.',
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

type LocalTopic = {
  summary: string;
  help: (compact: boolean, action?: string) => string;
  actions?: string[];
};
const inspectFileSummary = 'Read the document kind and saved project name and description from a local file on disk.';
export const localCommands: Record<string, LocalTopic> = {
  setup: { summary: 'Connect to a workspace.', help: setupHelp },
  'setup skill': { summary: 'Install the MolBench agent skill.', help: compact => compact ? t('collab:cliSkill.entry').trimStart() : setupSkillHelp() },
  link: { summary: 'Create a workbench link to a range, annotation, primer or step.', help: linkHelp },
  session: {
    summary: 'Show the workspace (show), print its id (show-id) or delete an offline session.',
    actions: Object.keys(sessionUsage),
    help: sessionHelp,
  },
  use: { summary: 'Set the default document for writes.', help: useHelp },
  py: { summary: 'Chain commands in a Python script or on stdin.', help: pyHelp },
  root: {
    summary: 'List, add or remove library roots.', actions: Object.keys(rootUsage),
    help: (compact, action) => !compact ? libraryHelp() : action ? rootUsage[action]() : Object.values(rootUsage).map(render => render()).join('\n'),
  },
  'inspect-file': { summary: inspectFileSummary, help: inspectFileHelp },
  index: { summary: 'Index library files.', help: compact => compact ? indexUsage() : libraryHelp() },
  search: { summary: 'Search the library.', help: compact => compact ? searchUsage() : libraryHelp() },
};

export function inspectFileHelp(compact = false) {
  const usage = 'molbench inspect-file --path <file.mbproj|file.mbmol> [--json]';
  if (compact) return usage;
  return ['molbench inspect-file - ' + inspectFileSummary, '', 'Usage', '  ' + usage, '',
    'Reads the file on this machine as saved on disk, even if the open document has unsaved edits.',
    'No connection or library index is needed. The workspace is unchanged.', '',
    'With --json, result.kind is project or molecule. Projects also return',
    'result.projectDetails.name and result.projectDetails.description.'].join('\n');
}

export function searchHelp(query: string) {
  const terms = query.toLowerCase().split(/\s+/);
  const matches = (text: string) => {
    // Common revision metadata also appears in output descriptions.
    const searchable = text.replaceAll('baseState', '').toLowerCase();
    return terms.every(term => searchable.includes(term));
  };
  const byName: string[] = [];
  const byDescription: string[] = [];
  const add = (name: string, summary: string) => {
    const group = matches(name) ? byName : byDescription;
    group.push(pad(name, 28) + summary);
  };
  for (const [name, { summary }] of Object.entries(localCommands)) {
    if (matches(name + ' ' + summary)) add(name, summary);
  }
  for (const name of commandNames()) {
    const help = operationHelp(name);
    if (!help) continue;
    const inputs = optionNames(name).filter(field => !Object.hasOwn(COMMON_PARAMS, field)).map(field => {
      // The shared content description covers several unrelated operations.
      if (field === 'content' && !Object.hasOwn(help.params ?? {}, field)) return optionLabel(field);
      return optionLabel(field) + ' ' + (paramHelp(name, field)?.description ?? '');
    });
    if (matches([name, help.summary, ...inputs, help.result, ...help.notes ?? []].join(' '))) {
      add(name, help.summary + marker(name));
    }
  }
  const results = [...byName, ...byDescription];
  return results.length ? results.join('\n') : 'No matching commands. Try fewer words or run molbench --help to browse all commands.';
}

/** Top-level help: workflow, grouped commands with a one-line purpose, global rules. */
export function globalHelp({ bridge }: { bridge: string }) {
  const lines = ['molbench - command line client for the local MolBench bridge.', '',
    'Usage', '  molbench [--json] <command> [options]',
    '  molbench help --search <text>     find commands offline by name, purpose, input or output',
    '  molbench help <command>           show full help; add more command names for compact usage and examples',
    '  molbench py script.py [args...]   chain commands in Python; see molbench help py',
    '  molbench --version                show CLI build and protocol', '',
    'Workspace and library'];
  for (const [name, { summary }] of Object.entries(localCommands)) {
    if (name === 'setup skill') lines.push(t('collab:cliSkill.entry'));
    else if (name === 'link') lines.push(t('collab:cliLink.entry'));
    else if (name !== 'py') lines.push('  molbench ' + pad(name, 26) + summary);
  }
  lines.push('', ...workflow(), '');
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
export function useHelp(compact = false) {
  const usage = ['molbench use <documentKey>', 'molbench use'];
  if (compact) return usage.join('\n');
  return ['molbench use - record the document that (needs --doc) commands target.', '',
    'Usage', ...usage.map(line => '  ' + line), '',
    'Records the key in .agent-work/molbench/current-document.json under the workspace root,',
    'so previews and writes can address that document without repeating --doc.',
    'Without an argument it prints the recorded key.',
    '--json may go before or after use: prints {documentKey} (null when unset),',
    'or {documentKey,path} after recording a key. Help remains text.'].join('\n');
}

/** Python launcher help uses the same command help source as argv commands. */
export function pyHelp(compact = false) {
  const usage = ['  molbench py [--python <path>] [--bridge <url>] script.py [args...]',
    '  molbench py - <<\'EOF\' ... EOF'];
  const calls = '  mb.<operation>(**params)      use registered names such as commitCandidate or searchLibrary';
  const shell = '  Run CLI-only commands such as molbench link and molbench root in the shell.';
  if (compact) return [...usage, calls, shell].join('\n').trimStart();
  return [
    'molbench py - run a Python script that calls MolBench commands directly (POSIX, Python >= 3.10).',
    'Chain operations, pass structured parameters as Python objects and keep receipts in variables.', '',
    'Usage', ...usage, '',
    'Example',
    '  import molbench',
    '  with molbench.connect() as mb:',
    '      workspace = mb.inspectWorkspace(content="meta").result',
    '      ids = [item["id"] for item in workspace["sequences"]]',
    '      if ids:',
    '          key = workspace["activeDocument"]["documentKey"]',
    '          batch = mb.inspectSequence(doc=key, sequenceIds=ids, content="annotations")',
    '          print(batch.revision, batch.result)', '',
    'Calls',
    calls,
    '  mb.command(name, **params)    pass the operation name as a string',
    shell,
    '  doc="<documentKey>"           per-call document; mb.use(key) sets the default',
    '  mb.help(name)                 show options and results for a registered operation', '',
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
export function commandHelp(name: OperationName, compact = false) {
  const help = operationHelp(name);
  const required = compact && name === 'open' ? ['path']
    : compact && name === 'export' ? ['out', 'format'] : requiredFields(name);
  const oneOf = oneOfFields(name);
  const grouped = new Set([...required, ...oneOf.flat(), 'documentKey', 'label', 'actor', 'baseState']);
  const family = policyFor(name);
  const workspacePreview = help?.candidates === 'workspace';
  if (compact && name === 'closeDocument') grouped.add('viewKey');
  const optional = optionNames(name).filter(field => !grouped.has(field));
  const examples: string[] = [];
  if (name === 'previewAnnotationChange') examples.push('  Circular N=100: bases 91–100 then 1–10 form one span [90,110): "span":{"start":90,"end":110}.');
  if (name === 'previewVerificationImport') examples.push(`  molbench previewVerificationImport --doc <documentKey> --sequenceId 1 --filePaths '["a.fa","b.fa"]'`);
  for (const example of help?.examples ?? []) examples.push('  ' + example);
  if (compact) {
    const option = (field: string) => field === 'all' ? '--all' : optionLabel(field) + ' <' + paramHelp(name, field)?.type + '>';
    const alternatives = oneOf.map(fields => '(' + fields.map(option).join(' | ') + ')');
    const usage = ['molbench', name, ...required.map(option), ...alternatives];
    if (name === 'closeDocument') usage.push('(--viewKey <string> | --doc <documentKey>)');
    else if (acceptsDocument(name)) usage.push(needsExplicitDocument(name) && name !== 'commitCandidate' ? '--doc <documentKey>' : '[--doc <documentKey>]');
    const lines = [usage.join(' '), '  ' + help?.summary];
    if (optional.length) lines.push('  Options: ' + optional.map(option).join(', '));
    if (name === 'commitCandidate' || workspacePreview) lines.push('  ' + documentLine(name));
    lines.push(...examples);
    if (name === 'previewReplay') lines.push(...nextLines(name));
    return lines.join('\n');
  }
  const lines = ['molbench ' + name + ' - ' + (help?.summary ?? 'no description in the operation registry.'), '',
    'Usage', '  molbench ' + name + ' [options]'];
  if (name === 'commitCandidate') lines.push('  molbench commit <candidateId> [--doc <documentKey>] [--json]');
  lines.push('', 'Document', '  ' + documentLine(name), '', 'Timeout', '  ' + timeoutLine(name));
  if (required.length) {
    lines.push('', 'Required');
    for (const field of required) lines.push(renderOption(name, field));
  }
  if (oneOf.length) {
    lines.push('', 'Required (give one)');
    for (const field of oneOf.flat()) lines.push(renderOption(name, field));
  }

  if (optional.length) {
    lines.push('', 'Options');
    for (const field of optional) lines.push(renderOption(name, field));
  }
  // Common wire fields stay out of the command-specific list: only show the ones that
  // do something for this command (a preview label, a pinned baseState, a history actor).
  const common = workspacePreview ? ['actor'] : help?.candidates ? ['actor', 'baseState']
    : (family.readOnly ? [] : ['actor']);
  if (['previewOperation', 'previewMaterial', 'previewImportMaterials', 'previewUseMaterial'].includes(name)) common.unshift('label');
  if (common.length) {
    lines.push('', 'Common options (recorded with this command)');
    for (const field of common) lines.push(renderOption(name, field));
  }
  lines.push('', 'CLI options');
  if (acceptsDocument(name)) lines.push('  ' + pad('--doc <documentKey>', 34) + ' address another opened document (see Document above)');
  lines.push('  ' + pad('--json', 34) + ' global output mode (before or after command); print the complete result as JSON');
  if (family.deletion) lines.push('  ' + pad('--dry-run', 34) + ' report what this command would remove and change nothing');
  if (name === 'save' || name === 'closeDocument') lines.push('  ' + pad('--overwrite-changed', 34) + ' consent to replace a changed disk file for this save only (closeDocument requires --save); export --out <new-path> saves a copy');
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
  if (examples.length) lines.push('', 'Examples', ...examples);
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
