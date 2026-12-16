import { loadConfig } from '@molbench/config';
import { t } from '@molbench/i18n/runtime';
import { linkCommand, linkHelp } from './link.ts';
import type { OperationName } from '@molbench/protocol/operations';
import { CliError, EXIT, commandFailure, failureReceipt } from './errors.ts';
import { bindOptions, splitArgv, splitGlobalOptions } from './args.ts';
import { execute, commandName, type ExecuteOptions, type SuccessReceipt } from './execute.ts';
import { formatFailure } from './failure-format.ts';
import { formatDeletionReport, formatResult } from './format.ts';
import { inspectFile } from './files.ts';
import { commandHelp, globalHelp, inspectFileHelp, localCommands, searchHelp, useHelp as documentUseHelp, libraryHelp } from './help.ts';
import { FLAG_FIELDS, commandNames, isCommand } from './registry.ts';
import { suggestCommand } from './suggest.ts';
import { object } from './bridge.ts';
import { runPython } from './py.ts';
import { setup, deleteSession, showSession, formatSessionShow, setupSkill, formatSkillInstall, sessionHelp, type ConnectionInteraction } from './setup.ts';
import type { runDryRun } from './dryrun.ts';
import { versionText } from './version.ts';
import { libraryCommand, formatLibrary, searchAlias } from './library.ts';

type CliOptions = ExecuteOptions & ConnectionInteraction & { stdout?: (text: string) => unknown; stderr?: (text: string) => unknown };
const SHORT_FORMS: Readonly<Record<string, OperationName>> = Object.freeze({ commit: 'commitCandidate', 'close-document': 'closeDocument' });

function topicHelp(args: string[]) {
  const local = new Map<string, (compact: boolean) => string>();
  for (const [name, entry] of Object.entries(localCommands)) {
    local.set(name, entry.help);
    for (const action of entry.actions ?? []) local.set(name + ' ' + action, compact => entry.help(compact, action));
  }
  const topics: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const pair = args[i] + ' ' + args[i + 1];
    if (local.has(pair)) { topics.push(pair); i++; }
    else topics.push(args[i]);
  }
  const compact = topics.length > 1;
  const sections = topics.map(topic => {
    const render = local.get(topic);
    if (render) return render(compact);
    const name = Object.hasOwn(SHORT_FORMS, topic) ? SHORT_FORMS[topic] : topic;
    if (!isCommand(name)) {
      const suggestion = suggestCommand(topic, [...commandNames(), ...local.keys(), ...Object.keys(SHORT_FORMS)]);
      throw new CliError('CLI_UNKNOWN_COMMAND', { params: { operation: topic, suggestion } });
    }
    return commandHelp(name, compact);
  });
  return sections.join('\n\n');
}

async function run(argv: string[], options: CliOptions, output: (receipt: SuccessReceipt, format?: (value: unknown) => string) => void, stdout: (text: string) => unknown, report: (text: string) => unknown, stderr: (text: string) => unknown) {
  const [head, ...rest] = argv;
  if (!head || ['help', '--help', '-h'].includes(head)) {
    const [topic, ...args] = rest;

    let text: string;
    if (topic === '--search' || topic?.startsWith('--search=')) {
      const query = (topic === '--search' ? args.join(' ') : topic.slice('--search='.length)).trim();
      if (!query || query === '--' || (topic !== '--search' && args.length)) {
        throw new CliError('CLI_INVALID_VALUE', { params: { field: 'search', expected: 'text: molbench help --search <text>' } });
      }
      text = searchHelp(query);
    } else if (rest.length) text = topicHelp(rest);
    else text = globalHelp({ bridge: loadConfig({ cwd: options.cwd, env: options.env }).config.bridge.url });
    stdout(text + '\n');
    return EXIT.ok;
  }
  if (head === '--version') { stdout(versionText() + '\n'); return EXIT.ok; }
  if (head === 'setup' && rest[0] === 'skill') {
    const result = await setupSkill(rest.slice(1), options, text => stdout(text + '\n'));
    if (result) output({ ok: true, result, revision: null, workspaceRevision: null, stateSeq: null }, formatSkillInstall);
    return EXIT.ok;
  }
  if (head === 'setup' || head === 'session') {
    if (head === 'session' && rest[0] !== 'delete') {
      if (!rest.length || rest.includes('--help')) { stdout(sessionHelp() + '\n'); return EXIT.ok; }
      if (rest[0] !== 'show' && rest[0] !== 'show-id') throw new CliError('CLI_SETUP_ARGUMENTS');
      const result = await showSession(rest.slice(1), options, { remote: rest[0] === 'show' });
      output({ ok: true, result, revision: null, workspaceRevision: null, stateSeq: null }, formatSessionShow);
      return EXIT.ok;
    }
    const result = head === 'setup'
      ? await setup(rest, options, text => report(text + '\n'))
      : await deleteSession(rest.slice(1), options, text => report(text + '\n'));
    if (result) output({ ok: true, result, revision: null, workspaceRevision: null, stateSeq: null });
    return EXIT.ok;
  }
  if (head === 'inspect-file') {
    const { raw, positionals } = splitArgv(rest);
    if (raw.has('help')) { stdout(inspectFileHelp() + '\n'); return EXIT.ok; }
    if (positionals.length) throw new CliError('CLI_UNEXPECTED_ARGUMENT', { params: { operation: head } });
    for (const field of raw.keys()) {
      if (field !== 'path') throw new CliError('CLI_UNKNOWN_FIELD', { params: { operation: head, field, allowed: ['path'] } });
    }
    const result = await inspectFile(raw.get('path'), options.cwd);
    output({ ok: true, result, revision: null, workspaceRevision: null, stateSeq: null }, () => result.kind === 'molecule'
      ? 'kind: molecule' : 'kind: project\nname: ' + (result.projectDetails.name ?? '') + '\ndescription: ' + result.projectDetails.description);
    return EXIT.ok;
  }
  if (head === 'use') {
    const { raw, positionals } = splitArgv(rest);
    if (raw.has('help')) { stdout(documentUseHelp() + '\n'); return EXIT.ok; }
    if (positionals.length > 1) throw new CliError('CLI_USE_ARGUMENTS');
    output(await execute({ operation: 'use', params: positionals.length ? { documentKey: positionals[0] } : {} }, { ...options, ...(typeof raw.get('bridge') === 'string' ? { bridge: String(raw.get('bridge')) } : {}), ...(typeof raw.get('session') === 'string' ? { session: String(raw.get('session')) } : {}) }), input => {
      const result = object(input) ? input : {};
      return result.path ? 'current document: ' + result.documentKey + '\nrecorded in ' + result.path : String(result.documentKey ?? 'no document recorded');
    });
    return EXIT.ok;
  }
  if (head === 'link') {
    const args = splitArgv(rest);
    if (args.raw.has('help')) { stdout(linkHelp() + '\n'); return EXIT.ok; }
    const response = await linkCommand(args, options);
    output(response, () => response.result.link);
    if (response.result.relative) stderr(t('collab:cliLink.relative') + '\n');
    return EXIT.ok;
  }
  if (head === 'root' || head === 'index') {
    if (rest.includes('--help') || rest.includes('-h')) { stdout(libraryHelp() + '\n'); return EXIT.ok; }
    const result = await libraryCommand(head, rest, options, text => report(text + '\n'));
    output({ ok: true, result, revision: null, workspaceRevision: null, stateSeq: null }, formatLibrary);
    return EXIT.ok;
  }
  const name = commandName(head === 'search' ? 'searchLibrary' : SHORT_FORMS[head] ?? head);
  const { raw, positionals } = splitArgv(head === 'search' ? searchAlias(rest) : rest);
  if (raw.has('help')) { stdout((head === 'search' ? libraryHelp() + '\n\n' : '') + commandHelp(name) + '\n'); return EXIT.ok; }
  const { flags, params } = bindOptions(name, raw, { cwd: options.cwd });
  if (name === 'searchLibrary' && typeof raw.get('query') === 'string' && !String(raw.get('query')).startsWith('@')) params.query = raw.get('query');
  if (flags.doc !== undefined && (typeof flags.doc !== 'string' || !flags.doc)) throw new CliError('CLI_INVALID_VALUE', { params: { field: 'doc', expected: 'string' } });
  for (const [flag, field] of Object.entries(FLAG_FIELDS)) if (flags[flag] !== undefined) params[field] = String(flags[flag]) !== 'false';
  const enabled = (flag: string) => flags[flag] !== undefined && String(flags[flag]) !== 'false';
  const overwrite = flags['overwrite-changed'];
  if (overwrite !== undefined && (![true, false, 'true', 'false'].includes(overwrite) || name !== 'save' && !(name === 'closeDocument' && params.save === true))) throw new CliError('CLI_OVERWRITE_SAVE_ONLY');
  if (positionals.length && name !== 'commitCandidate') throw new CliError('CLI_UNEXPECTED_ARGUMENT', { params: { operation: name } });
  if (name === 'commitCandidate') {
    const candidateId = positionals[0] ?? params.candidateId;
    if (!candidateId) throw new CliError('CLI_COMMIT_REQUIRED');
    if (positionals.length > 1 || params.candidateId !== undefined && params.candidateId !== candidateId) throw new CliError('CLI_COMMIT_CONFLICT');
    params.candidateId = candidateId;
  }
  const response = await execute({ operation: name, params, doc: typeof flags.doc === 'string' ? flags.doc : undefined, all: enabled('all'), dryRun: enabled('dry-run'), overwriteChanged: enabled('overwrite-changed') }, { ...options, ...(flags.bridge ? { bridge: String(flags.bridge) } : {}), ...(flags.session ? { session: String(flags.session) } : {}) });
  output(response, value => {
    if (enabled('dry-run')) return formatDeletionReport(value as Awaited<ReturnType<typeof runDryRun>>);
    if (name === 'searchLibrary') return formatLibrary(value);
    return formatResult(value, { documentKey: object(value) ? value.documentKey ?? flags.doc : flags.doc });
  });
  return EXIT.ok;
}

/** Run one CLI invocation and return its process exit code. */
export async function main(argv: string[], options: CliOptions = {}) {
  const stdout = options.stdout ?? (text => process.stdout.write(text));
  const stderr = options.stderr ?? (text => process.stderr.write(text));
  // Never scan script arguments for CLI globals; optional globals can precede py.
  const isJsonOption = (token: string) => token === '--json' || token.startsWith('--json=');
  let commandIndex = 0;
  while (argv[commandIndex] !== undefined) {
    const token = argv[commandIndex];
    if (isJsonOption(token)) { commandIndex++; continue; }
    if (/^--(bridge|session)=/.test(token)) { commandIndex++; continue; }
    if (token === '--bridge' || token === '--session') { commandIndex += 2; continue; }
    break;
  }
  const python = argv[commandIndex] === 'py';
  const globalArgs = python ? argv.slice(0, commandIndex) : argv;
  // Determine intent before parsing, so malformed global options also receive receipts.
  let json = globalArgs.some(isJsonOption);
  try {
    if (python) {
      const global = splitGlobalOptions(globalArgs);
      json = global.json;
      return await runPython(argv.slice(commandIndex + 1), { ...options, ...(global.bridge ? { bridge: global.bridge } : {}), ...(global.session ? { session: global.session } : {}) }, stdout);
    }
    const global = splitGlobalOptions(argv);
    json = global.json;
    return await run(global.args, { ...options, ...(global.bridge ? { bridge: global.bridge } : {}), ...(global.session ? { session: global.session } : {}) }, (receipt, format = formatResult) => stdout((json ? JSON.stringify(receipt, null, 2) : format(receipt.result)) + '\n'), stdout, json ? stderr : stdout, stderr);
  } catch (cause) {
    const failure = commandFailure(cause), receipt = failureReceipt(failure);
    if (json) stdout(JSON.stringify(receipt, null, 2) + '\n');
    stderr(formatFailure(receipt) + '\n');
    return failure.exitCode;
  }
}
