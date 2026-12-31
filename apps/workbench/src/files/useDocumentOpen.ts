import { useCallback, useMemo, useState } from 'react';
import { errorDisplayMessage } from '@molbench/i18n';
import type { WorkbenchWorkspaceRuntime } from '../session/createRuntime.ts';

type FileEntry = Parameters<WorkbenchWorkspaceRuntime['pickOpen']>[0][number];
type HandleEntry = { handle: FileSystemFileHandle; path: string; directory?: FileSystemDirectoryHandle };
type OpenResult = { name: string; error?: string };

/** One workspace invocation for the entire selection. Single-file failures stay with the picker. */
export function useDocumentOpen(
  invoke: (action: (workspace: WorkbenchWorkspaceRuntime) => Promise<void>) => Promise<void>,
  requireWorkspace: () => WorkbenchWorkspaceRuntime,
  directory: FileSystemDirectoryHandle | null | undefined,
) {
  const [openReport, setOpenReport] = useState<OpenResult[]>([]);
  const openBatch = useCallback((entries: readonly (FileEntry | HandleEntry)[]) => invoke(async workspace => {
    workspace.assertCanPickOpen();
    const results: OpenResult[] = [];
    for (const entry of entries) {
      const name = 'file' in entry ? entry.file.name : entry.path;
      try {
        if ('file' in entry) await workspace.pickOpen([entry]);
        else await workspace.openHandle(entry.handle, entry.path, entry.directory);
        results.push({ name });
      } catch (cause) { results.push({ name, error: errorDisplayMessage(cause) }); }
    }
    if (results.some(result => 'error' in result)) setOpenReport(results);
  }), [invoke]);
  const openFiles = useCallback((_: File[], entries: FileEntry[]) => entries.length > 1
    ? openBatch(entries) : invoke(workspace => workspace.pickOpen(entries)), [invoke, openBatch]);
  const openSidebarFile = useCallback((handle: FileSystemFileHandle, path: string, parent: FileSystemDirectoryHandle, rootId?: string) => {
    const library = requireWorkspace().library;
    // The workspace reports the open error. Recover permissions on the originating root only.
    return invoke(async workspace => { await workspace.openHandle(handle, path, parent); }).catch(async (error: unknown) => {
      if (rootId) await library.readFailed(rootId, error instanceof Error ? error.cause ?? error : error);
    });
  }, [invoke, requireWorkspace]);
  const beforePickOpen = useCallback(() => requireWorkspace().assertCanPickOpen(), [requireWorkspace]);
  const openPickerOptions = useMemo(() => ({ id: 'molbench-files', startIn: directory || 'documents' }), [directory]);
  return { openFiles, openBatch, openSidebarFile, beforePickOpen, openPickerOptions, openReport, dismissOpenReport: () => setOpenReport([]) };
}
