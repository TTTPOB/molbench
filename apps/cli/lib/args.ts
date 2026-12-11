import type { OperationName } from '@molbench/protocol/operations';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CliError } from './errors.ts';
import { RESERVED_FLAGS, optionNames, paramHelp } from './registry.ts';
import { suggestClosest } from './suggest.ts';

const FLAG = /^--([^=]+)(?:=([\s\S]*))?$/;

/** Consume global output options before dispatch, regardless of their position. */
export function splitGlobalOptions(argv: readonly string[]) {
  const args = [];
  let json = false;
  let bridge: string | undefined, session: string | undefined;
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index];
    if (token === '--json') json = true;
    else if (token === '--json=true') json = true;
    else if (token === '--json=false') json = false;
    else if (token.startsWith('--json=')) throw new CliError('CLI_INVALID_VALUE', { params: { field: 'json', expected: 'boolean' } });
    else if (/^--(bridge|session)(=|$)/.test(token)) {
      const separator = token.indexOf('=');
      const name = separator < 0 ? token.slice(2) : token.slice(2, separator);
      const value = separator < 0 ? argv[++index] : token.slice(separator + 1);
      if (!value || value.startsWith('--')) throw new CliError('CLI_INVALID_VALUE', { params: { field: name, expected: 'string' } });
      if (name === 'bridge') bridge = value;
      else session = value;
    }
    else args.push(token);
  }
  return { args, json, bridge, session };
}

/** Split argv into flags and positionals without interpreting command fields. */
export function splitArgv(argv: readonly string[]) {
  const raw = new Map<string, string | true>();
  const positionals = [];
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index];
    if (token === '-h') { raw.set('help', true); continue; }
    const match = FLAG.exec(token);
    if (!match) { positionals.push(token); continue; }
    const [, name, inline] = match;
    if (inline !== undefined) { raw.set(name, inline); continue; }
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) { raw.set(name, true); continue; }
    raw.set(name, next);
    index++;
  }
  return { raw, positionals };
}

/** A command parameter may name a file with @path: JSON or plain text is read from disk. */
function readValueFile(name: string, value: string, cwd: string) {
  const path = resolve(cwd, value.slice(1));
  try {
    const text = readFileSync(path, 'utf8');
    return /^\s*$/.test(text) ? text.trim() : text.replace(/\r\n/g, '\n');
  } catch (cause) {
    const error = cause instanceof Error ? ('code' in cause ? cause.code : undefined) : undefined;
    throw new CliError('CLI_FILE_UNREADABLE', { params: { field: name, path, reason: error } });
  }
}

/** Convert one command-line value to the JSON value the wire expects. */
function coerceValue(name: string, value: string | true, { cwd = process.cwd() } = {}) {
  if (value === true) return true;
  let text = String(value);
  if (text.startsWith('@') && text.length > 1) text = readValueFile(name, text, cwd);
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (text === 'null') return null;
  if (/^-?\d+$/.test(text) && Number.isSafeInteger(Number(text))) return Number(text);
  if (/^-?\d+(,-?\d+)+$/.test(text)) return text.split(',').map(Number);
  if (/^[{[]/.test(text)) {
    try { return JSON.parse(text); } catch { throw new CliError('CLI_INVALID_JSON', { params: { field: name } }); }
  }
  return text;
}

const isReserved = (name: string) => RESERVED_FLAGS.includes(name);

/** Bind parsed options onto one registry command, rejecting undeclared fields. */
export function bindOptions(operation: OperationName, raw: ReadonlyMap<string, string | true>, { cwd = process.cwd() } = {}) {
  const allowed: readonly string[] = optionNames(operation);
  const flags: Record<string, string | true> = {};
  const params: Record<string, unknown> = {};
  for (const [name, value] of raw) {
    if (['range', 'segments', 'position', 'afterBase', 'start', 'end'].includes(name) && !(operation === 'previewInsertStep' && name === 'position')) {
      throw new CliError('COORDINATE_INVALID_AGENT_RANGE', { params: { field: name } });
    }
    if (isReserved(name)) { flags[name] = value === true ? true : value; continue; }
    if (!allowed.includes(name)) {
      const candidates = [...allowed, 'doc', 'json', 'bridge', 'help', ...(operation === 'inspectSequence' ? ['all'] : [])];
      const suggestion = suggestClosest(name, candidates);
      throw new CliError('CLI_UNKNOWN_FIELD', { params: { operation, field: name, suggestion, allowed } });
    }
    const type = paramHelp(operation, name)?.type;
    const coerced = type === 'path' ? value : coerceValue(name, value, { cwd });
    params[name] = type === 'integer list' && Number.isSafeInteger(coerced) ? [coerced] : coerced;
  }
  return { flags, params };
}
