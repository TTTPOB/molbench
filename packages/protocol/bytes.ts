import { fail } from './errors.ts';
// Shared byte/base64 conversion for Node and browser transports.
export function encodeBase64(bytes: Uint8Array) {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 32768) binary += String.fromCharCode(...bytes.subarray(start, start + 32768));
  return btoa(binary);
}

export function decodeBase64(value: string) {
  try { return Uint8Array.from(atob(value), character => character.charCodeAt(0)); }
  catch (error) {
    if (error instanceof DOMException && error.name === 'InvalidCharacterError') fail('INVALID_BASE64', { path: '', expectedType: 'base64' });
    throw error;
  }
}
