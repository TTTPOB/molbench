import type { LibraryRecordResult } from './library.ts';

export type DocumentOverview = { contentRevision: number; historyEntryId: string } & (
  | { kind: 'molecule' | 'project-node'; length: number; circular: boolean; map: NonNullable<LibraryRecordResult['map']> }
  | { kind: 'project'; materials: number; steps: number; pendingSteps: number }
);
