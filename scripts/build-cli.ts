#!/usr/bin/env node
// Builds the standalone CLI package: one bundled entry, the Python client, the Agent skill and license notices.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { PROTOCOL_FINGERPRINT } from '@molbench/protocol/fingerprint';
import { NOTICE_FOOTER, bundledLicenseText } from './third-party-notices.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NODE_RANGE = '>=22';

function gitCommit() {
  if (!existsSync(join(root, '.git'))) return 'snapshot';
  const commit = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim() !== '';
  return dirty ? commit + '-dirty' : commit;
}

export async function buildCli({ outDir = join(root, 'dist', 'cli') }: { outDir?: string } = {}) {
  const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version as string;
  const commit = gitCommit();
  const staging = join(outDir, 'package');
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(join(staging, 'bin'), { recursive: true });
  mkdirSync(join(staging, 'python'), { recursive: true });
  const proto = readFileSync(join(root, 'packages/protocol/molbench.proto'), 'utf8');
  const result = await build({
    entryPoints: [join(root, 'apps/cli/bin/molbench.ts')],
    outfile: join(staging, 'bin/molbench.mjs'),
    bundle: true, platform: 'node', format: 'esm', target: 'node22', metafile: true, logLevel: 'warning', legalComments: 'none',
    // Bundled CommonJS dependencies still call require().
    banner: { js: "import { createRequire as __molbenchRequire } from 'node:module'; const require = __molbenchRequire(import.meta.url);" },
    define: {
      __MOLBENCH_CLI_BUILD__: JSON.stringify({ version, commit }),
    },
    plugins: [{
      name: 'inline-protocol-schema',
      // The schema module resolves molbench.proto at runtime; a bundle has no package directory.
      setup(context) { context.onLoad({ filter: /schema-source\.cts$/ }, () => ({ contents: 'module.exports = ' + JSON.stringify(proto) + ';', loader: 'js' })); },
    }],
  });
  copyFileSync(join(root, 'apps/cli/python/molbench.py'), join(staging, 'python/molbench.py'));
  mkdirSync(join(staging, 'skill/molbench'), { recursive: true });
  copyFileSync(join(root, 'apps/cli/skill/molbench/SKILL.md'), join(staging, 'skill/molbench/SKILL.md'));
  copyFileSync(join(root, 'LICENSE'), join(staging, 'LICENSE'));
  writeFileSync(join(staging, 'THIRD_PARTY_NOTICES.txt'), bundledLicenseText(root, Object.keys(result.metafile.inputs)) + '\n' + NOTICE_FOOTER + '\n');
  writeFileSync(join(staging, 'package.json'), JSON.stringify({
    name: 'molbench-cli', version, description: 'Command line client for a MolBench service.', license: 'MIT', type: 'module',
    bin: { molbench: 'bin/molbench.mjs' }, engines: { node: NODE_RANGE }, molbench: { commit, protocol: PROTOCOL_FINGERPRINT },
  }, null, 2) + '\n');
  writeFileSync(join(staging, 'README.md'), [
    '# molbench CLI', '',
    'Command line client for a MolBench service. Requires Node.js ' + NODE_RANGE + ' and, for `molbench py`, Python 3.10+.', '',
    'Install: `npm install -g ./molbench-cli-' + version + '.tgz`, or extract the archive and link `bin/molbench.mjs` onto PATH.', '',
    'The CLI must be built from the same version as the service: `molbench --version` shows its protocol, and a mismatch fails with CLI_PROTOCOL_MISMATCH.',
    'Connect to a workspace with `molbench setup`, then run `molbench --help`.',
    'Install the bundled Agent skill with `molbench setup skill`; see `molbench setup skill --help` for other destinations.', '',
  ].join('\n'));
  const tarball = join(outDir, 'molbench-cli-' + version + '.tgz');
  execFileSync('tar', ['-czf', tarball, '--owner=0', '--group=0', '-C', outDir, 'package']);
  rmSync(staging, { recursive: true });
  return { tarball, version, commit, protocol: PROTOCOL_FINGERPRINT };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outIndex = process.argv.indexOf('--out');
  const built = await buildCli(outIndex > 0 ? { outDir: resolve(process.argv[outIndex + 1]) } : {});
  if (!existsSync(built.tarball)) throw new Error('CLI tarball was not written: ' + built.tarball);
  console.log(`Built ${built.tarball}\nversion ${built.version} (${built.commit}), protocol ${built.protocol}`);
}

