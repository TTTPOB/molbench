import type { NativeEnvelope } from './nativeStorage.ts';
import type { Refine } from './projectEnvelope.ts';
import { validateEnvelope, readNativeDocument } from './projectEnvelope.ts';
import { CoreError, requireCore } from './shared.ts';
import { encodeArchiveManifest, decodeArchiveManifest } from './projectArchiveProtobuf.ts';
import { createMoleculeEnvelope } from './moleculeArchive.ts';
import { createProjectEnvelope } from './projectConstruction.ts';
import { initializeCompression } from './compression.ts';
import { validateNativeEnvelope, materializeNativeEnvelope, isDeferredHistory, resolveNativeHistory } from './nativeStorage.ts';

export { createMoleculeEnvelope } from './moleculeArchive.ts';
export const PROJECT_ARCHIVE_EXTENSION = '.mbproj';
export const MOLECULE_ARCHIVE_EXTENSION = '.mbmol';
export const PROJECT_ARCHIVE_MIME = 'application/x-molbench-protobuf';
export const isNativeArchiveName = (name: string) => /\.(mbproj|mbmol)$/i.test(name);

/** Encode one complete native document; never mutate the live envelope/bytes. */
export async function serializeProjectArchive(envelope: NativeEnvelope, options: NonNullable<Parameters<typeof encodeArchiveManifest>[1]> = {}) {
  requireCore(!envelope.recovery, 'SESSION_SNAPSHOT', 'Export a project envelope before writing a native document');
  await initializeCompression();
  if (isDeferredHistory(envelope.history)) envelope = { ...envelope, history: resolveNativeHistory(envelope) };
  const nativeDocument = readNativeDocument(envelope.document);
  const kind = options.kind ?? nativeDocument?.kind ?? 'project';
  requireCore(['project', 'molecule'].includes(kind), 'ARCHIVE_KIND_MISMATCH', 'Unknown MolBench document kind');
  const rootMoleculeId = options.rootMoleculeId ?? nativeDocument?.rootMoleculeId;
  let content = kind === 'molecule' ? createMoleculeEnvelope(envelope, rootMoleculeId) : envelope;
  if (kind === 'project' && nativeDocument?.kind === 'molecule') content = createProjectEnvelope(envelope);
  const validated = validateEnvelope(content);
  return encodeArchiveManifest(validated, { kind, rootMoleculeId });
}
export async function serializeMoleculeArchive(envelope: NativeEnvelope, rootMoleculeId: NonNullable<Parameters<typeof encodeArchiveManifest>[1]>['rootMoleculeId']) {
  return serializeProjectArchive(envelope, { kind: 'molecule', rootMoleculeId });
}

/** File/Blob, ArrayBuffer and offset Uint8Array inputs share the same decoder. */
export async function parseProjectArchive(input: unknown, options: NonNullable<Parameters<typeof decodeArchiveManifest>[1]> & { lazy?: boolean } = {}): Promise<Refine<NativeEnvelope, { document?: ReturnType<typeof readNativeDocument> }>> {
  let bytes;
  if (input instanceof Blob) bytes = new Uint8Array(await input.arrayBuffer());
  else if (input instanceof ArrayBuffer || Object.prototype.toString.call(input) === '[object ArrayBuffer]') bytes = new Uint8Array(input as ArrayBuffer);
  else if (ArrayBuffer.isView(input) && 'BYTES_PER_ELEMENT' in input && input.BYTES_PER_ELEMENT === 1) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  else throw new CoreError('INVALID_ARCHIVE_INPUT', 'Open a MolBench .mbproj or .mbmol binary file');
  try {
    await initializeCompression();
    const decoded = decodeArchiveManifest(bytes, options);
    const envelope = options.lazy ? validateNativeEnvelope(decoded) : materializeNativeEnvelope(decoded);
    const { document: rawDocument, ...content } = envelope;
    const document = readNativeDocument(rawDocument);
    if (document?.kind === 'molecule') requireCore(
      envelope.project.strategy.sequences.some(sequence => sequence.id === document.rootMoleculeId),
      'INVALID_MOLECULE_ROOT', 'The molecule file references a missing root molecule');
    return document === undefined ? content : { ...content, document };
  } catch (error) {
    if (error instanceof CoreError || (typeof error === 'object' && error !== null && 'params' in error && error.params)) throw error;
    const message = typeof error === 'object' && error !== null && 'message' in error ? error.message : undefined;
    throw new CoreError('INVALID_PROJECT_ARCHIVE', 'Cannot open MolBench file: ' + message);
  }
}
