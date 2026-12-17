import type { Molecule, SequenceExportResponse } from '@molbench/protocol/schema';
import { decodeBase64 } from '@molbench/protocol/bytes';
import { businessError, algorithmPolicyError } from '@molbench/protocol/errors';
import { readAlgorithmJson, readAlgorithmError } from './error2String.ts';
import { hasSequence } from './sequenceValidation.ts';

export type AlgorithmRequest = (path: string, options: RequestInit) => Promise<Response>;
type RequestOptions = { request?: AlgorithmRequest; signal?: AbortSignal };
export type ParsedSequenceFile = Awaited<ReturnType<typeof parseSequenceBytes>>;

/** Decode user bytes once at the Python file boundary; never reinterpret them in JS. */
export async function readSequenceFile(blob: Blob, fileName: string, { request = fetch, signal }: RequestOptions = {}) {
  const body = new FormData();
  body.append('file', blob, fileName);
  let response: Response;
  try { response = await request('/api/read_sequence_file', { method: 'POST', body, signal }); }
  catch (cause) { signal?.throwIfAborted(); throw businessError('SEQUENCE_READ_UNAVAILABLE', { name: fileName }, { cause }); }
  if (!response.ok) {
    const { detail } = await readAlgorithmError(response, 'read_sequence_file');
    if (response.status === 503) throw businessError('SEQUENCE_READ_UNAVAILABLE', { name: fileName });
    throw algorithmPolicyError(detail) || businessError('SEQUENCE_PARSE_FAILED', { name: fileName });
  }
  const result = await readAlgorithmJson(response, 'read_sequence_file', 'SequenceReadResponse');
  if (!Array.isArray(result.sequences) || !Array.isArray(result.metadataLosses)
    || !result.sequences.every(hasSequence)) {
    throw businessError('ALGORITHM_RESPONSE_INVALID', { status: response.status });
  }
  return { sequences: result.sequences, metadataLosses: result.metadataLosses };
}

export async function parseSequenceBytes(bytes: Uint8Array, fileName: string, options: RequestOptions = {}) {
  const result = await readSequenceFile(new Blob([new Uint8Array(bytes)]), fileName, options);
  if (result.sequences.length !== 1) throw businessError('INVALID_SEQUENCE_RECORD_COUNT', { count: result.sequences.length, name: fileName });
  return { sequence: result.sequences[0], metadataLosses: result.metadataLosses };
}

export function parseSequenceBase64(base64: string, fileName: string, options: RequestOptions = {}): Promise<ParsedSequenceFile> {
  return parseSequenceBytes(decodeBase64(base64), fileName, options);
}

/** Standard files are exports, not the native backup or a second molecule representation. */
export async function exportSequence(sequence: Molecule, format: 'genbank' | 'fasta', { request = fetch }: RequestOptions = {}): Promise<Required<SequenceExportResponse>> {
  let response: Response;
  try {
    response = await request('/api/export_sequence', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sequence, format }) });
  } catch (cause) {
    throw businessError('SEQUENCE_EXPORT_UNAVAILABLE', { format }, { cause });
  }
  if (!response.ok) {
    const { detail, body } = await readAlgorithmError(response, 'export_sequence');
    if (response.status === 503) throw businessError('SEQUENCE_EXPORT_UNAVAILABLE', { format });
    throw algorithmPolicyError(detail) || businessError('SEQUENCE_EXPORT_FAILED', { format, reason: JSON.stringify(detail ?? body) });
  }
  const result = await readAlgorithmJson(response, 'export_sequence', 'SequenceExportResponse');
  if (typeof result.text !== 'string' || !Array.isArray(result.omissions)) throw businessError('ALGORITHM_RESPONSE_INVALID', { status: response.status });
  return { text: result.text, omissions: result.omissions };
}
