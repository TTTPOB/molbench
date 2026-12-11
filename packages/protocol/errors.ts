export type FailureDetails = Record<string, unknown> & { path?: string };

export class CoordinateError extends RangeError {
  code: string;
  params: unknown;
  details: FailureDetails;
  constructor(code: string, details: FailureDetails = {}, params: unknown = {}) {
    super(code); this.name = 'CoordinateError'; this.code = code; this.params = params; this.details = details;
  }
}

/** Business rejections contain data only; presentation belongs to the consumer. */
export function businessError(code: string, params: unknown = {}, details: FailureDetails = {}) {
  return Object.assign(code.startsWith('COORDINATE_') ? new CoordinateError(code, details, params) : new Error(code), { code, params, details });
}

export function fail(code: string, details: FailureDetails, params: unknown = {}): never {
  throw businessError(code, params, details);
}

export function fieldPath(prefix: string, path: string) {
  return !prefix ? path : !path ? prefix : prefix + (path.startsWith('[') ? '' : '.') + path;
}

/** Attach context at the caller that knows the containing field and entity identity. */
export function failureContext<Value>(path: string, identity: Record<string, unknown>, validate: () => Value): Value {
  try { return validate(); }
  catch (error) {
    if (error !== null && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
      const details = 'details' in error && error.details !== null && typeof error.details === 'object' ? error.details : {};
      const childPath = 'path' in details && typeof details.path === 'string' ? details.path : '';
      Object.assign(error, { details: { ...identity, ...details, path: fieldPath(path, childPath) } });
    }
    throw error;
  }
}

const ALGORITHM_BUSINESS_CODES = new Set([
  'EXTERNAL_REQUESTS_DISABLED',
  'COORDINATE_INVALID_AGENT_RANGE',
  'COORDINATE_EMPTY_RANGE',
  'COORDINATE_INVALID_DISPLAY_RANGE',
  'COORDINATE_INVALID_SPAN',
  'COORDINATE_INVALID_BOUNDARY',
  'COORDINATE_INVALID_LOCATION',
  'COORDINATE_INVALID_INSDC',
  'COORDINATE_UNKNOWN_STRAND',
]);

/** Preserve only defined, translated algorithm rejections across existing business-error boundaries. */
export type BusinessError = ReturnType<typeof businessError>;

export function algorithmPolicyError(detail: unknown) {
  if (!detail || typeof detail !== 'object' || !('code' in detail) || typeof detail.code !== 'string' || !ALGORITHM_BUSINESS_CODES.has(detail.code)) return null;
  return businessError(detail.code, 'params' in detail ? detail.params : undefined,
    'details' in detail && detail.details !== null && typeof detail.details === 'object' ? { ...detail.details } : {});
}

/** One public error DTO for HTTP, replay results and viewport state. */
export function businessErrorData(error: unknown, fallbackCode = 'OPERATION_FAILED') {
  const object = error !== null && (typeof error === 'object' || typeof error === 'function') ? error : {};
  const code = 'code' in object && typeof object.code === 'string' ? object.code : undefined;
  const params = 'params' in object ? object.params : undefined;
  const details: Record<string, unknown> = 'details' in object && object.details !== null && typeof object.details === 'object' ? { ...object.details } : {};
  const message = 'message' in object && typeof object.message === 'string' ? object.message : undefined;
  return { code: code || fallbackCode, params: params || {}, details: { ...details,
    ...(message && message !== code ? { diagnostic: message } : {}) } };
}
