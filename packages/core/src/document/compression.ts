import { CoreError, requireCore } from './shared.ts';
import type { CompressedSegment } from '@molbench/protocol/schema';
import type { Zstd } from '@hpcc-js/wasm-zstd';

export type StoredSegment = CompressedSegment & { data: Uint8Array };
let codec: Zstd | undefined, loading: Promise<void> | undefined;
export function initializeCompression() {
  return loading ||= import('@hpcc-js/wasm-zstd').then(async ({ Zstd }) => { codec = await Zstd.load(); });
}
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  let crc = n;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});
export function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
export function packSegment(bytes: Uint8Array) {
  requireCore(codec, 'COMPRESSION_NOT_READY', 'Load the native compression codec before writing');
  const data = new Uint8Array(codec.compress(bytes, 3));
  return { algorithm: 'zstd', rawSize: bytes.length, checksum: crc32(bytes), storedChecksum: crc32(data), data };
}
const storedChecks = new WeakMap<Uint8Array, { checksum: number | undefined; problem: string | null }>();
function inspectSegment(segment: CompressedSegment) {
  if (segment.algorithm !== 'zstd') return { problem: 'Unsupported compression algorithm: ' + segment.algorithm, data: null };
  const data = segment.data;
  if (!(data instanceof Uint8Array)) throw new TypeError('Compressed segment bytes must be a Uint8Array');
  const cached = storedChecks.get(data);
  if (cached && cached.checksum === segment.storedChecksum) return { problem: cached.problem, data };
  const problem = crc32(data) === segment.storedChecksum ? null : 'Compressed bytes checksum does not match';
  storedChecks.set(data, { checksum: segment.storedChecksum, problem });
  return { problem, data };
}
export function segmentProblem(segment: CompressedSegment) { return inspectSegment(segment).problem; }
const decoded = new WeakMap<Uint8Array, Uint8Array<ArrayBuffer>>();
export function unpackSegment(segment: CompressedSegment, label: string) {
  const { problem, data } = inspectSegment(segment);
  requireCore(!problem && data, 'SEGMENT_CHECKSUM_MISMATCH', label + ': ' + problem, { section: label });
  requireCore(codec, 'COMPRESSION_NOT_READY', 'Load the native compression codec before reading');
  let result = decoded.get(data);
  if (!result) {
    try { result = new Uint8Array(codec.decompress(data)); }
    catch (cause) {
      const message = cause !== null && typeof cause === 'object' && 'message' in cause ? cause.message : undefined;
      throw new CoreError('SEGMENT_DECOMPRESSION_FAILED', label + ': zstd decompression failed: ' + message, { section: label });
    }
    decoded.set(data, result);
  }
  requireCore(result.length === segment.rawSize && crc32(result) === segment.checksum,
    'SEGMENT_CHECKSUM_MISMATCH', label + ': original size/checksum does not match', { section: label });
  return result;
}
