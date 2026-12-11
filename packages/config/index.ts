import { accessSync, chmodSync, constants, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { Ajv } from 'ajv';
import schemaJson from './schema.json' with { type: 'json' };
import { parse, stringify } from 'smol-toml';

export type UserConnection = { bridge_url: string; session_id: string };

export function userConfigPath(env: NodeJS.ProcessEnv = process.env) {
  return join(env.XDG_CONFIG_HOME || join(env.HOME || homedir(), '.config'), 'molbench', 'config.toml');
}

/** Normalize one local HTTP entry, including the workbench /collab proxy. */
export function connectionBridgeUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || url.username || url.password || url.search || url.hash || url.port === '0'
    || !['/', '/collab', '/collab/'].includes(url.pathname)) throw new Error('Expected a loopback HTTP bridge or workbench /collab URL');
  return url.origin + (url.pathname.startsWith('/collab') ? '/collab' : '');
}

export function loadUserConnection({ env = process.env }: { env?: NodeJS.ProcessEnv } = {}): UserConnection | null {
  const path = userConfigPath(env);
  if (!existsSync(path)) return null;
  const input = parse(readFileSync(path, 'utf8'));
  const connection = input.connection;
  if (!connection || typeof connection !== 'object' || Array.isArray(connection) || connection instanceof Date
    || typeof connection.bridge_url !== 'string' || typeof connection.session_id !== 'string' || !connection.session_id) throw new Error(path + ': invalid connection configuration; run molbench setup');
  return { bridge_url: connectionBridgeUrl(connection.bridge_url), session_id: connection.session_id };
}

export function saveUserConnection(connection: UserConnection, { env = process.env }: { env?: NodeJS.ProcessEnv } = {}) {
  const path = userConfigPath(env), directory = dirname(path);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);
  const temporary = path + '.tmp';
  try {
    writeFileSync(temporary, stringify({ connection: { bridge_url: connectionBridgeUrl(connection.bridge_url), session_id: connection.session_id } }), { mode: 0o600 });
    chmodSync(temporary, 0o600);
    renameSync(temporary, path);
  } finally { rmSync(temporary, { force: true }); }
  return path;
}

/** CLI targets are resolved separately from the service launch configuration. */
export function resolveConnection({ cwd = process.cwd(), env = process.env, bridge, session }: { cwd?: string; env?: NodeJS.ProcessEnv; bridge?: string; session?: string } = {}) {
  const instance = loadConfig({ cwd, env });
  const home = loadUserConnection({ env });
  return { bridge: connectionBridgeUrl(bridge ?? (instance.source !== 'built-in defaults' || env.MOLBENCH_BRIDGE__URL !== undefined ? instance.config.bridge.url : home?.bridge_url ?? instance.config.bridge.url)),
    sessionId: session ?? env.MOLBENCH_SESSION ?? home?.session_id };
}

export const schema = schemaJson;
type Properties = typeof schema.properties;
type RuleValue<Rule> = Rule extends { items: infer Item } ? RuleValue<Item>[] : Rule extends { default: infer Value } ? Value : Rule extends { minLength: number } ? string : unknown;
type Section<Rules> = { [Key in keyof Rules as Rules[Key] extends { default: unknown } | { 'x-default': string } ? Key : never]: RuleValue<Rules[Key]> }
  & { [Key in keyof Rules as Rules[Key] extends { default: unknown } | { 'x-default': string } ? never : Key]?: RuleValue<Rules[Key]> };
export type Config = { [Table in keyof Properties]: Section<Properties[Table]['properties']> };
type ConfigInput = { [Table in keyof Config]?: Partial<Config[Table]> };
type Table = keyof Properties;
type Rules = { [Name in Table]: Properties[Name]['properties'][keyof Properties[Name]['properties']] }[Table];
type UnionKeys<Value> = Value extends unknown ? keyof Value : never;
type RuleFields<Key extends PropertyKey> = Rules extends infer Rule ? Rule extends unknown ? Key extends keyof Rule ? Rule[Key] : never : never : never;
type Rule = { [Key in UnionKeys<Rules>]?: RuleFields<Key> };

const ajv = new Ajv({ strict: false });
const validator = ajv.compile<ConfigInput>(schema);
const entries = Object.entries(schema.properties).flatMap(([table, node]) => {
  const rules: Record<string, Rule> = node.properties;
  return Object.entries(rules).map(([key, rule]) => ({ table, key, rule, name: table + '.' + key, env: 'MOLBENCH_' + table.toUpperCase() + '__' + key.toUpperCase() }));
});
// Input tables are optional; the resolved producer supplies every table and default.
const resolvedValidator = ajv.compile<Config>({ ...schema, required: Object.keys(schema.properties),
  properties: Object.fromEntries(Object.entries(schema.properties).map(([table, node]) => [table, { ...node,
    required: entries.filter(entry => entry.table === table && ('default' in entry.rule || 'x-default' in entry.rule)).map(entry => entry.key),
  }] as const)),
});
const fail: (source: string, key: string, reason: string | undefined) => never = (source, key, reason) => { throw new Error(source + ': ' + key + ': ' + reason); };
function urlOf(value: unknown, source: string, key: string) {
  try { return new URL(String(value)); } catch { fail(source, key, 'invalid URL'); }
}
export function serviceAddress(value: string | URL) {
  const url = new URL(value);
  return { host: url.hostname, port: Number(url.port || 80), url: url.origin };
}
export function workbenchOrigins(value: string | URL) {
  const url = new URL(value);
  return [...new Set([url.origin, ...(['127.0.0.1', 'localhost'].includes(url.hostname) ? ['http://127.0.0.1' + url.host.slice(url.hostname.length), 'http://localhost' + url.host.slice(url.hostname.length)] : [])])];
}

/** Resolve at an entry boundary, never as an import side effect. */
export function loadConfig({ cwd = process.cwd(), env = process.env }: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) {
  cwd = resolve(cwd);
  const knownOverrides = new Set(entries.map(entry => entry.env));
  for (const variable of Object.keys(env)) {
    if (/^MOLBENCH_/i.test(variable) && (variable.includes('__') || variable.toUpperCase() === 'MOLBENCH_CONFIG')
      && variable !== 'MOLBENCH_CONFIG' && !knownOverrides.has(variable)) {
      fail('environment', variable, 'unknown configuration override; use the documented uppercase variable name');
    }
  }
  const explicit = env.MOLBENCH_CONFIG !== undefined;
  const file = resolve(cwd, env.MOLBENCH_CONFIG !== undefined ? env.MOLBENCH_CONFIG : 'molbench.toml');
  const source = explicit || existsSync(file) ? file : 'built-in defaults';
  let input: unknown = {};
  if (source !== 'built-in defaults') {
    let text;
    try { text = readFileSync(file, 'utf8'); } catch { fail(file, 'config', 'cannot read configuration file'); }
    try { input = parse(text); } catch { fail(file, 'config', 'invalid TOML'); }
  }
  if (!validator(input)) {
    const errors = validator.errors;
    if (!errors || errors.length === 0) fail(source, 'config', 'configuration validator returned no diagnostic');
    const error = errors[0];
    fail(source, error.instancePath || error.params.additionalProperty || 'config', error.message);
  }
  const inputSections: Record<string, Record<string, unknown> | undefined> = input;
  const config: Record<string, Record<string, unknown>> = Object.fromEntries(Object.keys(schema.properties).map(table => [table, {}] as const));
  for (const { table, key, rule, name, env: variable } of entries) {
    const fileValue = inputSections[table]?.[key];
    const fromFile = fileValue !== undefined;
    if (fromFile && rule['x-env-only']) fail(source, name, 'environment only');
    if (fromFile && rule['x-sensitive-userinfo']) {
      const url = urlOf(fileValue, source, name);
      if (url.username || url.password) fail(source, name, 'authenticated proxy must use environment');
    }
    let value: unknown = fromFile ? fileValue : structuredClone(rule.default);
    const environmentValue = env[variable];
    const fromEnv = environmentValue !== undefined;
    const origin = fromEnv ? variable : source;
    if (environmentValue !== undefined) {
      value = environmentValue;
      if (rule.type === 'boolean') {
        if (value !== 'true' && value !== 'false') fail(origin, name, 'expected true or false');
        value = value === 'true';
      } else if (rule.type === 'integer') {
        if (!/^-?\d+$/.test(environmentValue)) fail(origin, name, 'expected decimal integer');
        value = Number(value);
      } else if (rule.type === 'array') {
        try { value = JSON.parse(environmentValue); } catch { fail(origin, name, 'expected JSON array'); }
      }
    }
    if (value === undefined) continue;
    if (rule.minLength && typeof value === 'string' && value.length < rule.minLength) fail(origin, name, 'string is empty');
    if (rule['x-path'] && typeof value === 'string') value = resolve(fromEnv ? cwd : dirname(file), value);
    if (rule['x-service-url']) {
      const url = urlOf(value, origin, name);
      if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.port === '0') fail(origin, name, 'expected loopback HTTP origin with nonzero port');
      value = url.origin;
    } else if (rule['x-url']) {
      const url = urlOf(value, origin, name);
      if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(url.protocol)) fail(origin, name, 'unsupported proxy URL scheme');
    }
    if (rule['x-readable']) {
      if (typeof value !== 'string') fail(origin, name, 'file is not readable');
      try { accessSync(value, constants.R_OK); } catch { fail(origin, name, 'file is not readable'); }
    }
    config[table][key] = value;
  }
  config.bridge.state_dir ??= resolve(env.XDG_STATE_HOME || join(homedir(), '.local/state'), 'molbench');
  if (!validator(config)) {
    const errors = validator.errors;
    if (!errors || errors.length === 0) fail(source, 'config', 'configuration validator returned no diagnostic');
    const error = errors[0];
    fail(source, error.instancePath, error.message);
  }
  const algorithmApi = config.algorithm_api, workbench = config.workbench;
  if (!algorithmApi) fail('internal configuration', 'algorithm_api', 'missing section');
  if (!workbench) fail('internal configuration', 'workbench', 'missing section');
  algorithmApi.allowed_origins ??= workbenchOrigins(urlOf(workbench.url, 'internal configuration', 'workbench.url'));
  if (!resolvedValidator(config)) {
    const error = resolvedValidator.errors?.[0];
    if (!error) fail('internal configuration', 'config', 'configuration validator returned no diagnostic');
    const missingProperty: unknown = error.params.missingProperty;
    const field = [...error.instancePath.split('/').filter(Boolean), ...(typeof missingProperty === 'string' ? [missingProperty] : [])].join('.') || 'config';
    fail('internal configuration', field, error.message);
  }
  return { config, source };
}

/** Preserve external proxy routing while keeping local service traffic direct. */
export function localServiceProxyEnv(env: NodeJS.ProcessEnv = process.env) {
  const inherited = [env.no_proxy, env.NO_PROXY].flatMap(value => (value ?? '').split(',')).map(value => value.trim()).filter(Boolean);
  const bypass = [...new Set([...inherited, '127.0.0.1', 'localhost', '::1'])].join(',');
  return { no_proxy: bypass, NO_PROXY: bypass };
}

/** Pin resolved non-secret values before a launcher changes child working directories. */
export function createConfigSnapshot({ config, env = process.env, directory = tmpdir() }: { config: Config; env?: NodeJS.ProcessEnv; directory?: string }) {
  const folder = mkdtempSync(join(directory, 'molbench-config-'));
  const path = join(folder, 'molbench.toml');
  const { secrets: _secrets, ...publicConfig } = structuredClone(config);
  const configSections: Record<string, Record<string, unknown>> = config;
  const publicSections: Record<string, Record<string, unknown>> = publicConfig;
  const secretEnv: NodeJS.ProcessEnv = {};
  for (const { table, key, name, env: variable, rule } of entries) {
    const value = configSections[table][key];
    if (rule['x-env-only'] && value !== undefined) {
      if (typeof value !== 'string') fail('resolved configuration', name, 'expected string');
      secretEnv[variable] = value;
    }
    if (table !== 'secrets' && rule['x-sensitive-userinfo'] && value !== undefined) {
      if (typeof value !== 'string') fail('resolved configuration', name, 'expected string');
      const url = new URL(value);
      if (url.username || url.password) { secretEnv[variable] = value; delete publicSections[table][key]; }
    }
  }
  writeFileSync(path, stringify(publicConfig), { mode: 0o600 });
  const childEnv: NodeJS.ProcessEnv = { ...env, ...localServiceProxyEnv(env), MOLBENCH_CONFIG: path };
  for (const { env: variable } of entries) delete childEnv[variable];
  return { path, env: childEnv, algorithmEnv: { ...childEnv, ...secretEnv }, dispose: () => rmSync(folder, { recursive: true, force: true }) };
}

export function browserConfig(config: Config) {
  return { algorithmApiBasePath: '/api/', bridgeBasePath: '/collab', externalRequestsEnabled: config.external.enabled,
    allowedExternalUrlPrefixes: [...config.workbench.allowed_external_url_prefixes], deferEnzymeCounts: config.workbench.defer_enzyme_counts,
    excludedDirectoryNames: [...new Set([...config.workbench.excluded_directory_names, ...config.workbench.extra_excluded_directory_names])] };
}
