import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stderr as terminal } from 'node:process';
import { fileURLToPath } from 'node:url';
import { t } from '@molbench/i18n/runtime';
import { connectionBridgeUrl, loadConfig, loadUserConnection, resolveConnection, saveUserConnection, userConfigPath } from '@molbench/config';
import { BRIDGE_HTTP_PATHS, bridgePath, parseWorkspaceLink, requireSessionId, workspacePath, type SessionDetails, type SessionInfo } from '@molbench/protocol';
import { splitArgv } from './args.ts';
import { commandError, readRecord, readText, requestBridge } from './bridge.ts';
import { CliError, EXIT, commandFailure } from './errors.ts';
import type { ExecuteOptions } from './execute.ts';

export type ConnectionInteraction = { isTTY?: boolean; prompt?: (question: string) => Promise<string> };
const setupUsage = 'molbench setup [--bridge URL] [--new [--label LABEL] | --session ID_OR_LINK | --keep] [--yes]';
export const setupHelp = (compact = false) => compact ? setupUsage : [
  'Usage', '  ' + setupUsage,
  '',
  'Choose the workspace this account\'s CLI uses by default and save it to',
  '$XDG_CONFIG_HOME/molbench/config.toml (default ~/.config/molbench/config.toml).',
  'Without options it asks for each choice. Nothing is saved if the bridge or',
  'workspace cannot be reached.',
  '',
  'Options',
  '  --bridge URL          bridge or workbench /collab URL reachable from this machine',
  '  --new                 create a workspace; --label names it (optional)',
  '  --session ID_OR_LINK  join an existing workspace by id or workbench link',
  '  --keep                keep the saved workspace after checking that it still exists',
  '  --yes                 save without asking (required when not on a terminal)',
  '',
  'Example',
  '  molbench setup --bridge http://127.0.0.1:18082 --session <id> --yes',
  '',
  t('collab:cliSkill.entry'),
].join('\n');
export const setupSkillHelp = () => t('collab:cliSkill.help');
export const sessionUsage: Record<string, string> = {
  show: 'molbench session show [--bridge URL]',
  'show-id': 'molbench session show-id',
  delete: 'molbench session delete [ID] [--bridge URL] [--yes]',
};
export const sessionHelp = (compact = false, action?: string) => {
  if (compact) return action ? sessionUsage[action] : Object.values(sessionUsage).join('\n');
  return sessionReference;
};
const sessionReference = [
  'Usage', ...Object.values(sessionUsage).map(line => '  ' + line),
  '',
  'show prints the workspace this CLI uses (--session, MOLBENCH_SESSION, then the',
  'saved workspace) with its browser link; its name and document count are added',
  'when the bridge answers. show-id prints only the id, without contacting the bridge.',
  '',
  'Permanently delete a workspace and its recovery data. Shows its name and',
  'document count and asks first; refused while a browser page is connected.',
  'ID defaults to --session, MOLBENCH_SESSION, then the saved workspace.',
].join('\n');

async function service<Reply>(bridge: string, path: string, options: ExecuteOptions, body?: unknown): Promise<Reply> {
  const result = await requestBridge<Reply>(bridge, path, { ...(body === undefined ? {} : { method: 'POST', body }), fetch: options.fetch });
  if (result.status < 200 || result.status >= 300 || !result.payload) throw commandError(result.payload, result.status);
  return result.payload;
}

async function interact<Result>(options: ConnectionInteraction, run: (prompt: (question: string) => Promise<string>, tty: boolean) => Promise<Result>) {
  const tty = options.isTTY ?? Boolean(stdin.isTTY);
  if (options.prompt) return run(options.prompt, tty);
  // Keep prompts off stdout, which may carry a JSON receipt.
  const reader = tty ? createInterface({ input: stdin, output: terminal }) : null;
  try {
    return await run(async question => {
      if (!reader) throw new CliError('CLI_CONFIRMATION_REQUIRED');
      return reader.question(question);
    }, tty);
  } finally { reader?.close(); }
}

function flagText(raw: ReadonlyMap<string, string | true>, key: string) {
  const value = raw.get(key);
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value) throw new CliError('CLI_INVALID_VALUE', { params: { field: key, expected: 'string' } });
  return value;
}
const enabled = (raw: ReadonlyMap<string, string | true>, key: string) => raw.get(key) === true || raw.get(key) === 'true';
const confirmed = (answer: string) => ['y', 'yes'].includes(answer.trim().toLowerCase());

function workspaceBrowserUrl(bridge: string, sessionId: string, options: ExecuteOptions) {
  const base = bridge.endsWith('/collab') ? bridge.slice(0, -'/collab'.length) : loadConfig({ cwd: options.cwd, env: options.env }).config.workbench.url;
  return base + workspacePath(sessionId);
}

// Short enough that an offline bridge only delays the locally known part briefly.
const SHOW_TIMEOUT_MS = 3000;

/**
 * Report the resolved workspace. `show-id` uses local configuration only; `show`
 * adds the name and document count when the bridge answers, otherwise the reason.
 */
export async function showSession(argv: string[], options: ExecuteOptions, { remote }: { remote: boolean }) {
  const { raw, positionals } = splitArgv(argv);
  if (positionals.length || [...raw.keys()].some(key => key !== 'bridge')) throw new CliError('CLI_SETUP_ARGUMENTS');
  const target = resolveConnection({ ...options, bridge: flagText(raw, 'bridge') ?? options.bridge });
  if (!target.sessionId) throw new CliError('CLI_SESSION_REQUIRED');
  const sessionId = requireSessionId(target.sessionId);
  if (!remote) return { sessionId };
  const env = options.env ?? process.env;
  const source = options.session !== undefined ? '--session' : env.MOLBENCH_SESSION !== undefined ? 'MOLBENCH_SESSION' : userConfigPath(env);
  const local = { sessionId, browserUrl: workspaceBrowserUrl(target.bridge, sessionId, options), bridge: target.bridge, source };
  try {
    const reply = await requestBridge<SessionDetails>(target.bridge, bridgePath('session', { sessionId }), { timeoutMs: SHOW_TIMEOUT_MS, fetch: options.fetch });
    if (reply.status < 200 || reply.status >= 300 || !reply.payload) throw commandError(reply.payload, reply.status);
    return { ...local, label: reply.payload.label, documentCount: reply.payload.documentCount };
  } catch (cause) {
    return { ...local, unavailable: commandFailure(cause).code };
  }
}
export const formatSessionShow = (value: unknown) => {
  const result = value as Awaited<ReturnType<typeof showSession>> & { browserUrl?: string; bridge?: string; source?: string; label?: string; documentCount?: number; unavailable?: string };
  if (result.browserUrl === undefined) return result.sessionId;
  return ['Workspace id: ' + result.sessionId,
    result.unavailable ? 'Name: unavailable (' + result.unavailable + ')' : 'Name: ' + result.label + ', ' + result.documentCount + ' open document(s)',
    'Browser link: ' + result.browserUrl, 'Bridge: ' + result.bridge, 'From: ' + result.source].join('\n');
};

export async function setup(argv: string[], options: ExecuteOptions & ConnectionInteraction, output: (text: string) => unknown) {
  const { raw, positionals } = splitArgv(argv);
  if (raw.has('help')) { output(setupHelp()); return null; }
  if (positionals.length || [...raw.keys()].some(key => !['bridge', 'new', 'label', 'session', 'yes', 'keep'].includes(key))
    || enabled(raw, 'new') && (raw.has('session') || options.session !== undefined) || enabled(raw, 'keep') && (enabled(raw, 'new') || raw.has('session') || options.session !== undefined)) throw new CliError('CLI_SETUP_ARGUMENTS');
  return interact(options, async (prompt, tty) => {
    if (!tty && !enabled(raw, 'yes')) throw new CliError('CLI_CONFIRMATION_REQUIRED');
    const previous = loadUserConnection({ env: options.env });
    let keep = enabled(raw, 'keep');
    if (previous) {
      output('Saved workspace: ' + previous.session_id + ' at ' + previous.bridge_url);
      if (!raw.has('new') && !raw.has('session') && options.session === undefined && !raw.has('keep')) {
        if (!tty) throw new CliError('CLI_SETUP_ARGUMENTS');
        keep = confirmed(await prompt('Keep it? [y/N] '));
      }
    }
    if (keep && !previous) throw new CliError('CLI_SESSION_REQUIRED');
    const resolved = resolveConnection({ ...options });
    const bridgeInput = flagText(raw, 'bridge') ?? options.bridge;
    const defaultBridge = keep && previous ? previous.bridge_url : resolved.bridge;
    const bridge = connectionBridgeUrl(bridgeInput ?? (tty && !keep ? (await prompt('Bridge URL [' + defaultBridge + ']: ')).trim() || defaultBridge : defaultBridge));
    await service(bridge, BRIDGE_HTTP_PATHS.health, options);
    let session: SessionInfo;
    const join = flagText(raw, 'session') ?? options.session ?? (keep && previous ? previous.session_id : undefined);
    if (join) {
      const sessionId = parseWorkspaceLink(join);
      if (!sessionId) throw new CliError('INVALID_SESSION_ID');
      session = await service<SessionInfo>(bridge, bridgePath('session', { sessionId }), options);
    } else {
      let create = enabled(raw, 'new');
      let input: string | undefined;
      if (!create) {
        if (!tty) throw new CliError('CLI_SETUP_ARGUMENTS');
        input = (await prompt('Workspace id or link to join (Enter to create a new one): ')).trim();
        create = !input;
      }
      if (create) {
        const label = flagText(raw, 'label') ?? (tty && !enabled(raw, 'yes') ? await prompt('Name for the new workspace (Enter to skip): ') : undefined);
        session = await service<SessionInfo>(bridge, BRIDGE_HTTP_PATHS.sessions, options, { label });
      } else {
        const sessionId = parseWorkspaceLink(input ?? '');
        if (!sessionId) throw new CliError('INVALID_SESSION_ID');
        session = await service<SessionInfo>(bridge, bridgePath('session', { sessionId }), options);
      }
    }
    const sessionId = requireSessionId(readText(readRecord(session).sessionId, 'sessionId'));
    output('Workspace: ' + session.label + ' (' + sessionId + ') at ' + bridge);
    if (!enabled(raw, 'yes')) {
      if (!tty) throw new CliError('CLI_CONFIRMATION_REQUIRED');
      if (!confirmed(await prompt('Use this workspace by default? [y/N] '))) return { saved: false, sessionId };
    }
    const path = saveUserConnection({ bridge_url: bridge, session_id: sessionId }, { env: options.env });
    const browserUrl = workspaceBrowserUrl(bridge, sessionId, options);
    output('Saved to ' + path + '\nOpen in the browser: ' + browserUrl);
    return { saved: true, sessionId, label: session.label, bridge, path, browserUrl };
  });
}

// The source module and bundled entry are both one directory below the package root.
const bundledSkill = fileURLToPath(new URL('../skill/molbench/SKILL.md', import.meta.url));
type SkillInstallResult = { status: 'installed' | 'updated' | 'current' | 'cancelled'; path: string };

function skillFileError(path: string, cause: unknown) {
  const reason = cause instanceof Error && 'code' in cause ? cause.code : undefined;
  return new CliError('CLI_SKILL_FILE_FAILED', { params: { path, reason }, exitCode: EXIT.command });
}

export async function setupSkill(argv: string[], options: ExecuteOptions & ConnectionInteraction, output: (text: string) => unknown): Promise<SkillInstallResult | null> {
  const { raw, positionals } = splitArgv(argv);
  if (raw.has('help')) { output(setupSkillHelp()); return null; }
  if (positionals.length || [...raw.keys()].some(key => !['dir', 'yes'].includes(key))) {
    throw new CliError('CLI_SETUP_ARGUMENTS', { params: { command: 'skill' } });
  }
  const root = flagText(raw, 'dir') ?? join(options.env?.HOME || homedir(), '.agents', 'skills');
  const path = resolve(options.cwd ?? process.cwd(), root, 'molbench', 'SKILL.md');
  return interact(options, async (prompt, tty) => {
    const yes = enabled(raw, 'yes');
    if (!tty && !yes) throw new CliError('CLI_CONFIRMATION_REQUIRED');
    let contents: Buffer;
    try { contents = readFileSync(bundledSkill); } catch (cause) { throw skillFileError(bundledSkill, cause); }
    let previous: Buffer | undefined;
    try { previous = readFileSync(path); } catch (cause) {
      if (!(cause instanceof Error) || !('code' in cause) || cause.code !== 'ENOENT') throw skillFileError(path, cause);
    }
    if (previous?.equals(contents)) return { status: 'current', path };
    if (!yes && !confirmed(await prompt(t(previous ? 'collab:cliSkill.overwrite' : 'collab:cliSkill.install', { path })))) {
      return { status: 'cancelled', path };
    }
    try {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, contents);
    } catch (cause) { throw skillFileError(path, cause); }
    return { status: previous ? 'updated' : 'installed', path };
  });
}

export function formatSkillInstall(value: unknown) {
  const { status, path } = value as SkillInstallResult;
  return t('collab:cliSkill.result.' + status, { path });
}

export async function deleteSession(argv: string[], options: ExecuteOptions & ConnectionInteraction, output: (text: string) => unknown) {
  const { raw, positionals } = splitArgv(argv);
  if (raw.has('help')) { output(sessionHelp()); return null; }
  if (positionals.length > 1 || [...raw.keys()].some(key => !['bridge', 'session', 'yes'].includes(key))) throw new CliError('CLI_SETUP_ARGUMENTS');
  const target = resolveConnection({ ...options, bridge: flagText(raw, 'bridge') ?? options.bridge, session: positionals[0] ?? flagText(raw, 'session') ?? options.session });
  if (!target.sessionId) throw new CliError('CLI_SESSION_REQUIRED');
  const sessionId = requireSessionId(target.sessionId);
  const details = await service<SessionDetails>(target.bridge, bridgePath('session', { sessionId }), options);
  output('Workspace: ' + details.label + ' (' + sessionId + '), ' + details.documentCount + ' open document(s)');
  return interact(options, async (prompt, tty) => {
    if (!enabled(raw, 'yes')) {
      if (!tty) throw new CliError('CLI_CONFIRMATION_REQUIRED');
      if (!confirmed(await prompt('Delete it permanently? Unsaved work is lost. [y/N] '))) return { deleted: false, sessionId };
    }
    await service(target.bridge, bridgePath('sessionDelete', { sessionId }), options, {});
    return { deleted: true, sessionId };
  });
}
