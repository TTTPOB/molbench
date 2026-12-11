import { readFileHandle, readViewStateFiles, storeViewStateFile } from '../files/fileBindings.ts';
import type { ViewStateFileRecord } from '../files/fileBindings.ts';
import { withinFileSystemProbeBudget } from '../files/fileSystemProbe.ts';
import type { FileBinding } from '@molbench/protocol/session';
import type { Identifier } from '@molbench/protocol/schema';
import type { ViewKey } from '@molbench/core/editor/viewTypes';
import { PREFERENCES_ERROR_EVENT } from './browserPreferences.ts';
import { removeDocumentDisplayPreferences } from './documentDisplayPreferences.ts';

// Only physical file identity is persisted here, never project content or recovery.
export async function viewStateKey({ documentKey, binding }: { documentKey: Identifier; binding?: FileBinding | null }): Promise<ViewKey> {
  const unbound = 'document:' + documentKey;
  if (binding?.owner === 'cli') return binding.cliEnvironment.id ? 'path:' + binding.cliEnvironment.id + ':' + binding.cliPath : unbound;
  if (binding?.owner !== 'browser') return unbound;
  try {
    const handle = await readFileHandle(binding.bindingId);
    if (!handle) return unbound;
    const records = await readViewStateFiles();
    // A verified match can win without waiting for unrelated stale handles.
    // Only a complete negative result establishes a new physical-file identity.
    const match = new Promise<ViewStateFileRecord | null>((resolve, reject) => {
      const checks = records.map(async record => { if (await handle.isSameEntry(record.handle)) resolve(record); });
      void Promise.allSettled(checks).then(results => {
        const failure = results.find(result => result.status === 'rejected');
        if (failure) reject(failure.reason);
        else resolve(null);
      });
    });
    const previous = await withinFileSystemProbeBudget(match);
    if (previous === undefined) return unbound;
    const key = previous?.key || 'fsa:' + crypto.randomUUID();
    for (const removedKey of await storeViewStateFile(key, handle)) removeDocumentDisplayPreferences(removedKey);
    return key;
  } catch (cause) {
    window.dispatchEvent(new CustomEvent(PREFERENCES_ERROR_EVENT, { detail: cause !== null && typeof cause === 'object' && 'message' in cause ? cause.message : undefined }));
    return unbound;
  }
}
