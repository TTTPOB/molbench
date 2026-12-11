import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const toolsBin = join(projectRoot, '.tools/mars/bin');

export function withToolsPath(env = process.env) {
  if (!existsSync(join(toolsBin, 'mars'))) return { ...env };
  return { ...env, PATH: [toolsBin, env.PATH].filter(Boolean).join(delimiter) };
}
