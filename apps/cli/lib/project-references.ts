import { constants } from 'node:fs';
import { access, readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { collectReferenceReadPackage, referenceLocatorFor, type ReferenceEdge, type ReferenceReader } from '@molbench/core';
import { normalizeRelPath, validateBinding, validateCommand, type LibraryRoot } from '@molbench/protocol';
import type { OperationName } from '@molbench/protocol/operations';
import type { ReferencePosition } from '@molbench/protocol/schema';
import { baseRevisionFor, documentBaseState, readList, type BridgeClient, type PublishedState } from './bridge.ts';
import { cliEnvironment, requireCliEnvironment } from './environment.ts';
import { CliError, EXIT } from './errors.ts';
import { readCliRootMarker } from './files.ts';
import type { ExecuteOptions } from './execute.ts';

type LocalRoot = { root: LibraryRoot; path: string };
const ioCode = (error: unknown) => error instanceof Error && 'code' in error ? error.code : undefined;
const cannotAccess = (error: unknown) => ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'EISDIR'].includes(String(ioCode(error)));

function locate(path: string, roots: LocalRoot[], authorized?: (root: LibraryRoot) => boolean): ReferencePosition | undefined {
  for (const { root, path: mount } of roots) {
    const rel = relative(mount, path);
    if (rel && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep) && (!authorized || authorized(root))) {
      return { rootId: root.rootId, path: normalizeRelPath(rel.split(sep).join('/')), rootLabel: root.label };
    }
  }
}

export function openedReferenceEdges(document: PublishedState['workspace']['openedDocuments'][number]) {
  return readList(document.referenceEdges, 'referenceEdges') as ReferenceEdge[];
}

/** Pin the command to the exact summary read before doing any viewport file IO. */
export async function prepareProjectReferenceCommand(name: OperationName, params: Record<string, unknown>, state: PublishedState, client: BridgeClient,
  { cwd, env }: ExecuteOptions) {
  const document = state.workspace.openedDocuments.find(doc => doc.documentKey === params.documentKey);
  if (!document || document.kind !== 'project') return;
  const binding = document.binding && validateBinding(document.binding);
  const path = params.path;
  delete params.path;
  if (params.referenceReadPackage !== undefined) throw new CliError('CLI_UNKNOWN_FIELD', { params: { operation: name, field: 'referenceReadPackage' } });
  if (path !== undefined && params.target !== undefined) {
    throw new CliError('CLI_INVALID_VALUE', { params: { field: 'path', expected: 'one of --path or --target, not both' } });
  }
  if (!binding || binding.owner !== 'cli') return;
  const id = requireCliEnvironment(binding.cliEnvironment, cliEnvironment({ env }));
  const roots = readList(state.roots, 'roots') as LibraryRoot[];
  const mounts = roots.flatMap(root => root.mounts.filter(mount => mount.cliEnvironment.id === id).map(({ path }) => ({ root, path })))
    .sort((a, b) => b.path.length - a.path.length);
  params.baseState ??= documentBaseState(state, document.documentKey);
  params.baseRevision = baseRevisionFor(state, { operation: name, ...params });
  const mounted = new Map(mounts.map(mount => [mount.root.rootId, mount]));
  const mountChecks = new Map<string, { path: string } | { reason: string }>();
  const checkMount = (rootId: string) => {
    const known = mountChecks.get(rootId);
    if (known) return known;
    const mount = mounted.get(rootId);
    let result: { path: string } | { reason: string };
    if (!mount) result = { reason: roots.some(root => root.rootId === rootId) ? 'root-not-authorized' : 'root-not-attached' };
    else if (mount.root.ephemeral) result = { reason: 'root-ephemeral' };
    else {
      try { result = readCliRootMarker(mount.path).rootId === rootId ? { path: mount.path } : { reason: 'root-marker-mismatch' }; }
      catch (error) {
        if (!cannotAccess(error) && ioCode(error) !== 'ROOT_MARKER_INVALID') throw error;
        result = { reason: ['EACCES', 'EPERM'].includes(String(ioCode(error))) ? 'root-not-authorized' : 'root-marker-mismatch' };
      }
    }
    mountChecks.set(rootId, result);
    return result;
  };
  const authorized = (root: LibraryRoot) => 'path' in checkMount(root.rootId);
  const holder = locate(binding.cliPath, mounts, authorized);
  const read: ReferenceReader = async location => {
    const mount = checkMount(location.rootId);
    if ('reason' in mount) return { status: 'inaccessible', reason: mount.reason };
    const path = join(mount.path, location.path);
    try { return { bytes: await readFile(path) }; }
    catch (error) {
      if (!cannotAccess(error)) throw error;
      if (ioCode(error) === 'ENOENT') {
        try { await access(dirname(path), constants.R_OK | constants.X_OK); }
        catch (parentError) {
          if (!cannotAccess(parentError)) throw parentError;
          return { status: 'inaccessible', reason: 'parent-not-accessible' };
        }
        return { status: 'missing', reason: 'file-not-found' };
      }
      return { status: 'inaccessible', reason: ioCode(error) === 'EISDIR' ? 'not-a-file' : 'path-not-accessible' };
    }
  };
  const identify = async (location: ReferencePosition) => {
    const mount = checkMount(location.rootId);
    if ('reason' in mount) return;
    const path = join(mount.path, location.path);
    try { return await realpath(path); }
    catch (error) { if (!cannotAccess(error)) throw error; return path; }
  };
  const edges = openedReferenceEdges(document);
  let proposed: ReferenceEdge | undefined;
  if (name === 'previewAddProjectReference' || name === 'previewRelocateProjectReference') {
    if (path !== undefined) {
      if (typeof path !== 'string' || !path) throw new CliError('CLI_INVALID_VALUE', { params: { field: 'path', expected: 'non-empty path' } });
      const absolute = resolve(cwd ?? process.cwd(), path);
      const target = locate(absolute, mounts.filter(mount => mount.root.rootId === holder?.rootId))
        ?? locate(absolute, mounts, authorized) ?? locate(absolute, mounts);
      if (!target) throw new CliError('REFERENCE_FILE_INACCESSIBLE', { params: { reason: 'target-outside-mounted-roots' } });
      params.target = target;
    }
    const command = validateCommand({ operation: name, ...params });
    if (!command.target) throw new CliError('CLI_REQUIRED_FIELD', { params: { operation: name, field: 'path or --target' } });
    const targetRoot = roots.find(root => root.rootId === command.target?.rootId);
    if (targetRoot?.ephemeral) throw new CliError('REFERENCE_EPHEMERAL_ROOT', { exitCode: EXIT.command });
    const targetMount = checkMount(command.target.rootId);
    if ('reason' in targetMount) throw new CliError('REFERENCE_FILE_INACCESSIBLE', { params: { reason: targetMount.reason }, exitCode: EXIT.command });
    params.target = { ...command.target, rootLabel: targetRoot?.label };
    const old = edges.find(edge => edge.sourceId === command.sourceId), kind = name === 'previewAddProjectReference' ? command.kind : old?.reference.kind;
    if (kind === 'PROJECT_TARGET' || kind === 'MOLECULE_ROOT') {
      proposed = { sourceId: old?.sourceId ?? -1, reference: { ...referenceLocatorFor(holder, command.target), kind } };
    }
  }
  params.referenceReadPackage = await collectReferenceReadPackage({ holder, identify, read, hints: query => client.referenceHints(query) }, binding.bindingId, edges, proposed);
}
