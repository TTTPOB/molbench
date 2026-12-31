import type { PublishedState } from './bridge.ts';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { activeDocumentKey, validateDocumentKey } from './bridge.ts';

const STORE = join('.agent-work', 'molbench', 'current-document.json');

/** Find the MolBench checkout, not an unrelated enclosing Git repository. */
function repoRoot(cwd: string) {
  let directory = resolve(cwd);
  for (;;) {
    if (existsSync(join(directory, 'packages', 'protocol', 'package.json'))
      && existsSync(join(directory, 'apps', 'cli', 'bin', 'molbench.ts'))) return directory;
    const parent = dirname(directory);
    if (parent === directory) return resolve(cwd);
    directory = parent;
  }
}

export type DocumentTarget = { bridge: string; sessionId: string };
const storePath = (cwd: string, target: DocumentTarget) => join(repoRoot(cwd), dirname(STORE), createHash('sha256').update(JSON.stringify([target.bridge, target.sessionId])).digest('hex') + '.json');

/** Document recorded by `molbench use`, or null. */
export function readStoredDocument(cwd: string, target: DocumentTarget) {
  try {
    const stored = JSON.parse(readFileSync(storePath(cwd, target), 'utf8'));
    return typeof stored?.documentKey === 'string' && stored.documentKey ? stored.documentKey : null;
  } catch { return null; }
}

export function storeDocument(cwd: string, documentKey: unknown, target: DocumentTarget) {
  const path = storePath(cwd, target);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ documentKey, updatedAt: new Date().toISOString() }, null, 2) + '\n');
  return path;
}

/**
 * Resolve the addressed document: an explicit --doc wins, content-changing
 * commands need a recorded document, and read commands default to the document
 * the human is looking at.
 */
export function resolveDocument({ state, explicit, stored, needsExplicit }: { state: PublishedState; explicit?: unknown; stored?: string | null; needsExplicit: boolean }) {
  if (explicit) return { documentKey: validateDocumentKey(state, explicit), source: 'flag' };
  if (needsExplicit) {
    if (!stored) {
      return { error: { code: 'CLI_DOCUMENT_REQUIRED' as const } };
    }
    return { documentKey: validateDocumentKey(state, stored), source: 'store' };
  }
  return { documentKey: activeDocumentKey(state), source: 'active' };
}
