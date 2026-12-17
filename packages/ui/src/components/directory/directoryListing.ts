import { DIRECTORY_MAX_ENTRIES, entriesOf, projectDirectoryListing } from '@molbench/utils/browserDirectory';
import { defineTask } from '../../background/index.ts';

const createTask = defineTask(
  () => new Worker(new URL('./directoryListing.worker.ts', import.meta.url), { type: 'module' }),
  () => projectDirectoryListing,
);

export type DirectoryListing = Awaited<ReturnType<typeof entriesOf>>;

export function createDirectoryListingReader() {
  let client: ReturnType<typeof createTask> | undefined;
  return {
    read: (directory: FileSystemDirectoryHandle, excludedDirectoryNames: readonly string[], signal?: AbortSignal) => entriesOf(directory, excludedDirectoryNames, {
      signal,
      project: input => input.entries.length <= DIRECTORY_MAX_ENTRIES
        ? projectDirectoryListing(input)
        : (client ??= createTask()).run(input, signal),
    }),
    dispose: () => { client?.dispose(); client = undefined; },
  };
}
