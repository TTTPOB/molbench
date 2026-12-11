import type { Attachment, FileReference } from '@molbench/protocol/schema';
import type { ValidatedProject } from '../document/projectEnvelope.ts';
import { businessError } from '@molbench/protocol/errors';
import { prepareVerificationImport } from '@molbench/utils/prepareVerificationImport';
import { parseSequenceBase64 } from '@molbench/utils/sequenceFiles';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { metadataLossNotices } from '@molbench/utils/metadataLosses';
import type { AttachmentRegistry } from '../document/attachmentRegistry.ts';
import { base64ToBytes } from '../document/attachmentRegistry.ts';
import { encodeBase64 } from '@molbench/protocol/bytes';
import { verificationSummary, validateRange } from '../verificationSummary.ts';
import { deletionImpact } from '@molbench/protocol/deletionImpact';

function target(project: ValidatedProject, sequenceId: number) {
  const sequence = project.strategy.sequences.find(item => item.id === sequenceId);
  if (!sequence) throw businessError('VERIFICATION_SEQUENCE_MISSING', { v0: sequenceId });
  return sequence;
}
/** Accept a selective getAttachment(id), exported attachments array or registry. */
type AttachmentLookup = (id: string) => Attachment | null | undefined;
type VerificationRegistry = AttachmentRegistry | Attachment[] | AttachmentLookup;
type PreparationOptions = Parameters<typeof prepareVerificationImport>[0];
type InspectionOptions = Pick<Parameters<typeof verificationSummary>[0], 'span' | 'readSpan' | 'includeTrace'> & { sequenceId: number; fileName?: string; fileNames?: readonly string[] };
export function verificationContentReader(registry?: VerificationRegistry | null) {
  return (id: string) => {
    const attachment = typeof registry === 'function' ? registry(id)
      : Array.isArray(registry) ? registry.find(item => item.id === id) : registry?.[id];
    return attachment ? encodeBase64(attachment.bytes) : null;
  };
}
export async function prepareVerification(project: ValidatedProject, registry: VerificationRegistry | null | undefined, args: Pick<PreparationOptions, 'sequenceId' | 'files'>, { align, parse, readContent }: Pick<PreparationOptions, 'align' | 'parse' | 'readContent'> = {}) {
  const sequence = target(project, args.sequenceId);
  return prepareVerificationImport({ sequenceId: args.sequenceId, sequence, files: args.files,
    existingFiles: project.strategy.files, readContent: readContent || verificationContentReader(registry),
    ...(align !== undefined ? { align } : {}), ...(parse !== undefined ? { parse } : {}) });
}
/** Prepare one complete candidate; never register bytes or mutate the controller. */
export function prepareVerificationCandidate(project: ValidatedProject, prepared: Awaited<ReturnType<typeof prepareVerificationImport>>) {
  target(project, prepared.sequenceId);
  const previous = project.strategy.files;
  const metadata = prepared.metadata.map(file => ({ ...file, attachmentId: file.attachmentId || `verification-${crypto.randomUUID()}` }));
  const files = [...previous.filter(file => file.sequence_id !== prepared.sequenceId), ...metadata];
  const refs = [...project.attachmentRefs];
  for (const file of metadata) {
    if (!refs.some(ref => ref.attachmentId === file.attachmentId && (ref.sequenceId ?? ref.sequence_id) === file.sequence_id)) {
      refs.push({ attachmentId: file.attachmentId, sequenceId: prepared.sequenceId });
    }
  }
  return { kind: 'project', label: { code: 'IMPORT_VERIFICATION', params: {} }, warnings: metadataLossNotices(prepared.metadataLosses),
    project: { ...project, strategy: { ...project.strategy, files }, attachmentRefs: refs },
    attachments: prepared.attachments.map((file, index) => ({ id: metadata[index].attachmentId, name: file.name, bytes: base64ToBytes(file.contentBase64, file.id) })) } satisfies { kind: 'project' } & Record<string, unknown>;
}
/** Read authoritative original bytes; parsed DTOs are only an on-demand projection. */
export async function inspectVerification(project: ValidatedProject, registry: VerificationRegistry | null | undefined, args: InspectionOptions, { parse = parseSequenceBase64, readContent }: Pick<PreparationOptions, 'parse' | 'readContent'> = {}) {
  const sequence = target(project, args.sequenceId), reference = recordMolecule(sequence);
  if (args.span) validateRange(args.span, reference.sequence.length, !!reference.circular);
  const names = args.fileNames || (args.fileName ? [args.fileName] : null);
  if (names && (!Array.isArray(names) || names.some(name => typeof name !== 'string'))) throw businessError('INVALID_VERIFICATION_FILE_NAMES');
  const associated = (project.strategy.files).filter(file => file.sequence_id === args.sequenceId);
  for (const name of names || []) if (!associated.some(file => file.file_name === name)) throw businessError('VERIFICATION_FILE_NOT_ASSOCIATED', { v0: name });
  const read = readContent || verificationContentReader(registry);
  const results = await Promise.all(associated.filter(file => !names || names.some(name => name === file.file_name)).map(async file => {
    const attachmentId = file.attachmentId, content = await read(attachmentId, file);
    if (!content) throw businessError('VERIFICATION_ATTACHMENT_MISSING', { v0: file.file_name });
    const { sequence: parsedRead, metadataLosses } = await parse(content, file.file_name);
    return { fileName: file.file_name, attachmentId, metadataLosses, format: file.file_name.slice(file.file_name.lastIndexOf('.') + 1).toLowerCase(),
      ...verificationSummary({ reference, parsedRead, alignment: file.alignment,
        ...(args.span !== undefined ? { span: args.span } : {}),
        ...(args.includeTrace !== undefined ? { includeTrace: args.includeTrace } : {}),
        ...(args.readSpan !== undefined ? { readSpan: args.readSpan } : {}) }) };
  }));
  return { sequenceId: args.sequenceId, referenceLength: reference.sequence.length,
    topology: reference.circular ? 'circular' : 'linear', results, warnings: metadataLossNotices(results.flatMap(result => result.metadataLosses)) };
}

/** Remove only the current association. The registry retains bytes for history. */
export function prepareRemoveAttachment(project: ValidatedProject, { sequenceId, attachmentId, fileName }: { sequenceId: number; attachmentId?: FileReference['attachmentId']; fileName?: FileReference['file_name'] }) {
  target(project, sequenceId);
  const files = project.strategy.files;
  const removed = files.find(file => file.sequence_id === sequenceId
    && (attachmentId ? file.attachmentId === attachmentId : file.file_name === fileName));
  if (!removed) throw businessError('ATTACHMENT_NOT_ASSOCIATED');
  // Only the current association goes away; the registry keeps the bytes for
  // Undo/Redo and complete backups, so the report marks them retained.
  const impact = deletionImpact([{ what: 'attachmentReference', ids: [removed.attachmentId ?? removed.file_name],
    names: [removed.file_name], count: 1, where: { sequenceId }, retained: true }]);
  return { kind: 'project', label: { code: 'REMOVE_ATTACHMENT_REFERENCE', params: {} }, warnings: [],
    project: { ...project, strategy: { ...project.strategy, files: files.filter(file => file !== removed) },
      attachmentRefs: project.attachmentRefs.filter(ref => !(ref.attachmentId === removed.attachmentId
        && (ref.sequenceId ?? ref.sequence_id) === sequenceId)) },
    ...(impact ? { deletionImpact: impact } : {}) } satisfies { kind: 'project' } & Record<string, unknown>;
}
