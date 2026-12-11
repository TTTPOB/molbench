import { businessError } from '@molbench/protocol/errors';

export const file2base64 = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    const base64String = String(reader.result).split(',')[1];
    resolve(base64String);
  };
  reader.onerror = () => reject(Object.assign(businessError('FILE_READ_FAILED', { reason: reader.error?.message }), { cause: reader.error }));
  reader.onabort = () => reject(businessError('FILE_READ_ABORTED'));
  reader.readAsDataURL(file);
});

export async function readSubmittedTextFile(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsText(file, 'UTF-8');
    reader.onload = (event) => {
      resolve(String(event.target?.result));
    };
    reader.onerror = (error) => {
      reject(businessError("FILE_READ_FAILED"));
    };
  });
}
