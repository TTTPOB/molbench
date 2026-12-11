import { buildMaterialFileRequest, requestMaterial } from '@molbench/core/operations/materialRequests';
// Keep the mature parser's native source/sequence pairs intact. Reading is
// separate from document navigation, which may reuse an already-open view.
export async function readMaterialFile(file: Parameters<typeof buildMaterialFileRequest>[0]) {
  const { raw, warning } = await requestMaterial(buildMaterialFileRequest(file));
  return { ...raw, warning };
}

export async function readMaterialHandle(handle: Pick<FileSystemFileHandle, 'getFile'>) {
  const file = await handle.getFile();
  return { file, result: await readMaterialFile(file) };
}
