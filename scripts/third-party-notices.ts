// Shared license-notice logic used by scripts/build-cli.ts (CLI bundle notices) and
// scripts/generate-third-party-notices.ts (repository-root THIRD_PARTY_NOTICES.txt), so both
// runtime notices come from one implementation instead of parallel copies.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hasVerifiedLicenseText, TEXT as VERIFIED_LICENSE_TEXTS } from './verified-license-texts.ts';

export type PackageManifest = { name: string; version: string; license?: string; dependencies?: Record<string, string> };

export type ResolvedPackage = { manifest: PackageManifest; directory: string };

/** Private workspace roots (@molbench/* scoped and the private `molbench`/`molbench-cli` runtimes)
 *  are redistributed as part of this repository, not as third-party code. */
export const isPrivateRoot = (name: string): boolean => name.startsWith('@molbench/') || name === 'molbench' || name === 'molbench-cli';

/** A LICENSE-looking file at a package root: LICENSE, LICENSE.txt, LICENSE-MIT.txt, COPYING, ...
 *  (the observed npm convention is LICENSE, MIT-LICENSE.txt, COPYING; the -MIT suffix and
 *  .txt variations come from jsesc and common upstream practice). */
const LICENSE_FILE = /^(licen[cs]e|copying)([.-].*)?$/i;

/** Workflow NOTICE attachments: NOTICE, NOTICE.txt, NOTICE.md appended after the main license text
 *  (Apache-2.0 and similar licenses expect any NOTICE files to travel with the package). */
const NOTICE_FILE = /^NOTICE(\.(txt|md))?$/i;

function readManifest(directory: string): PackageManifest {
  return JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as PackageManifest;
}

/** Resolves one dependency name the way Node does: closest node_modules first, then up the tree.
 *  Workspace junctions are never installed dependencies; callers treat them as walk entry points. */
export function resolveDependency(from: string, name: string): string | undefined {
  if (isPrivateRoot(name)) return undefined;
  let directory = from;
  while (true) {
    const candidate = join(directory, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    const parent = dirname(directory);
    if (parent === directory) return undefined;
    directory = parent;
  }
}

/** The production dependency closure of the given package.json paths: every production dependency
 *  reachable from them, including nested version copies Yarn leaves inside a package's own
 *  node_modules. devDependencies, peerDependencies and private workspace roots are never traversed;
 *  the caller supplies workspace roots as walk entry points. Missing installations fail loudly
 *  instead of silently shrinking the closure. A missing workspace package.json throws instead of
 *  being silently skipped. */
export function productionDependencyClosure(manifestPaths: string[]): ResolvedPackage[] {
  const found = new Map<string, ResolvedPackage>();
  const queue = [...manifestPaths];
  while (queue.length) {
    const manifestPath = queue.pop() ?? '';
    const directory = dirname(manifestPath);
    if (found.has(directory)) continue;
    if (!existsSync(manifestPath)) throw new Error('Required workspace package.json is missing: ' + manifestPath);
    const manifest = readManifest(directory);
    if (!manifest.name || !manifest.version) throw new Error('Workspace package.json is invalid at ' + directory);
    found.set(directory, { manifest, directory });
    for (const dependency of Object.keys(manifest.dependencies ?? {})) {
      if (isPrivateRoot(dependency)) continue;
      const resolved = resolveDependency(directory, dependency);
      if (!resolved) throw new Error('Dependency ' + dependency + ' of ' + manifest.name + ' is not installed at ' + directory);
      queue.push(join(resolved, 'package.json'));
    }
  }
  return [...found.values()].sort((a, b) => a.manifest.name.localeCompare(b.manifest.name)
    || a.manifest.version.localeCompare(b.manifest.version));
}

/** Reads the main license body of a package directory plus its optional NOTICE attachments.
 *  Returns undefined when no LICENSE-looking file exists; a bare manifest.license SPDX string is
 *  NEVER a valid substitute. Verified upstream texts cover only the name@version keys in
 *  VERIFIED_LICENSE_TEXTS. */
export function licenseSection(manifest: PackageManifest, directory: string): string {
  const entries = readdirSync(directory).sort();
  const licenseFile = entries.find(name => LICENSE_FILE.test(name));
  const noticeFiles = entries.filter(name => NOTICE_FILE.test(name) && name !== licenseFile);
  let body: string | undefined;
  if (licenseFile) {
    const raw = readFileSync(join(directory, licenseFile), 'utf8').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
    if (raw) body = raw;
  }
  if (!body) {
    const key = manifest.name + '@' + manifest.version;
    if (hasVerifiedLicenseText(manifest.name, manifest.version)) body = VERIFIED_LICENSE_TEXTS[key as keyof typeof VERIFIED_LICENSE_TEXTS];
    else throw new Error('License missing or unverified for ' + key + ' (' + directory + '); no LICENSE file found and the name@version is not listed in scripts/verified-license-texts.ts');
  }
  if (noticeFiles.length) {
    body += '\n\n' + noticeFiles.map(name => readFileSync(join(directory, name), 'utf8').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim()).join('\n\n');
  }
  return manifest.name + '@' + manifest.version + '\n' + '-'.repeat(60) + '\n' + body;
}

export const NOTICE_FOOTER = 'License notices in THIRD_PARTY_NOTICES.txt describe the software redistributed with MolBench; this repository itself remains MIT-licensed per the root LICENSE.';

/** Licenses of every package ending up in esbuild metafile inputs. Input paths are repo-relative;
 *  each directory is resolved from the repository-local npm root so nested version copies and
 *  scoped packages are all captured. A missing package directory fails loudly. */
export function bundledLicenseText(root: string, inputs: Iterable<string>): string {
  const sections = new Map<string, string>();
  for (const input of inputs) {
    const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
    if (!match) continue;
    const directory = resolve(root, match[1]);
    sections.set(directory, licenseSection(readManifest(directory), directory));
  }
  const bodies = [...sections.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, section]) => section);
  return 'Third-party software bundled in bin/molbench.mjs\n\n' + bodies.join('\n\n\n') + '\n';
}
