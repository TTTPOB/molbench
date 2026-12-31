import type { Capture } from './session-state.ts';

export const MIN_MIGRATABLE_JOURNAL_VERSION = 9;

type JournalMigration = (saved: unknown) => Capture;
type VersionedCapture = Capture & { journalVersion: number };

const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Fill the required keptCurrentVersion and keepInputBaselines lists into one journal-embedded Project. */
function addKeptCurrentVersion(project: unknown): unknown {
  if (!object(project) || !object(project.strategy)) return project;
  return { ...project, keptCurrentVersion: Array.isArray(project.keptCurrentVersion) ? project.keptCurrentVersion : [],
    keepInputBaselines: Array.isArray(project.keepInputBaselines) ? project.keepInputBaselines : [] };
}

/** History states (baseline, entries, checkpoints, retained states) embed Projects. */
function addKeptToStates(history: unknown): unknown {
  if (!object(history)) return history;
  const next: Record<string, unknown> = { ...history };
  const stateProject = (state: unknown) => (object(state) && object(state.project) ? { ...state, project: addKeptCurrentVersion(state.project) } : state);
  if (object(next.baseline)) next.baseline = { ...next.baseline as object, state: stateProject((next.baseline as Record<string, unknown>).state) };
  for (const key of ['entries', 'checkpoints', 'retainedStates'] as const) {
    if (Array.isArray(next[key])) next[key] = next[key].map(item => object(item) && object(item.state) ? { ...item, state: stateProject(item.state) } : item);
  }
  // The uncompressed deferred-history header carries its own Project (history.currentState);
  // native history validation requires it before the segment can be expanded.
  if (object(next.currentState)) next.currentState = stateProject(next.currentState);
  return next;
}

/**
 * keptCurrentVersion and keepInputBaselines became required Project content, so every
 * Project nested in a journal record needs the empty lists filled in: the controller
 * recovery project, its draft and saved-material baselines, the retained history ledger
 * states, the uncompressed deferred-history header (history.currentState, required before
 * the compressed segment expands) and the pending-open envelope (all embedded in
 * capture()/restore()).
 */
type CaptureRecord = Capture['records'][number];
function addKeptToRecoveryRecord(record: CaptureRecord): CaptureRecord {
  if (!object(record) || !object(record.recovery)) return record;
  const recovery = record.recovery;
  const nextRecovery: Record<string, unknown> = { ...recovery, history: addKeptToStates(recovery.history) };
  if (object(recovery.project)) nextRecovery.project = addKeptCurrentVersion(recovery.project);
  const metadata = recovery.recovery;
  if (object(metadata)) {
    const nextMetadata: Record<string, unknown> = { ...metadata };
    if (object(metadata.draftBase) && object(metadata.draftBase.project)) nextMetadata.draftBase = { ...metadata.draftBase, project: addKeptCurrentVersion(metadata.draftBase.project) };
    if (object(metadata.savedMaterialState) && object(metadata.savedMaterialState.project)) nextMetadata.savedMaterialState = { ...metadata.savedMaterialState, project: addKeptCurrentVersion(metadata.savedMaterialState.project) };
    nextRecovery.recovery = nextMetadata;
  }
  return { ...record, recovery: nextRecovery as CaptureRecord['recovery'] };
}

function addKeptToPendingOpen(saved: Capture): Capture {
  const pending = saved.pendingOpen;
  if (!object(pending) || !object(pending.envelope)) return saved;
  const envelope = pending.envelope as Record<string, unknown>;
  const envelopeProject = addKeptCurrentVersion(envelope.project), envelopeHistory = addKeptToStates(envelope.history);
  if (!object(envelopeProject) || !object(envelopeHistory)) return saved;
  return { ...saved, pendingOpen: { ...pending, envelope: { ...envelope, project: envelopeProject, history: envelopeHistory } as typeof pending.envelope } };
}

// Append a migration for every persisted journal shape change, including required
// fields in the controller recovery and project data nested in capture().
export const JOURNAL_MIGRATIONS: readonly JournalMigration[] = [
  previous => addKeptToPendingOpen({ ...(previous as Capture),
    records: (previous as Capture).records.map(record => addKeptToRecoveryRecord(record)) }) as Capture,
];
export const JOURNAL_VERSION = MIN_MIGRATABLE_JOURNAL_VERSION + JOURNAL_MIGRATIONS.length;

export function migrateJournal(saved: unknown, migrations = JOURNAL_MIGRATIONS): VersionedCapture | null {
  let version = (saved as { journalVersion?: unknown } | null | undefined)?.journalVersion;
  const current = MIN_MIGRATABLE_JOURNAL_VERSION + migrations.length;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < MIN_MIGRATABLE_JOURNAL_VERSION || version > current) return null;

  for (const migrate of migrations.slice(version - MIN_MIGRATABLE_JOURNAL_VERSION)) {
    saved = { ...migrate(saved), journalVersion: ++version };
  }
  return saved as VersionedCapture;
}
