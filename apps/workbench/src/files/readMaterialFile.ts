import { readMaterialFile } from '@molbench/core/operations/materialRequests';
export { readMaterialFile };

export async function readMaterialHandle(handle: Pick<FileSystemFileHandle, 'getFile'>) {
  const file = await handle.getFile();
  return { file, result: await readMaterialFile(file) };
}
