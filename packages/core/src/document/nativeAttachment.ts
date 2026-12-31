import type { Attachment } from '@molbench/protocol/schema';
import { t } from '@molbench/i18n/runtime';
import { objectRecord, type Refine } from './shared.ts';
import { packSegment, segmentProblem, unpackSegment } from './compression.ts';

// An existing descriptor means the bytes are already stored, even if damaged.
export function attachmentSegment(bytes: Uint8Array, descriptor: Attachment['nativeSegment']) {
  return descriptor ? { ...descriptor, data: bytes } : packSegment(bytes);
}

const failedAttachments = new WeakMap<Uint8Array, unknown>();

// Session rollback clones validated bytes. Carry known read failures to those copies
// without decompressing unopened attachments or persisting runtime errors.
export function restoreAttachmentFailures(source: unknown, copies: Record<string, Attachment>) {
  if (!Array.isArray(source)) return;
  for (const item of source) {
    if (!objectRecord(item) || typeof item.id !== 'string' || !(item.bytes instanceof Uint8Array)) continue;
    const failure = failedAttachments.get(item.bytes);
    if (failure) failedAttachments.set(copies[item.id].bytes, failure);
  }
}

type AttachmentOptions = { preserveCorrupt?: boolean };
export function nativeAttachment<Input extends Attachment>(attachment: Input, options?: AttachmentOptions): Refine<Input, { bytes: Uint8Array; nativeSegment?: Exclude<Attachment['nativeSegment'], undefined> }>;
export function nativeAttachment(attachment: Attachment, { preserveCorrupt = false }: AttachmentOptions = {}) {
  if (!attachment.nativeSegment) return structuredClone(attachment);
  const { bytes, nativeSegment, ...metadata } = attachment;
  try {
    return { ...metadata, bytes: unpackSegment(attachmentSegment(bytes, nativeSegment), 'Attachment ' + (attachment.name || attachment.id)).slice() };
  } catch (cause) {
    failedAttachments.set(bytes, cause);
    if (preserveCorrupt) return { ...attachment, bytes: bytes.slice() };
    throw cause;
  }
}
export function nativeStorageWarnings(attachments: Record<string, Attachment>) {
  return Object.values(attachments).flatMap(attachment => {
    if (!attachment.nativeSegment) return [];
    const failed = failedAttachments.get(attachment.bytes);
    const message = typeof failed === 'object' && failed !== null && 'message' in failed ? failed.message : undefined;
    const problem = message || segmentProblem(attachmentSegment(attachment.bytes, attachment.nativeSegment));
    const params = { name: attachment.name || attachment.id, detail: problem };
    return problem ? [{ code: 'DAMAGED_ATTACHMENT', attachmentId: attachment.id, params,
      message: t('collab:business.DAMAGED_ATTACHMENT', params) }] : [];
  });
}
