export { createCollabController } from './controller.ts';
export { PROJECT_ARCHIVE_EXTENSION, MOLECULE_ARCHIVE_EXTENSION, PROJECT_ARCHIVE_MIME, isNativeArchiveName, serializeProjectArchive, serializeMoleculeArchive, parseProjectArchive } from './projectArchive.ts';
export { createMoleculeEnvelope } from './moleculeArchive.ts';
export { CoreError } from './shared.ts';
export { referenceLocations, referenceLocatorFor, referencePositionKey, type ReferenceLocation, type ReferenceLocator } from './referencePath.ts';
export { MATERIAL_FINGERPRINT_VERSION, materialFingerprint } from './materialFingerprint.ts';
export { extractReferenceSnapshot, type ReferenceArchiveBytes, type ReferenceSnapshot } from './referenceSnapshot.ts';
export { inspectProjectReferences, verifyReferenceRelocation, projectReferenceEdges, isStructuralReferenceError, MAX_REFERENCE_DEPTH, type ReferenceGraphInput, type ReferenceReader, type ReferenceEdge } from './referenceGraph.ts';
export type { ReferenceObservation } from './referenceObservation.ts';
export { collectReferenceReadPackage, referencePackageReader } from './referenceReadPackage.ts';
export { prepareAddProjectReference, prepareAdoptProjectReference, prepareDetachProjectReference, prepareRelocateProjectReference, referenceStructureFailure, type ReferenceHistory } from './referenceChanges.ts';
export { displayLabel } from './historyLabel.ts';
export { replayRecipe } from './replayProvenance.ts';
export { validateProject } from './projectModel.ts';
export { validateEnvelope } from './projectEnvelope.ts';
export { normalizeSequenceData, normalizeEditEvent } from './sequenceData.ts';
export { normalizeEffectiveEdit, appendSourceSequence, confirmSequenceDraft, DEFAULT_FEATURE_POLICY } from './editAdapter.ts';
export { createAttachmentRegistry, normalizeAttachment, registerAttachment, base64ToBytes } from './attachmentRegistry.ts';
export { createTimeline, makeEntry, appendSteps, requireHistoryConsent } from './timeline.ts';
export { diff, diffState, invert, applyChange } from './changes.ts';
export { downstreamIds, upstreamIds, lineageIds, terminalIds, unfinishedIds, unconnectedIds, resolveTarget,
  designateTarget, clearTarget, pendingIds, clearPending, markPendingConsumers, adoptReplacement,
  pendingOrder, pendingScope, describeScheme, clearDeletedSchemeRefs, biologicalContentChanged } from './projectTarget.ts';
