
import type { AlignSangerRequest, AlignSangerResponse, FileReference, MoleculeRecord } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';
import { recordMolecule } from './sequenceRecord.ts';
import { parseSequenceBase64 } from './sequenceFiles.ts';
import { getVerificationFileName } from './readNwrite.ts';
import { sequencingFileExtensions } from './sequencingFileExtensions.ts';

type NamedFileReference = FileReference & { file_name: string };
interface VerificationImportOptions<ExistingFile extends NamedFileReference> {
  sequenceId: number;
  sequence: MoleculeRecord | null | undefined;
  files: readonly unknown[];
  existingFiles?: readonly ExistingFile[];
  readContent?: (id: string, metadata: ExistingFile) => string | null | undefined | Promise<string | null | undefined>;
  align?: (request: Required<AlignSangerRequest>) => Promise<AlignSangerResponse>;
  parse?: typeof parseSequenceBase64;
}
/** Prepare privately. The caller owns guards, the byte registry and the single commit. */
export async function prepareVerificationImport<ExistingFile extends NamedFileReference = NamedFileReference>({ sequenceId, sequence, files, existingFiles = [], readContent,
  align, parse = parseSequenceBase64 }: VerificationImportOptions<ExistingFile>) {
  if (!sequence || sequence.id !== sequenceId) throw businessError('VERIFICATION_SEQUENCE_NOT_FOUND', { id: sequenceId });
  if (!Array.isArray(files) || !files.length && !existingFiles.some(file => file.sequence_id === sequenceId)) throw businessError('VERIFICATION_FILES_REQUIRED');
  const names = new Set(existingFiles.filter(f => f.sequence_id === sequenceId).map(f => f.file_name));
  const checkedFiles = files.map((file, index) => {
    const field = 'files[' + index + ']';
    if (file === null || typeof file !== 'object' || Array.isArray(file)) throw businessError('INVALID_REQUEST', {}, { field });
    if (!('name' in file) || typeof file.name !== 'string') throw businessError('INVALID_REQUEST', {}, { field: field + '.name' });
    if (!file.name.length) throw businessError('VERIFICATION_FILE_NAME_REQUIRED');
    if (!sequencingFileExtensions.includes(file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase())) {
      throw businessError('VERIFICATION_FILE_FORMAT_UNSUPPORTED', { formats: sequencingFileExtensions.join(', ') });
    }
    if (names.has(file.name)) throw businessError('DUPLICATE_VERIFICATION_FILE', { name: file.name });
    names.add(file.name);
    if (!('contentBase64' in file) || typeof file.contentBase64 !== 'string') throw businessError('INVALID_REQUEST', {}, { field: field + '.contentBase64' });
    if (!file.contentBase64.length
      || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.contentBase64)) {
      throw businessError('INVALID_VERIFICATION_FILE_BASE64', { name: file.name });
    }
    return { ...file, name: file.name, contentBase64: file.contentBase64 };
  });
  const existing = existingFiles.filter(f => f.sequence_id === sequenceId);
  const inputs: { metadata: ExistingFile | NamedFileReference; contentBase64: string | null | undefined }[] = [
    ...await Promise.all(existing.map(async metadata => {
      if (!readContent) throw businessError('VERIFICATION_ATTACHMENT_NOT_FOUND', { name: metadata.file_name });
      return { metadata, contentBase64: await readContent(metadata.attachmentId || getVerificationFileName(metadata), metadata) };
    })),
    ...checkedFiles.map(file => ({ metadata: { sequence_id: sequenceId, file_name: file.name },
      contentBase64: file.contentBase64 })),
  ];
  const reads = await Promise.all(inputs.map(async input => {
    const contentBase64 = input.contentBase64;
    if (!contentBase64) throw businessError('VERIFICATION_ATTACHMENT_NOT_FOUND', { name: input.metadata.file_name });
    const parsed = await parse(contentBase64, input.metadata.file_name);
    if (!parsed?.sequence || typeof parsed.sequence.sequence !== 'string' || !parsed.sequence.sequence.length) {
      throw businessError('VERIFICATION_BASECALLS_MISSING', { name: input.metadata.file_name });
    }
    return { ...parsed, contentBase64 };
  }));
  if (!align) throw businessError('INVALID_VERIFICATION_ALIGNMENT');
  const msa = await align({ sequence: recordMolecule(sequence), traces: reads.map(read => read.sequence.sequence) });
  if (!Array.isArray(msa) || msa.length !== inputs.length + 1 || !msa[0]?.length
    || msa.some(row => typeof row !== 'string' || row.length !== msa[0].length)) {
    throw businessError('INVALID_VERIFICATION_ALIGNMENT');
  }
  const metadata = inputs.map((input, i) => ({ ...input.metadata, alignment: [msa[0], msa[i + 1]] }));
  return { sequenceId, metadata,
    attachments: inputs.map((input, i) => ({ id: metadata[i].attachmentId || getVerificationFileName(metadata[i]),
      name: metadata[i].file_name, contentBase64: reads[i].contentBase64 })),
    parsedReads: reads.map(read => read.sequence), metadataLosses: reads.flatMap(read => read.metadataLosses) };
}
