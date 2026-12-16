import type { Document, Entry, History } from '@molbench/protocol/schema';
import { isDeferredHistory, type NativeEnvelope } from './nativeStorage.ts';
import { createMessageCodec, readCanonicalDto } from '@molbench/protocol/messageCodec';
import { objectRecord, validateHistoryEntryTypes } from './projectEnvelope.ts';
import { requireCore } from './shared.ts';
import { applyChange, diffState } from './changes.ts';
import { stateAt } from './timeline.ts';
import { packSegment } from './compression.ts';

const { encodeRecord, decodeRecord, type } = createMessageCodec({
  encodeAttachment(object) {
    const { bytes, nativeSegment, ...metadata } = object;
    return { ...metadata, content: nativeSegment ? { ...nativeSegment, data: bytes } : packSegment(bytes) };
  },
  decodeAttachment(result) {
    const { content, ...metadata } = result;
    const { data, ...nativeSegment } = content;
    return { ...metadata, bytes: data, nativeSegment };
  },
});
const Archive = type('Archive');
type ArchiveOptions = { kind?: Document['kind']; rootMoleculeId?: Document['rootMoleculeId'] };

export function encodeArchiveManifest(envelope: NativeEnvelope, { kind = 'project', rootMoleculeId }: ArchiveOptions = {}) {
  const historySource = envelope.history;
  requireCore(!isDeferredHistory(historySource), 'INVALID_HISTORY', 'Materialize deferred history before encoding a complete archive');
  const currentState = stateAt(historySource, historySource.cursor);
  const { project: cursorProject, ...currentMetadata } = currentState;
  const entryMetadata = (entry: Entry) => Object.fromEntries(Object.entries(entry).filter(([key]) => !['change', 'inverse'].includes(key)));
  const { history, ...content } = envelope;
  const historyContent = packSegment(type('History').encode(encodeRecord(type('History'), history)).finish());
  const wire = { format: 'MolBench', format_version: 2, kind: kind === 'molecule' ? 2 : 1,
    ...(rootMoleculeId !== undefined ? { root_molecule_id: rootMoleculeId } : {}),
    envelope: encodeRecord(type('Envelope'), { ...content, historyContent,
      historyHeader: { cursor: history.cursor, limit: history.limit, trimmedCount: history.trimmedCount || 0,
        baselineEntry: entryMetadata(history.baseline.entry), entries: history.entries.map(entryMetadata),
        currentState: currentMetadata, currentProjectChange: diffState(envelope.project, cursorProject) } }) };
  return new Uint8Array(Archive.encode(wire).finish());
}
function validateWireHistoryEntryTypes(history: unknown, path: string) {
  if (!objectRecord(history)) return;
  const baseline = objectRecord(history.baseline) ? history.baseline.entry : history.baselineEntry;
  validateHistoryEntryTypes(baseline, path + '.baseline.entry', true);
  if (Array.isArray(history.entries)) history.entries.forEach((entry: unknown, index: number) =>
    validateHistoryEntryTypes(entry, `${path}.entries[${index}]`, true));
}

export function decodeNativeHistory(bytes: Uint8Array): History {
  const message = type('History'), wire = message.decode(bytes);
  validateWireHistoryEntryTypes(wire, 'history');
  const result = decodeRecord(message, wire);
  const error = message.verify(wire);
  requireCore(!error, 'INVALID_ARCHIVE_FIELD', error || 'Invalid native history');
  requireCore(objectRecord(result) && objectRecord(result.baseline) && objectRecord(result.baseline.entry) && objectRecord(result.baseline.state),
    'INVALID_HISTORY', 'History needs a baseline entry and state');
  return readCanonicalDto('History', result);
}
export function decodeArchiveManifest(bytes: Uint8Array, options: Pick<ArchiveOptions, 'kind'> = {}): Record<string, unknown> {
  const archive: unknown = Archive.decode(bytes);
  requireCore(objectRecord(archive) && archive.format === 'MolBench', 'INVALID_PROJECT_ARCHIVE', 'This is not a MolBench native file');
  requireCore(archive.format_version === 2, 'UNSUPPORTED_ARCHIVE_VERSION', 'Only MolBench native format version 2 is supported');
  requireCore(archive.kind === 1 || archive.kind === 2, 'INVALID_PROJECT_ARCHIVE', 'Native file has no project/molecule kind');
  const kind = archive.kind === 2 ? 'molecule' : 'project';
  requireCore(!options.kind || kind === options.kind, 'ARCHIVE_KIND_MISMATCH', 'The file extension and native document kind do not match', { actualKind: kind, expectedKind: options.kind });
  requireCore(objectRecord(archive.envelope), 'INVALID_PROJECT_ARCHIVE', 'Missing typed Envelope record');
  validateWireHistoryEntryTypes(archive.envelope.historyHeader, 'history header');
  const components: unknown = decodeRecord(type('Envelope'), archive.envelope);
  requireCore(objectRecord(components), 'INVALID_PROJECT_ARCHIVE', 'Native file has no envelope components');
  const { historyContent, historyHeader, ...envelope } = components;
  requireCore(historyContent && objectRecord(historyHeader) && objectRecord(historyHeader.currentState), 'INVALID_PROJECT_ARCHIVE', 'Native file has no history segment/header');
  const currentState = { ...historyHeader.currentState, project: applyChange(envelope.project, historyHeader.currentProjectChange) };
  const history = { cursor: historyHeader.cursor || 0, limit: historyHeader.limit,
    trimmedCount: historyHeader.trimmedCount || 0, baseline: { entry: historyHeader.baselineEntry, state: currentState },
    entries: historyHeader.entries || [], checkpoints: [], retainedStates: [], currentState, deferredSegment: historyContent };
  if (kind === 'molecule') {
    requireCore(typeof archive.root_molecule_id === 'number' && archive.root_molecule_id > 0, 'INVALID_MOLECULE_ROOT', 'A molecule file needs its root molecule');
    requireCore(envelope.document == null || objectRecord(envelope.document), 'ARCHIVE_KIND_MISMATCH', 'A molecule file has inconsistent document metadata');
    envelope.document = { ...envelope.document, kind, rootMoleculeId: archive.root_molecule_id };
  } else requireCore(!envelope.document || objectRecord(envelope.document) && envelope.document.kind === 'project', 'ARCHIVE_KIND_MISMATCH', 'A project file has inconsistent document metadata');
  return { ...envelope, history };
}
