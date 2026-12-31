import { closeSync, fchmodSync, fsyncSync, lstatSync, openSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isNativeArchiveName, parseProjectArchive } from '@molbench/core/document/projectArchive';
import { randomUUID } from 'node:crypto';
import { cliEnvironment, requireCliEnvironment } from './environment.ts';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { CliError, EXIT, systemCode } from './errors.ts';
import { normalizeRelPath, parseRootMarker, ROOT_MARKER_FILE, sameFileDiskState, validateBinding } from '@molbench/protocol';

import type { Stats } from 'node:fs';
import type { OperationName } from '@molbench/protocol/operations';
import { readRecord, readList, readText, type BridgeClient, type PublishedState } from './bridge.ts';

type BoundDocument = PublishedState['workspace']['openedDocuments'][number];
type SaveDestination = { kind: 'save'; path: string; force: boolean };
type ExportDestination = { kind: 'export'; path: string; force: boolean; format: string };


const FORMATS = ['native', 'genbank', 'fasta', 'primers', 'svg'];
const fileDiskState = ({ mtimeMs, size }: Pick<Stats, 'mtimeMs' | 'size'>) => ({ mtimeMs, size });

function readNativeFile(operation: string, input: unknown, cwd: string) {
  if (typeof input !== 'string' || !input) throw new CliError('CLI_REQUIRED_FIELD', { params: { operation, field: 'path' } });
  const path = resolve(cwd, input);
  if (!isNativeArchiveName(path)) throw new CliError('CLI_NATIVE_FILE_REQUIRED', { params: { path } });
  let bytes, diskState;
  try { bytes = readFileSync(path); diskState = fileDiskState(statSync(path)); }
  catch (cause) { if (!(cause instanceof Error)) throw cause; throw new CliError('CLI_FILE_UNREADABLE', { params: { path, reason: systemCode(cause) } }); }
  return { path, bytes, diskState };
}

export async function inspectFile(input: unknown, cwd = process.cwd()) {
  const { path, bytes } = readNativeFile('inspect-file', input, cwd);
  const kind = /\.mbmol$/i.test(path) ? 'molecule' : 'project';
  const { project } = await parseProjectArchive(bytes, { kind, lazy: true });
  if (kind === 'molecule') return { kind } as const;
  return { kind: 'project', projectDetails: { name: project.name ?? null, description: project.strategy.description ?? '' } } as const;
}

export function readCliRootMarker(directory: string) {
  return parseRootMarker(readFileSync(join(directory, ROOT_MARKER_FILE), 'utf8'));
}

function locateCliFile(path: string) {
  for (let directory = dirname(path); ; directory = dirname(directory)) {
    try {
      const { rootId } = readCliRootMarker(directory);
      return { rootId, relPath: normalizeRelPath(relative(directory, path)) };
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? error.code : undefined;
      // An unusable nearest marker must not resolve to a different root farther up.
      if (code === 'ROOT_MARKER_INVALID' || code === 'ROOT_PATH_INVALID' || code === 'EACCES' || code === 'EPERM' || code === 'EISDIR') return;
      if (code !== 'ENOENT') throw error;
    }
    if (directory === dirname(directory)) return;
  }
}

function readUpload(path: string, field: 'path' | 'filePaths') {
  try { return { name: basename(path), contentBase64: readFileSync(path).toString('base64') }; }
  catch (cause) { throw new CliError('CLI_FILE_UNREADABLE', { params: { field, path, reason: systemCode(cause) } }); }
}

export type FileCommandContext = { cwd: string; env?: NodeJS.ProcessEnv };

/** Bind local input/output paths without teaching the browser about CLI filesystem IO. */
export function prepareFileCommand(name: OperationName, params: Record<string, unknown>, { cwd, env }: FileCommandContext): SaveDestination | ExportDestination | null {
  if (name === 'previewVerificationImport') {
    const { filePaths, files } = params;
    if (filePaths === undefined && files === undefined) throw new CliError('CLI_REQUIRED_FIELD', { params: { operation: name, field: 'filePaths', alternative: 'files' } });
    if (filePaths !== undefined) {
      if (files !== undefined) throw new CliError('CLI_INVALID_VALUE', { params: { field: 'filePaths', expected: 'local paths without --files' } });
      if (!Array.isArray(filePaths) || !filePaths.length || !filePaths.every(path => typeof path === 'string' && path.length)) {
        throw new CliError('CLI_INVALID_VALUE', { params: { field: 'filePaths', expected: 'a non-empty array of file paths' } });
      }
      params.files = filePaths.map(file => readUpload(resolve(cwd, file), 'filePaths'));
      delete params.filePaths;
    }
  }
  if (name === 'open') {
    if (params.file !== undefined) throw new CliError('CLI_UNKNOWN_FIELD', { params: { operation: name, field: 'file', allowed: ['path'] } });
    const { path, bytes, diskState } = readNativeFile(name, params.path, cwd);
    const rootLocation = locateCliFile(path);
    delete params.path; params.file = { name: basename(path), path, contentBase64: bytes.toString('base64'), diskState, cliEnvironment: cliEnvironment({ env }), ...(rootLocation && { rootLocation }) };
  }
  if (name !== 'save' && name !== 'export' && name !== 'convert') return null;
  if (params.force !== undefined && typeof params.force !== 'boolean') throw new CliError('CLI_INVALID_VALUE', { params: { field: 'force', expected: 'boolean' } });
  const force = params.force === true;
  delete params.force;
  if (name === 'save') {
    if (params.path === undefined) {
      if (force) throw new CliError('CLI_SAVE_FORCE_REQUIRES_PATH');
      return null;
    }
    if (typeof params.path !== 'string' || !params.path) throw new CliError('CLI_INVALID_VALUE', { params: { field: 'path', expected: 'non-empty path' } });
    if (params.saveAs === true) throw new CliError('CLI_SAVE_PATH_CONFLICT');
    const path = resolve(cwd, params.path);
    delete params.path; params.cliPathSave = true;
    return { kind: 'save', path, force };
  }
  if (typeof params.out !== 'string' || !params.out) throw new CliError('CLI_REQUIRED_FIELD', { params: { operation: name, field: 'out' } });
  const path = resolve(cwd, params.out);
  delete params.out;
  if (name === 'convert') {
    if (typeof params.path !== 'string' || !params.path) throw new CliError('CLI_REQUIRED_FIELD', { params: { operation: name, field: 'path' } });
    if (!isNativeArchiveName(path)) throw new CliError('CLI_INVALID_VALUE', { params: { field: 'out', expected: '.mbmol or .mbproj' } });
    const input = resolve(cwd, params.path);
    if (isNativeArchiveName(input)) throw new CliError('CLI_INVALID_VALUE', { params: { field: 'path', expected: 'a non-native sequence file' } });
    params.file = readUpload(input, 'path');
    delete params.path;
    params.kind = extname(path).toLowerCase() === '.mbmol' ? 'molecule' : 'project';
    return { kind: 'export', path, force, format: 'native' };
  }
  const format = FORMATS.find(format => format === params.format);
  if (!format) throw new CliError('CLI_INVALID_VALUE', { params: { field: 'format', allowed: FORMATS } });
  return { kind: 'export', path, force, format };
}

/** Write on the CLI host, then publish the actual IO outcome to the session. */
export async function completeSave(value: unknown, client: BridgeClient, { overwriteChanged = false, env = process.env, destination }: { overwriteChanged?: boolean; env?: NodeJS.ProcessEnv; destination?: SaveDestination } = {}) {
  if (!value || typeof value !== 'object' || !('status' in value) || value.status !== 'write-required') return value;
  const source = readRecord(value), saveId = readText(source.saveId, 'save.saveId');
  const previous = source.binding === null ? null : validateBinding(source.binding);
  const bound = previous?.owner === 'cli' ? previous : null;
  const path = destination?.path ?? readText(bound?.cliPath, 'save.binding.cliPath');
  let temporary, diskState;
  let inPlace = bound, replacement: Omit<NonNullable<typeof bound>, 'diskState'> | undefined;
  try {
    const environment = cliEnvironment({ env });
    if (destination) {
      const documentKey = source.documentKey;
      const documents = (await client.state()).workspace.openedDocuments;
      const rootLocation = locateCliFile(path);
      const findBound = cliPathBindingLookup(path, environment.id);
      const other = documents.find(document => document.documentKey !== documentKey && findBound(document.binding, rootLocation));
      if (other) throw new CliError('CLI_SAVE_TARGET_BOUND', { params: { path, documentKey: other.documentKey } });
      if (!findBound(bound)) {
        const extension = extname(readText(source.name, 'save.name'));
        if (!path.toLowerCase().endsWith(extension)) throw new CliError('WORKBENCH_FILES_REQUIRED_EXTENSION', { params: { extension } });
        inPlace = null;
        replacement = { owner: 'cli', bindingId: randomUUID(), displayName: basename(path), cliPath: path, cliEnvironment: environment,
          ...(rootLocation && { rootLocation }) };
      }
    }
    if (inPlace) requireCliEnvironment(inPlace.cliEnvironment, environment);
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (!inPlace && entry && !destination?.force) throw new CliError('CLI_SAVE_EXISTS', { params: { path } });
    const writePath = entry?.isSymbolicLink() ? realpathSync(path) : path;
    const current = entry && statSync(writePath);
    if (inPlace && !overwriteChanged && (!current || !sameFileDiskState(current, inPlace.diskState))) {
      throw new CliError('CLI_FILE_CHANGED_ON_DISK', { exitCode: EXIT.command, params: { path } });
    }
    const mode = current?.mode;
    temporary = join(dirname(writePath), '.' + basename(writePath) + '.' + randomUUID() + '.tmp');
    const fd = openSync(temporary, 'wx');
    try {
      writeFileSync(fd, Buffer.from(readText(source.contentBase64, 'save.contentBase64'), 'base64'));
      if (mode !== undefined) fchmodSync(fd, mode & 0o7777);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    renameSync(temporary, writePath);
    diskState = fileDiskState(statSync(writePath));
  } catch (cause) {
    if (temporary) rmSync(temporary, { force: true });
    if (!(cause instanceof Error)) throw cause;
    const params = { path, reason: systemCode(cause) };
    const failure = cause instanceof CliError ? cause : new CliError('CLI_SAVE_WRITE_FAILED', { exitCode: EXIT.command, params });
    await client.acknowledgeSave(saveId, { ok: false, code: failure.code, params: failure.params });
    throw failure;
  }
  return client.acknowledgeSave(saveId, { ok: true, binding: { ...(replacement ?? bound), diskState } });
}

// Removed files still have an identity; resolve their existing parents and dangling links.
function exportPathIdentity(path: string): string {
  try { return realpathSync(path); }
  catch (cause) {
    if (!(cause instanceof Error) || !('code' in cause) || cause.code !== 'ENOENT') throw cause;
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (entry?.isSymbolicLink()) return exportPathIdentity(resolve(dirname(path), readlinkSync(path)));
    return join(exportPathIdentity(dirname(path)), basename(path));
  }
}

function cliPathBindingLookup(path: string, environmentId: string | null) {
  const target = exportPathIdentity(path);
  return (value: BoundDocument['binding'], rootLocation?: ReturnType<typeof locateCliFile>) => {
    // A shared root identifies collisions, not permission to reuse a foreign CLI binding.
    if (rootLocation && value?.rootLocation) {
      const location = readRecord(value.rootLocation, 'document.binding.rootLocation');
      if (location.rootId === rootLocation.rootId && location.relPath === rootLocation.relPath) return true;
    }
    if (!value || value.owner !== 'cli') return false;
    const sourceEnvironment = readRecord(value.cliEnvironment, 'document.binding.cliEnvironment');
    if (environmentId !== null && sourceEnvironment.id !== null && sourceEnvironment.id !== environmentId) return false;
    return exportPathIdentity(readText(value.cliPath, 'document.binding.cliPath')) === target;
  };
}

/** An export copy must never overwrite an opened document's CLI binding. */
export function writeExportFile(value: unknown, destination: ExportDestination, documents: readonly BoundDocument[], { env = process.env }: { env?: NodeJS.ProcessEnv } = {}) {
  if (!value || typeof value !== 'object' || !('contentBase64' in value) || typeof value.contentBase64 !== 'string') throw new CliError('CLI_EXPORT_PAYLOAD');
  const file = readRecord(value);
  const omissions = file.omissions == null ? file.omissions : readList(file.omissions, 'export.omissions');
  const bytes = Buffer.from(value.contentBase64, 'base64');
  try {
    const rootLocation = locateCliFile(destination.path);
    const findBound = cliPathBindingLookup(destination.path, cliEnvironment({ env }).id);
    const bound = documents.find(document => findBound(document.binding, rootLocation));
    if (bound) throw new CliError('CLI_EXPORT_TARGET_BOUND', { params: { path: destination.path, documentKey: bound.documentKey } });
    writeFileSync(destination.path, bytes, { flag: destination.force ? 'w' : 'wx' });
  } catch (cause) {
    if (cause instanceof CliError) throw cause;
    if (!(cause instanceof Error)) throw cause;
    if (systemCode(cause) === 'EEXIST') throw new CliError('CLI_EXPORT_EXISTS', { params: { path: destination.path } });
    throw new CliError('CLI_EXPORT_WRITE_FAILED', { params: { path: destination.path, reason: systemCode(cause) } });
  }
  if (file.recordCount !== undefined) {
    const { kind, record, recordCount, warning, warnings } = file;
    return { status: 'converted', path: destination.path, kind, bytes: bytes.length, recordCount, ...(record != null ? { record } : {}), warning, warnings };
  }
  return { status: 'exported', documentKey: file.documentKey, path: destination.path, format: destination.format, bytes: bytes.length, copy: true, ...(omissions?.length ? { omissions } : {}) };
}
