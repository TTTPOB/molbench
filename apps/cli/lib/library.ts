import { access, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { resolveConnection } from '@molbench/config';
import { isNativeArchiveName } from '@molbench/core/document/projectArchive';
import { t } from '@molbench/i18n/runtime';
import { toInsdc } from '@molbench/utils/coordinates';
import { bridgePath, requireSessionId } from '@molbench/protocol';
import { commandError, requestBridge } from './bridge.ts';
import { cliEnvironment } from './environment.ts';
import { CliError, EXIT } from './errors.ts';
import type { ExecuteOptions } from './execute.ts';
import { splitArgv } from './args.ts';

import { ROOT_MARKER_FILE, mountRootIdentity, newRootId, newRootMarker, parseRootMarker, replacementRootMarker, serializeRootMarker, normalizeRelPath } from '@molbench/protocol';
import type { LibraryRoot, ManifestEntry, ManifestReply, RootConflict, RootCoverage, RootIdentityReply, RootMarker, LibrarySearchResult } from '@molbench/protocol';

const reason = (error: unknown) => error instanceof Error && 'code' in error ? String(error.code) : 'CLI_FILE_UNREADABLE';
const invalid = (field: string, expected: string): never => { throw new CliError('CLI_INVALID_VALUE', { params: { field, expected } }); };

function selectRoot(roots: LibraryRoot[], selector: string): LibraryRoot {
  const byId = roots.find(root => root.rootId === selector);
  if (byId) return byId;
  const matches = roots.filter(root => root.label === selector);
  if (matches.length !== 1) throw new CliError('CLI_LIBRARY_ROOT_SELECTION', { params: { selector, matches: matches.map(root => root.rootId) } });
  return matches[0];
}

function localMount(root: LibraryRoot, options: ExecuteOptions) {
  const environment = cliEnvironment({ env: options.env });
  return environment.id === null ? undefined : root.mounts.find(mount => mount.cliEnvironment.id === environment.id);
}

/** A failed subtree is partial: never tell the bridge that unseen files were deleted. */
async function walk(path: string) {
  const entries: ManifestEntry[] = [];
  const errors: { relPath: string; code: string }[] = [];
  async function visit(relPath: string) {
    let children;
    try { children = await readdir(join(path, relPath), { withFileTypes: true }); }
    catch (error) { errors.push({ relPath, code: reason(error) }); return; }
    for (const child of children) {
      if (child.name.startsWith('.')) continue;
      const relative = relPath ? relPath + '/' + child.name : child.name;
      if (child.isDirectory()) await visit(relative);
      else if (child.isFile() && isNativeArchiveName(child.name)) {
        try { const info = await stat(join(path, relative)); entries.push({ relPath: normalizeRelPath(relative), size: info.size, mtimeMs: info.mtimeMs }); }
        catch (error) { errors.push({ relPath: relative, code: reason(error) }); }
      }
    }
  }
  await visit('');
  return { entries, errors };
}

/** CLI filesystem IO stays here; the bridge receives manifests and bytes, never reads paths. */
export async function libraryCommand(command: 'root' | 'index', argv: string[], options: ExecuteOptions, progress: (text: string) => unknown) {
  const { raw, positionals } = splitArgv(argv);
  for (const key of raw.keys()) if (command !== 'root' || positionals[0] !== 'add' || !['label', 'copy', 'replace-marker'].includes(key)) invalid(key, 'molbench root --help');
  const connection = resolveConnection({ cwd: options.cwd, env: options.env, bridge: options.bridge, session: options.session });
  if (!connection.sessionId) throw new CliError('CLI_SESSION_REQUIRED');
  const sessionId = requireSessionId(connection.sessionId);
  async function request<Reply>(route: string, rootId?: string, body?: unknown, rawBody?: Uint8Array, query = ''): Promise<Reply> {
    const { status, payload } = await requestBridge<Reply>(connection.bridge, bridgePath(route, { sessionId, ...(rootId ? { rootId } : {}) }) + query,
      { method: body !== undefined || rawBody !== undefined ? 'POST' : 'GET', body, rawBody, fetch: options.fetch });
    if (status < 200 || status >= 300 || payload === null) throw commandError(payload, status);
    return payload;
  }
  type RootsReply = { roots: LibraryRoot[]; coverage: RootCoverage[] };
  if (command === 'root') {
    const [action, target, ...extra] = positionals;
    if (extra.length) invalid('root', 'molbench root --help');
    if (action === 'add' && target) {
      const path = resolve(options.cwd ?? process.cwd(), target);
      const directory = await stat(path, { bigint: true });
      if (!directory.isDirectory()) invalid('path', 'directory');
      const label = raw.get('label') ?? basename(path);
      if (typeof label !== 'string' || !label.trim()) return invalid('label', 'string');
      const choice = raw.get('copy');
      if (choice !== undefined && choice !== 'replace' && choice !== 'keep' && choice !== 'temporary') return invalid('copy', 'replace | keep | temporary');
      const replaceMarker = raw.get('replace-marker');
      if (replaceMarker !== undefined && replaceMarker !== true) return invalid('replace-marker', '--replace-marker');
      const environment = cliEnvironment({ env: options.env });
      const markerPath = join(path, ROOT_MARKER_FILE);
      const readOnly = (cause: unknown) => ['EACCES', 'EPERM', 'EROFS'].includes(reason(cause));
      async function readText() {
        try { return await readFile(markerPath, 'utf8'); }
        catch (error) { if (reason(error) === 'ENOENT') return null; throw error; }
      }
      async function read() {
        const text = await readText();
        return text === null ? null : parseRootMarker(text);
      }
      async function write(marker: RootMarker, create = false) {
        const data = serializeRootMarker(marker);
        try {
          if (create) await writeFile(markerPath, data, { flag: 'wx' });
          else {
            // Other viewports must never read a truncated marker while discovering its root ID.
            const staged = markerPath + '.' + marker.token + '.tmp';
            try { await writeFile(staged, data, { flag: 'wx' }); await rename(staged, markerPath); }
            finally { await rm(staged, { force: true }); }
          }
        } catch (error) {
          if (create && reason(error) === 'EEXIST') return read();
          if (readOnly(error) || ['ENOSPC', 'EDQUOT', 'EIO'].includes(reason(error))) return null;
          throw error;
        }
        const written = await read();
        return written?.rootId === marker.rootId && written.token === marker.token ? written : null;
      }
      const text = await readText();
      let initial: RootMarker | null = null;
      let replacement: RootMarker | undefined;
      if (text === null) initial = await write(newRootMarker(), true);
      else {
        try { initial = parseRootMarker(text); }
        catch (cause) {
          if (reason(cause) !== 'ROOT_MARKER_INVALID') throw cause;
          if (!replaceMarker) throw new CliError('ROOT_MARKER_INVALID', { params: { option: '--replace-marker' }, exitCode: EXIT.command });
          initial = replacement = replacementRootMarker(text);
        }
      }
      let conflict: RootConflict | undefined;
      let marker: RootMarker | null = null;
      if (initial) {
        let writable = true;
        try { await access(path, constants.W_OK); await access(markerPath, constants.W_OK); }
        catch (error) { if (!readOnly(error)) throw error; writable = false; }
        if (replacement && !writable) throw new CliError('ROOT_MARKER_INVALID', { exitCode: EXIT.command });
        marker = await mountRootIdentity({ read, write, label, writable, replacement,
          location: async () => ({ kind: 'cli', environment: environment.id ?? environment.label, path, directory: directory.dev + ':' + directory.ino }),
          request: (rootId, body) => request<RootIdentityReply>('rootIdentity', rootId, body),
          choose: async value => { conflict = value; return writable ? choice : 'temporary'; },
        });
      }
      const previous = (await request<RootsReply>('roots')).roots.find(root => root.mounts.some(mount => mount.path === path && mount.cliEnvironment.id === environment.id));
      const rootId = marker?.rootId ?? (previous?.ephemeral ? previous.rootId : newRootId());
      const mounted = await request<RootsReply>('roots', undefined, { rootId, label, ephemeral: !marker, mount: { cliEnvironment: environment, path }, replaceRootId: previous?.rootId });
      if (marker && initial && marker.rootId !== initial.rootId) return libraryCommand('index', [rootId], options, progress);
      return { ...mounted, ...(conflict && !marker ? { conflict } : {}) };
    }
    if (action === 'list' && !target) return request<RootsReply>('roots');
    if (action === 'remove' && target) {
      const { roots } = await request<RootsReply>('roots');
      await request('rootRemove', selectRoot(roots, target).rootId, {});
      return request<RootsReply>('roots');
    }
    return invalid('root', 'molbench root --help');
  }
  if (positionals.length > 1) invalid('index', 'molbench index [rootId|label]');
  const { roots } = await request<RootsReply>('roots');
  const selected = positionals.length ? [selectRoot(roots, positionals[0])] : roots;
  const scans: { rootId: string; mode: 'full' | 'partial'; errors: { relPath: string; code: string }[] }[] = [];
  for (const root of selected) {
    if (root.ephemeral) continue;
    const mount = localMount(root, options);
    if (!mount) {
      progress(t('collab:cliLibrary.noMount', { label: root.label, rootId: root.rootId }));
      scans.push({ rootId: root.rootId, mode: 'partial', errors: [{ relPath: '', code: 'CLI_LIBRARY_NO_LOCAL_MOUNT' }] });
      continue;
    }
    progress(t('collab:cliLibrary.scanning', { label: root.label, path: mount.path }));
    const scan = await walk(mount.path);
    const mode = scan.errors.length ? 'partial' : 'full';
    scans.push({ rootId: root.rootId, mode, errors: scan.errors });
    const manifest = await request<ManifestReply>('rootManifest', root.rootId, { mode, entries: scan.entries });
    let completed = 0;
    for (const relPath of manifest.needed) {
      const entry = scan.entries.find(value => value.relPath === relPath);
      if (!entry) throw new CliError('CLI_BRIDGE_PAYLOAD', { params: { field: 'needed', expected: 'manifest path' } });
      let bytes;
      try { bytes = await readFile(join(mount.path, relPath)); }
      catch (error) { scan.errors.push({ relPath, code: reason(error) }); continue; }
      const query = '?' + new URLSearchParams({ path: relPath, size: String(entry.size), mtimeMs: String(entry.mtimeMs) });
      await request('rootFile', root.rootId, undefined, bytes, query);
      progress(t('collab:cliLibrary.uploaded', { label: root.label, relPath, completed: ++completed, total: manifest.needed.length }));
    }
  }
  return { ...await request<RootsReply>('roots'), scans };
}

/** Rewrite only argv sugar. Registry binding, execution and validation remain shared. */
export function searchAlias(argv: string[]) {
  const args: string[] = [];
  let query: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--motif') { args.push('--mode=motif'); continue; }
    if (token === '--roots') {
      const roots: string[] = [];
      while (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) roots.push(argv[++i]);
      if (!roots.length) invalid('roots', 'root IDs');
      args.push('--roots=' + JSON.stringify(roots.flatMap(root => root.split(','))));
      continue;
    }
    if (token.startsWith('--')) {
      args.push(token);
      if (!token.includes('=') && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') && token !== '--help') args.push(argv[++i]);
    } else if (query === undefined) query = token;
    else invalid('query', 'one quoted query');
  }
  if (query !== undefined) args.push('--query=' + query);
  return args;
}

export function formatCoverage(coverage: RootCoverage[]) {
  return coverage.flatMap(root => [
    t('collab:cliLibrary.coverage', { label: root.label, rootId: root.rootId, status: t('collab:cliLibrary.status.' + root.status), indexed: root.indexed, total: root.total }),
    ...(root.ephemeral ? [t('collab:cliLibrary.ephemeral')] : []),
    ...(root.lastCompleteWalkAt ? [t('collab:cliLibrary.lastWalk', { at: root.lastCompleteWalkAt })] : []),
    ...root.failed.map(file => t('collab:cliLibrary.failed', file)),
    ...root.skippedLong.map(record => t('collab:cliLibrary.skippedLong', record)),
  ]).join('\n');
}

export function formatLibrary(value: unknown): string {
  const result = value as { roots?: LibraryRoot[]; coverage: RootCoverage[]; scans?: { rootId: string; errors: { relPath: string; code: string }[] }[]; files?: LibrarySearchResult['files']; truncated?: boolean; conflict?: RootConflict };
  const lines: string[] = [];
  if (result.conflict) {
    const { other, suggestion } = result.conflict;
    lines.push(t('collab:library.roots.copyDetails', { name: other.label, at: new Date(other.firstSeenAt).toLocaleString() }));
    if (suggestion) lines.push(t(suggestion === 'replace' ? 'collab:library.roots.addNewIdentity' : 'collab:library.roots.keepIdentity'));
    lines.push(t('collab:cliLibrary.copyChoices'));
  }
  if (!result.coverage.length) lines.push(t('collab:cliLibrary.noRoots'));
  for (const root of result.roots ?? []) {
    lines.push(root.label + ' [' + root.rootId + ']');
    for (const mount of root.mounts) lines.push('  ' + mount.cliEnvironment.label + ': ' + mount.path);
  }
  const rootLabels = new Map(result.coverage.map(root => [root.rootId, root.label]));
  for (const file of result.files ?? []) {
    lines.push(rootLabels.get(file.rootId) + '/' + file.relPath + ' (' + file.hitCount + ')');
    for (const record of file.records) {
      const name = record.recordIndex === null && record.hits.some(hit => hit.kind === 'oligo')
        ? t('collab:cliLibrary.unattachedOligos') : record.name || basename(file.relPath);
      lines.push('  ' + name + (record.recordIndex === null ? '' : ' [' + record.recordIndex + ']') + ' (' + record.hitCount + ')');
      for (const hit of record.hits) {
        let position = '';
        if (hit.location?.parts.length) {
          // File-level oligo groups have no record length; their hits are linear oligo coordinates.
          const length = record.recordIndex === null
            ? Math.max(...hit.location.parts.map(part => part.span?.end ?? part.boundary?.position ?? 0)) : record.length;
          position = ' ' + toInsdc(hit.location, { length, circular: record.circular }, { unknownAsForward: true });
        }
        lines.push('    ' + t('collab:library.search.source.' + hit.source) + (hit.name ? ': ' + hit.name : '') + position + (hit.strand ? ' strand=' + hit.strand : '') + (hit.mismatches !== undefined ? ' mismatches=' + hit.mismatches : ''));
      }
    }
  }
  if (result.truncated) lines.push(t('collab:cliLibrary.truncated'));
  for (const scan of result.scans ?? []) for (const error of scan.errors) lines.push(t('collab:cliLibrary.walkError', { rootId: scan.rootId, ...error }));
  lines.push(formatCoverage(result.coverage));
  return lines.join('\n');
}
