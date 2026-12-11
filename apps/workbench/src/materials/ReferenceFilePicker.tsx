import { LocalFilePicker } from '@molbench/ui/components';
import { MOLECULE_ARCHIVE_EXTENSION, PROJECT_ARCHIVE_EXTENSION } from '@molbench/core/document/projectArchive';
import { businessError } from '@molbench/protocol/errors';
import { useWorkbench } from '../workspace/WorkbenchContext.tsx';


type ReferenceFile = { handle: FileSystemFileHandle; file: File };

export default function ReferenceFilePicker({ label, description, disabled, onPick }: { label: string; description?: string; disabled?: boolean; onPick: (entry: ReferenceFile) => Promise<unknown> }) {
  const roots = useWorkbench()?.rootState;
  const folders = roots?.roots.flatMap(({ rootId, label }) => {
    const access = roots.access[rootId];
    return access?.handle && access.permission === 'granted' ? [{ label, handle: access.handle }] : [];
  });
  return <LocalFilePicker label={label} presentation="action" description={description} disabled={disabled} folders={folders}

    accept={[PROJECT_ARCHIVE_EXTENSION, MOLECULE_ARCHIVE_EXTENSION].join(',')}
    onFiles={async (_files, [entry]) => {
      if (!entry.handle) throw businessError('REFERENCE_FILE_INACCESSIBLE', { reason: 'target-handle-required' });
      await onPick({ file: entry.file, handle: entry.handle });
    }} />;
}
