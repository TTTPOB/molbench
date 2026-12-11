import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { hostname, userInfo } from 'node:os';
import { CliError, EXIT } from './errors.ts';

export type CliEnvironment = { id: string | null; label: string };

/** Machine identity is local; only the application-specific digest crosses HTTP. */
export function cliEnvironment({ env = process.env, platform = process.platform }: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform } = {}): CliEnvironment {
  const user = userInfo();
  const label = user.username + '@' + hostname();
  if (platform !== 'linux') return { id: null, label };
  let machineId: string;
  try { machineId = readFileSync(env.MOLBENCH_MACHINE_ID_FILE ?? '/etc/machine-id', 'utf8').trim(); }
  catch (cause) {
    if (!(cause instanceof Error) || !('code' in cause) || !['ENOENT', 'EACCES', 'EPERM', 'EISDIR'].includes(String(cause.code))) throw cause;
    return { id: null, label };
  }
  if (!/^[a-f0-9]{32}$/i.test(machineId)) return { id: null, label };
  return { id: createHash('sha256').update('molbench:cli-environment:v1:' + machineId.toLowerCase() + ':' + user.uid).digest('hex').slice(0, 32), label };
}

export function requireCliEnvironment(source: CliEnvironment, current: CliEnvironment) {
  if (current.id === null || source.id === null) {
    throw new CliError('CLI_ENVIRONMENT_UNSUPPORTED', { exitCode: EXIT.command, params: { source: source.label } });
  }
  if (current.id !== source.id) {
    throw new CliError('CLI_ENVIRONMENT_MISMATCH', { exitCode: EXIT.command, params: { source: source.label, current: current.label } });
  }
  return current.id;
}
