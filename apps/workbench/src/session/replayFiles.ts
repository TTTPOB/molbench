import { CoreError } from '@molbench/core/document/shared';
import { businessError } from '@molbench/protocol/errors';
import type { Command } from '@molbench/protocol';
import type { CommandResult } from '../../../bridge/session.ts';
type ExportCommand = Command<'exportNativeFile'>;
type ExportPort = { run: (command: ExportCommand) => Promise<Pick<CommandResult<'exportNativeFile'>, 'name' | 'type' | 'contentBase64'>> };
import { t } from '@molbench/i18n';
import { PROJECT_ARCHIVE_MIME } from '@molbench/core/document/projectArchive';
import { decodeBase64 } from '@molbench/protocol/bytes';
import { pickSaveFile, writeFile, downloadFile } from '@molbench/utils/browserFileAccess';

export async function saveReplayNativeFile(options: Omit<ExportCommand, 'operation'>, session?: ExportPort) {
  const kind = options.kind ?? 'project', extension = kind === 'project' ? '.mbproj' : '.mbmol';
  // Open the picker before serialization to retain the native user gesture.
  const result = await pickSaveFile({ id: 'molbench-replay', suggestedName: 'replayed' + extension,
    types: [{ description: t('collab:workbenchFiles.nativeFormat'), accept: { [PROJECT_ARCHIVE_MIME]: [extension] } }] });
  if (result.status === 'cancelled') return;
  const handle = result.handle;
  if (handle && !handle.name.toLowerCase().endsWith(extension)) throw Object.assign(new CoreError('REPLAY_EXPORT_EXTENSION', t('collab:business.REPLAY_EXPORT_EXTENSION', { extension })), { params: { extension } });
  if (!session) throw businessError('WORKBENCH_UNINITIALIZED');
  const file = await session.run({ operation: 'exportNativeFile', ...options });
  const bytes = decodeBase64(file.contentBase64);
  if (handle) await writeFile(handle, bytes);
  else downloadFile(bytes, file.name, { type: file.type });
  return { name: handle?.name || file.name };
}
