import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import { delimiter } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { Readable, Writable } from 'node:stream';
import { CliError, EXIT, failureReceipt } from './errors.ts';
import { commandName, execute, type ExecuteOptions } from './execute.ts';
import { commandHelp, pyHelp } from './help.ts';
import { object } from './bridge.ts';

/** Parse launcher options only; everything after the script belongs to Python. */
export function pythonInvocation(argv: readonly string[], env: NodeJS.ProcessEnv) {
  let python = env.MOLBENCH_PYTHON || 'python3';
  let bridge: string | undefined;
  let session: string | undefined;
  let index = 0;
  for (; index < argv.length; index++) {
    const token = argv[index];
    if (token === '--help' || token === '-h') return { help: true as const };
    if (token === '--') { index++; break; }
    if (token !== '--python' && token !== '--bridge' && token !== '--session') break;
    const value = argv[++index];
    if (!value || value.startsWith('--')) throw new CliError('CLI_REQUIRED_FIELD', { params: { operation: 'py', field: token.slice(2) } });
    if (token === '--python') python = value;
    else if (token === '--bridge') bridge = value;
    else session = value;
  }
  const args = argv.slice(index);
  if (!args.length || args[0].startsWith('-') && args[0] !== '-') throw new CliError('CLI_PY_SCRIPT_REQUIRED');
  return { help: false as const, python, bridge, session, args };
}

async function dispatch(input: unknown, options: ExecuteOptions) {
  if (!object(input) || typeof input.operation !== 'string' || !object(input.params)
    || input.doc !== undefined && typeof input.doc !== 'string' || input.session !== undefined && typeof input.session !== 'string') throw new CliError('CLI_PY_REQUEST_INVALID');
  if (input.help === true) return { ok: true, result: commandHelp(commandName(input.operation)), revision: null, workspaceRevision: null, stateSeq: null };
  return execute({ operation: input.operation, params: input.params, doc: input.doc }, { ...options, ...(typeof input.session === 'string' ? { session: input.session } : {}) });
}

/** Launch a POSIX Python script with its standard streams independent from RPC. */
export async function runPython(argv: readonly string[], options: ExecuteOptions = {}, stdout: (text: string) => unknown = text => process.stdout.write(text)): Promise<number> {
  const env = options.env ?? process.env;
  const invocation = pythonInvocation(argv, env);
  if (invocation.help) { stdout(pyHelp() + '\n'); return EXIT.ok; }
  if (process.platform === 'win32') throw new CliError('CLI_PY_POSIX_REQUIRED');
  const directory = fileURLToPath(new URL('../python/', import.meta.url));
  const child = spawn(invocation.python, invocation.args, {
    cwd: options.cwd ?? process.cwd(),
    env: { ...env, PYTHONPATH: directory + (env.PYTHONPATH ? delimiter + env.PYTHONPATH : '') },
    stdio: ['inherit', 'inherit', 'inherit', 'pipe', 'pipe'],
  });
  const requests = child.stdio[3] as Readable;
  const responses = child.stdio[4] as Writable;
  const cancelled = new AbortController();
  const stop = () => { cancelled.abort(); responses.end(); };
  // EOF can arrive while a request is waiting for HTTP; cancel it immediately.
  requests.once('end', stop);
  responses.on('error', stop);
  const exited = new Promise<number>((resolve, reject) => {
    child.once('error', cause => { stop(); reject(new CliError('CLI_PY_START_FAILED', { params: { python: invocation.python, reason: 'code' in cause ? cause.code : undefined } })); });
    child.once('exit', (code, signal) => { stop(); resolve(code ?? (signal ? 128 + constants.signals[signal] : EXIT.command)); });
  });
  const lines = createInterface({ input: requests, crlfDelay: Infinity });
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const execution: ExecuteOptions = { ...options, ...(invocation.bridge ? { bridge: invocation.bridge } : {}), ...(invocation.session ? { session: invocation.session } : {}), fetch: (input, init) => fetchImpl(input, {
    ...init, signal: init?.signal ? AbortSignal.any([init.signal, cancelled.signal]) : cancelled.signal,
  }) };
  const serve = async () => {
    for await (const line of lines) {
      if (cancelled.signal.aborted) break;
      let receipt;
      try {
        let input: unknown;
        try { input = JSON.parse(line); } catch { throw new CliError('CLI_PY_REQUEST_INVALID'); }
        receipt = await dispatch(input, execution);
      } catch (cause) { receipt = failureReceipt(cause); }
      if (!cancelled.signal.aborted && !responses.destroyed) {
        responses.write(JSON.stringify(receipt) + '\n');
      }
    }
  };
  try {
    await Promise.all([serve(), exited]);
    return await exited;
  } finally {
    stop(); lines.close(); requests.destroy(); responses.destroy();
  }
}
