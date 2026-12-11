#!/usr/bin/env node
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { withToolsPath } from './tools-env.ts';
import { loadConfig, createConfigSnapshot, serviceAddress } from '@molbench/config';
const { config, source } = loadConfig();
const snapshot = createConfigSnapshot({ config });
const addresses = Object.fromEntries((['workbench', 'algorithm_api', 'bridge'] as const).map(key => [key, serviceAddress(config[key].url)]));
process.once('exit', snapshot.dispose);

const root = fileURLToPath(new URL('../', import.meta.url));
const children: { child: ChildProcess; signalGroup: boolean }[] = [];
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const { child, signalGroup } of children) {
    if (!child.pid) continue;
    // The backend's uv owner forwards to the API, which drains and closes its workers.
    try { process.kill(signalGroup ? -child.pid : child.pid, 'SIGTERM'); }
    catch (error) { if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ESRCH') throw error; }
  }
}
function start(name: string, command: string, args: string[], cwd: string, extraEnv: NodeJS.ProcessEnv = {}) {
  const child = spawn(command, args, { cwd: resolve(root, cwd), env: { ...snapshot.env, ...extraEnv }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push({ child, signalGroup: name !== 'backend' });
  const print = (data: unknown) => process.stdout.write(`[${name}] ${data}`);
  child.stdout.on('data', print); child.stderr.on('data', print);
  child.on('error', (error) => { console.error(`[${name}] ${error.message}`); process.exitCode = 1; stop(); });
  child.on('exit', (code, signal) => {
    if (!stopping) { console.error(`[${name}] exited (${code ?? signal})`); process.exitCode = code || 1; stop(); }
  });
}
start('bridge', 'node', ['apps/bridge/server.ts'], '.');
// Keep the server idle lifetime beyond Node clients so delayed client timers do not reuse peer-closed sockets.
start('backend', 'uv', ['run', '--no-sync', '--package', 'molbench-algorithm-api', '--no-default-groups', 'uvicorn', 'molbench_api.main:app', '--host', addresses.algorithm_api.host, '--port', String(addresses.algorithm_api.port), '--timeout-keep-alive', String(config.algorithm_api.timeout_keep_alive)], '.', withToolsPath(snapshot.algorithmEnv));
start('workbench', 'corepack', ['yarn', 'workspace', 'molbench', 'run', '-T', 'vite'], '.');
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
console.log('配置：' + source + '\n工作台 ' + config.workbench.url + ' · API ' + config.algorithm_api.url + ' · bridge ' + config.bridge.url + '\njournal ' + config.bridge.state_dir + '。Ctrl+C 停止。');
