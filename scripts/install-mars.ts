#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { projectRoot } from './tools-env.ts';

if (process.platform !== 'linux' || process.arch !== 'x64') {
  throw new Error('MARS installation supports only Linux x86_64.');
}

const tag = 'v0.1.0-static.1';
const asset = `mars-${tag}-linux-x86_64.tar.gz`;
const url = `https://github.com/TTTPOB/MARS/releases/download/${tag}/${asset}`;
const destination = join(projectRoot, '.tools', 'mars');
const archive = join(projectRoot, '.tools', asset);

const response = await fetch(url);
if (!response.ok) throw new Error(`MARS download failed: HTTP ${response.status} ${response.statusText} (${url})`);
await mkdir(destination, { recursive: true });
try {
  await writeFile(archive, Buffer.from(await response.arrayBuffer()));
  const result = spawnSync('tar', ['-xzf', archive, '--strip-components=1', '-C', destination], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`MARS extraction failed: tar exit ${result.status ?? result.signal}`);
} finally {
  await rm(archive, { force: true });
}
console.log(`Installed MARS ${tag} at ${destination}; LICENSE, NOTICE, third-party licenses and build information retained.`);
