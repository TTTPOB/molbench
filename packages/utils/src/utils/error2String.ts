import { t, algorithmErrorDetail, errorDisplayMessage } from '@molbench/i18n/runtime';
import { businessError } from '@molbench/protocol/errors';
import { readCanonicalDto } from '@molbench/protocol/messageCodec';

type AlgorithmHttpResponse = Pick<Response, 'text' | 'status' | 'headers' | 'ok'>;
type AlgorithmMessage = Parameters<typeof readCanonicalDto>[0];
type AlgorithmResponseContext = { status: number; operation: string; contentType?: string | null; body?: string };

function invalidResponse(context: AlgorithmResponseContext, cause: unknown) {
  const { status, ...details } = context;
  const error = businessError('ALGORITHM_RESPONSE_INVALID', { status }, details);
  error.cause = cause;
  return error;
}

async function readAlgorithmBody(response: AlgorithmHttpResponse, operation: string) {
  const body = await response.text();
  const context = { status: response.status, operation, contentType: response.headers.get('content-type'), body };
  try { const value: unknown = JSON.parse(body); return { value, context }; }
  catch (cause) { throw invalidResponse(context, cause); }
}

/** Fetch and already decoded HTTP clients share one schema check and failure mapping. */
export function validateAlgorithmResponse<Name extends AlgorithmMessage>(message: Name, data: unknown, context: AlgorithmResponseContext) {
  try { return readCanonicalDto(message, data); }
  catch (cause) { throw invalidResponse(context, cause); }
}

/** Successful algorithm bodies are checked against their declared generated message. */
export async function readAlgorithmJson<Name extends AlgorithmMessage>(response: AlgorithmHttpResponse, operation: string, message: Name) {
  const { value, context } = await readAlgorithmBody(response, operation);
  if (!response.ok) throw invalidResponse(context, new Error('Expected a successful algorithm response'));
  return validateAlgorithmResponse(message, value, context);
}

/** Preserve non-success refusal details for each caller's existing policy/context mapper. */
export async function readAlgorithmError(response: AlgorithmHttpResponse, operation: string) {
  const { value, context } = await readAlgorithmBody(response, operation);
  if (response.ok) throw invalidResponse(context, new Error('Expected an algorithm refusal'));
  const detail = value !== null && typeof value === 'object' && 'detail' in value ? value.detail : undefined;
  return { body: value, detail };
}

const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
export default function error2String(value: unknown) {
  if (!object(value)) return typeof value === 'string' && value ? value : t('ui:inputErrors.serverError');
  const error = value;
  const message = typeof error.message === 'string' ? error.message : undefined;
  if (error.code === 'ALGORITHM_RESPONSE_INVALID') return errorDisplayMessage(error);
  if (error.code === 'ERR_NETWORK') return t('ui:inputErrors.networkError');
  if (!object(error.response)) return message || t('ui:inputErrors.serverError');
  const response = error.response;
  const detail = object(response.data) ? response.data.detail : undefined;
  const code = detail && typeof detail === 'object' && 'code' in detail ? detail.code : undefined;
  if (code === 'EXTERNAL_REQUESTS_DISABLED' || code === 'PRIMER_SEQUENCE_UNSUPPORTED' || code === 'PRIMER_HOMOLOGY_UNAVAILABLE') return algorithmErrorDetail(detail);
  if (typeof detail === 'string' && detail) return detail;
  if (detail && typeof detail === 'object') {
    const summary = Array.isArray(detail) ? detail.map((item: unknown) => { if (!object(item)) return item; const { input, ...rest } = item; return rest; }) : detail;
    return t('ui:inputErrors.serverErrorDetail', { reason: JSON.stringify(summary, null, 2) });
  }
  return message || t('ui:inputErrors.serverError');
}
