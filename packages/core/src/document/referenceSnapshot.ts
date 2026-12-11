import { businessError } from '@molbench/protocol/errors';
import type { ProjectReferenceKind } from '@molbench/protocol/schema';
import { parseProjectArchive } from './projectArchive.ts';
import { pendingIds, resolveTarget, upstreamIds } from './projectTarget.ts';
import { carriedPrimerContent, fingerprintReferenceMaterial, MATERIAL_FINGERPRINT_VERSION } from './materialFingerprint.ts';
import { requireCore } from './shared.ts';

const archiveKinds = { PROJECT_TARGET: 'project', MOLECULE_ROOT: 'molecule' } as const;
export type ReferenceArchiveBytes = Uint8Array | ArrayBuffer;

function assertSelfContained(value: unknown, targetId: number) {
  if (Array.isArray(value)) {
    for (const item of value) assertSelfContained(item, targetId);
  } else if (value != null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key === 'attachmentId' && typeof item === 'string' && item) {
        throw businessError('REFERENCE_REQUIRES_ATTACHMENT', { targetId, attachmentId: item });
      }
      assertSelfContained(item, targetId);
    }
  }
}

/** Extract from a decoded archive so graph inspection never decodes the same file twice. */
export async function referenceSnapshot(archive: Awaited<ReturnType<typeof parseProjectArchive>>, kind: ProjectReferenceKind) {
  const actual = archive.document?.kind ?? 'project', expected = archiveKinds[kind];
  if (actual !== expected) throw businessError('ARCHIVE_KIND_MISMATCH', { actual, expected });
  const project = archive.project;
  let referencedId = archive.document?.rootMoleculeId;
  if (actual === 'project') {
    const target = resolveTarget(project);
    if (target.status === 'ambiguous') throw businessError('REFERENCE_TARGET_AMBIGUOUS', { targets: target.terminals });
    if (target.sequenceId == null) throw businessError('REFERENCE_TARGET_MISSING', { reason: target.status });
    referencedId = target.sequenceId;
  }
  const record = project.strategy.sequences.find(item => item.id === referencedId);
  requireCore(record?.molecular_content && record.type !== 'TemplateSequence' && record.molecular_content.sequence.length
    && !record.molecular_content.noSequence, 'REFERENCE_TARGET_UNFINISHED', 'The reference target has no complete material', { targetId: referencedId });
  const targetId = record.id;
  const ancestors = upstreamIds(project, [targetId]);
  const pending = pendingIds(project).filter(id => ancestors.has(id));
  if (pending.length) throw businessError('REFERENCE_TARGET_PENDING', { targetId, pending });
  // File associations are not part of the record; an explicit dependency *in*
  // the carried data cannot be resolved from the receiving document alone.
  assertSelfContained(record, targetId);
  const material = { ...record, molecular_content: record.molecular_content };
  const { digest, primers: bank } = await fingerprintReferenceMaterial(material, project.strategy.primers);
  const primers = bank.map(primer => {
    const content = carriedPrimerContent(primer);
    assertSelfContained(content, targetId);
    const bindings: typeof primer.bindings = [];
    return { ...content, id: primer.id, bindings, name: primer.name, sequence: primer.sequence };
  });
  return { targetId, record: material, primers, digest, digestVersion: MATERIAL_FINGERPRINT_VERSION };
}

/** Read only the current native material, not discarded history or attachments. */
export async function extractReferenceSnapshot(bytes: ReferenceArchiveBytes, kind: ProjectReferenceKind) {
  const archive = await parseProjectArchive(bytes, { kind: archiveKinds[kind], lazy: true });
  return referenceSnapshot(archive, kind);
}

export type ReferenceSnapshot = Awaited<ReturnType<typeof extractReferenceSnapshot>>;
