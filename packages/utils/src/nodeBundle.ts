import { createRequire } from 'node:module';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
const workspace = new URL('../../../', import.meta.url);
const require = createRequire(new URL('package.json', workspace));
// Bundle the existing workspace modules rather than maintaining a second Node implementation.
export async function bundleNodeEntry(entry: URL, options: { external?: string[]; ignoreCss?: boolean } = {}) {
  const { build }: typeof import('esbuild') = require('esbuild');
  const directory = new URL('node_modules/.cache/molbench/', workspace);
  await mkdir(directory, { recursive: true });
  const output = new URL('runtime-' + randomUUID() + '.mjs', directory);
  const result = await build({ entryPoints: [fileURLToPath(entry)],
    outfile: fileURLToPath(output), bundle: true, platform: 'node', format: 'esm', target: 'node22',
    nodePaths: [fileURLToPath(new URL('node_modules/', workspace))], write: false, packages: 'bundle', external: options.external,
    loader: options.ignoreCss ? { '.css': 'empty' } : undefined,
    banner: { js: "import { createRequire as __nodeRequire } from 'node:module'; const require = __nodeRequire(import.meta.url);" } });
  await writeFile(output, result.outputFiles[0].contents);
  return output;
}

export async function importBundle<T>(output: URL): Promise<T> {
  try {
    return await import(output.href) as T;
  } finally { await unlink(output); }
}
