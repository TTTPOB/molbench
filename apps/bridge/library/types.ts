import type { ManifestRequest, RootIdentityRequest } from '@molbench/protocol';
import type { IdentityWrite } from './rootIdentities.ts';
import type { ReferenceHintQuery } from '@molbench/protocol/schema';
import type { ValidatedLibrarySearch } from '@molbench/core/materialSearch/search';

export type LibraryCommand =
  | { method: 'manifest'; rootId: string; label: string; ephemeral: boolean; request: ManifestRequest }
  | { method: 'upload'; rootId: string; relPath: string; size: number; mtimeMs: number; bytes: Uint8Array }
  | { method: 'search'; rootIds: string[]; params: ValidatedLibrarySearch }
  | { method: 'recordMove'; rootId: string; label: string; oldPath: string; newPath: string }
  | { method: 'referenceHints'; rootIds: string[]; query: ReferenceHintQuery }
  | { method: 'coverage' | 'touch'; rootIds: string[] }
  | { method: 'identityProbe'; sessionId: string; probe: Extract<RootIdentityRequest, { action: 'probe' }> }
  | { method: 'identityFinish'; plan: IdentityWrite }
  | { method: 'retire'; now?: number }
  | { method: 'close' };
export type WorkerRequest = LibraryCommand & { id: number };
export type WorkerReply = { id: number; result?: unknown; error?: { code: string; params: unknown; details: Record<string, unknown> } };
