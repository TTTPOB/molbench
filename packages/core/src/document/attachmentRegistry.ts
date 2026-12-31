import type { Attachment, Project, Strategy } from '@molbench/protocol/schema';
import { decodeBase64 } from '@molbench/protocol/bytes';
import { readCanonicalDto } from '@molbench/protocol/messageCodec';
import { copy, requireCore, assertJson } from './shared.ts';

export function normalizeAttachment(input: unknown): Attachment & { id: string } {
  const attachment = input;
  requireCore(attachment !== null && typeof attachment === 'object' && 'id' in attachment && typeof attachment.id === 'string' && attachment.id.length,
    'INVALID_ATTACHMENT', 'Attachment needs a stable nonempty string id');
  requireCore('bytes' in attachment && attachment.bytes instanceof Uint8Array, 'MISSING_ATTACHMENT_BYTES',
    `Attachment ${attachment.id} (${'name' in attachment && attachment.name || 'unnamed'}) has no actual bytes`,
    { attachmentId: attachment.id, name: 'name' in attachment ? attachment.name : undefined });
  const { bytes, ...metadata } = attachment;
  assertJson(metadata, 'attachment');
  for (const key of ['name', 'mediaType'] as const) {
    const value: unknown = Reflect.get(attachment, key);
    requireCore(value == null || typeof value === 'string', 'INVALID_ATTACHMENT', `Attachment ${attachment.id}.${key} must be text or null`);
  }
  if ('nativeSegment' in attachment) {
    requireCore(attachment.nativeSegment !== null && typeof attachment.nativeSegment === 'object', 'INVALID_ATTACHMENT', `Attachment ${attachment.id}.nativeSegment must be a compression descriptor`);
    readCanonicalDto('CompressedSegment', attachment.nativeSegment);
  }
  return copy({ ...attachment, id: attachment.id, bytes });
}

export function readAttachments(attachments: unknown) {
  requireCore(Array.isArray(attachments), 'INVALID_ATTACHMENTS', 'Attachments must be an array');
  const registry: Record<string, ReturnType<typeof normalizeAttachment>> = Object.create(null);
  const ordered: ReturnType<typeof normalizeAttachment>[] = [];
  const values: unknown[] = attachments;
  for (const attachment of values) {
    const normalized = normalizeAttachment(attachment);
    requireCore(!Object.hasOwn(registry, normalized.id), 'DUPLICATE_ATTACHMENT',
      `Duplicate attachment ${normalized.id}`);
    Object.defineProperty(registry, normalized.id, { value: normalized, enumerable: true,
      configurable: true, writable: true });
    ordered.push(normalized);
  }
  return { registry, attachments: ordered };
}

export function createAttachmentRegistry(attachments: unknown = []) {
  return readAttachments(attachments).registry;
}

export type AttachmentRegistry = ReturnType<typeof createAttachmentRegistry>;

export function registerAttachment(registry: AttachmentRegistry, attachment: unknown) {
  const normalized = normalizeAttachment(attachment);
  const previous = Object.hasOwn(registry, normalized.id) ? registry[normalized.id] : null;
  requireCore(!previous || (previous.bytes.length === normalized.bytes.length
    && previous.bytes.every((byte, i) => byte === normalized.bytes[i])),
  'ATTACHMENT_ID_CONFLICT', `Attachment ${normalized.id} already identifies different bytes`);
  registry[normalized.id] = { ...previous, ...normalized };
}

export function base64ToBytes(value: unknown, id: unknown) {
  requireCore(typeof value === 'string' && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value),
    'INVALID_ATTACHMENT_BYTES', `Attachment ${id} has invalid base64 bytes`, { attachmentId: id });
  return decodeBase64(value);
}

// Only the application's defined refs are interpreted; opaque metadata is preserved.
type AttachmentReferenceProject = Pick<Project, 'attachmentRefs'> & {
  strategy: Pick<Strategy, 'files'> & { sequences: NonNullable<Strategy['sequences']> };
};

export function validateAttachmentRefs(project: AttachmentReferenceProject, registry: AttachmentRegistry, path = 'project') {
  const refs = [...(project.attachmentRefs || []).map((ref, index) => ({ ref, path: `${path}.attachmentRefs[${index}]` })),
    ...(project.strategy.files).map((ref, index) => ({ ref, path: `${path}.strategy.files[${index}]` }))];
  const sequenceIds = new Set(project.strategy.sequences.map((sequence) => sequence.id));
  for (const { ref, path: refPath } of refs) {
    requireCore(ref && typeof ref.attachmentId === 'string', 'MISSING_ATTACHMENT_REFERENCE',
      `${refPath} (${ref?.file_name || ref?.name || 'unnamed file'}) has no attachmentId`, { path: refPath });
    requireCore(Object.hasOwn(registry, ref.attachmentId), 'MISSING_ATTACHMENT',
      `${refPath} references missing attachment ${ref.attachmentId}`, { path: refPath, attachmentId: ref.attachmentId });
    const sequenceId = ref.sequenceId ?? ref.sequence_id;
    requireCore(sequenceId == null || sequenceIds.has(sequenceId), 'DANGLING_ATTACHMENT_TARGET',
      `${refPath} references missing sequence ${sequenceId}`, { path: refPath, sequenceId });
  }
}
