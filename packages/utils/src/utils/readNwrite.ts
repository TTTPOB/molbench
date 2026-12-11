import type { FileReference } from '@molbench/protocol/schema';

export function base64ToBlob(base64: string) {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
  return new Blob([bytes]);
}

export function getVerificationFileName({ sequence_id, file_name }: Pick<FileReference, 'sequence_id' | 'file_name'>) {
  return `verification-${sequence_id}-${file_name}`;
}
