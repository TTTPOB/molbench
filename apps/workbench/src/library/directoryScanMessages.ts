import type { DirectoryScanRequest, DirectoryManifest, ScanFailure } from './directoryManifest.ts';

export type DirectoryWorkerRequest = { type: 'scan'; id: number; request: DirectoryScanRequest } | { type: 'cancel'; id: number };
export type DirectoryScanReply = { id: number } & ({ type: 'progress'; visited: number } | { type: 'complete'; result: DirectoryManifest } | { type: 'failed'; error: ScanFailure });
