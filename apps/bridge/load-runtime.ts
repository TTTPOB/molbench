import { createRequire } from 'node:module';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
const workspace = new URL('../../', import.meta.url);
const require = createRequire(new URL('package.json', workspace));
export type SessionRuntime = typeof import('./session-runtime.ts');
let loading: Promise<SessionRuntime> | undefined;
// Bundle the existing workspace modules rather than maintaining a second Node implementation.
export async function bundleRuntime() {
  const { build }: typeof import('esbuild') = require('esbuild');
  const directory = new URL('node_modules/.cache/molbench/', workspace);
  await mkdir(directory, { recursive: true });
  const output = new URL('session-' + randomUUID() + '.mjs', directory);
  const result = await build({ entryPoints: [fileURLToPath(new URL('./session-runtime.ts', import.meta.url))],
    outfile: fileURLToPath(output), bundle: true, platform: 'node', format: 'esm', target: 'node22',
    nodePaths: [fileURLToPath(new URL('node_modules/', workspace))], write: false, packages: 'bundle', external: ['@hpcc-js/wasm-zstd'],
    banner: { js: "import { createRequire as __nodeRequire } from 'node:module'; const require = __nodeRequire(import.meta.url);" } });
  await writeFile(output, result.outputFiles[0].contents);
  return output;
}

export function loadRuntime() {
  return loading ||= (async () => {
    const output = await bundleRuntime();
    try {
      // Own compiled artifact of ./session-runtime.ts, same build.
      const runtime = await import(pathToFileURL(fileURLToPath(output)).href) as typeof import('./session-runtime.ts');
      await runtime.initializeCompression();
      return runtime;
    } finally { await unlink(output); }
  })();
}
