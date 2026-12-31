import { decodeAlgorithmError, businessError, isErrorCode, type ErrorArgs, type ErrorCode, type ErrorParams } from '@molbench/protocol/errors';
import i18n from 'i18next';

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};

/** For callers that render Error.message directly, keep the same re-translatable data. */
export function localizedError<C extends ErrorCode>(code: C, ...args: ErrorArgs<NoInfer<C>>) {
  const error = businessError(code, ...args);
  error.message = errorDisplayMessage(error);
  return error;
}

/** Translate at render time so an already visible failure follows the viewport language. */
export function errorDisplayMessage(value: unknown): string {
  const error = record(value);
  if (!error.code || ((!isErrorCode(error.code) || (value instanceof Error && !('params' in value))) && error.message)) return String(error.message || value || '');
  const code = String(error.code);
  const params: Record<string, unknown> = { ...record(error.params), code };
  const details = record(error.details);
  if (code === 'PRIMER_SEQUENCE_UNSUPPORTED' && params.limit) return algorithmErrorDetail({ ...params, code }) ?? '';
  if (code === 'OVERLAP_PCR_UNSUPPORTED') return algorithmErrorDetail({ ...error, ...params }) || '';
  if (params.nativeFileName && code === 'ARCHIVE_KIND_MISMATCH' && typeof details.expectedKind === 'string') {
    const extension = details.actualKind === 'project' ? '.mbproj' : details.actualKind === 'molecule' ? '.mbmol' : null;
    if (extension) return i18n.t('collab:sessionViewport.nativeFileWrongExtension', { name: params.nativeFileName, extension, code });
  }
  if (params.nativeFileName) return i18n.t('collab:sessionViewport.nativeFileInvalid', { name: params.nativeFileName, code: code });
  if (code === 'INVALID_MANUAL_PRIMER' && params.reason) return errorDisplayMessage(params.reason);
  if (code === 'HUMAN_EDIT_PENDING' && params.browserDisconnected) return i18n.t('collab:sessionViewport.humanPageDisconnected', { ...params, retryAfterSeconds: Math.ceil(Number(params.retryAfterMs) / 1000) });
  if (['ALGORITHM_HTTP_FAILED', 'ALGORITHM_REQUEST_FAILED', 'REPLAY_ALGORITHM_FAILED', 'REPLAY_NO_MATCHING_PRODUCT', 'OPERATION_FAILED'].includes(code)) {
    const diagnostic = code === 'ALGORITHM_HTTP_FAILED' ? params.detail
      : code === 'ALGORITHM_REQUEST_FAILED' ? params.v1
        : code === 'OPERATION_FAILED' ? details.diagnostic : details.detail ?? details.diagnostic;
    const category = code === 'OPERATION_FAILED'
      ? i18n.t('collab:sessionViewport.operationNotExecuted', { code: code })
      : i18n.t('collab:business.' + code, params);
    const rejection = decodeAlgorithmError(diagnostic);
    const reason = rejection && rejection.code !== 'PRIMER_SEQUENCE_UNSUPPORTED' ? errorDisplayMessage(rejection)
      : typeof diagnostic === 'string' ? diagnostic : JSON.stringify(diagnostic);
    return diagnostic === undefined || diagnostic === '' ? category : category + '\n' + reason;
  }
  if (params.detail !== undefined) params.detail = algorithmErrorDetail(params.detail);
  if (code === 'FILE_READ_FAILED' && !params.reason) return i18n.t('ui:inputErrors.readTextFailed');
  if (code === 'REFERENCE_FILE_INACCESSIBLE' && typeof params.reason === 'string') {
    params.reason = i18n.t('collab:projectReferences.reasons.' + params.reason, { defaultValue: params.reason });
  }
  // Some validation failures occur before the containing record or file is known.
  const unlocated = (code === 'SEQUENCE_NOT_FOUND' && params.sequenceId == null)
    || (code === 'INVALID_PROJECT_ARCHIVE' && !params.name)
    || (code === 'INVALID_HISTORY_ENTRY' && (params.id == null || !params.path))
    || ((code === 'INPUT_SEQUENCE_NOT_FOUND' || code === 'DNA_NOT_FOUND') && params.v0 == null)
    || (code === 'INVALID_ANNOTATION_GEOMETRY' && params.length == null)
    || (code === 'ANNOTATION_VISIBILITY_WRONG_SEQUENCE' && (params.v1 == null || params.v2 == null))
    || (code === 'WORKBENCH_FILES_SAVE_FAILED' && (!params.name || !params.reason));
  const message = i18n.t(params.fileName && code === 'MATERIAL_REQUEST_FAILED' ? 'collab:materialFileErrors.readFailed' : 'collab:business.' + code, { ...params, ...(unlocated ? { context: 'unlocated' } : {}),
    defaultValue: i18n.t('collab:sessionViewport.operationNotExecuted', { code: code }) });
  if (code === 'WORKBENCH_FILES_SAVE_FAILED' && unlocated && params.reason) return message + '\n' + params.reason;
  if (code.startsWith('REFERENCE_') && Array.isArray(details.pathChain)) {
    const chain = details.pathChain.map(entry => {
      const { rootLabel, path } = record(entry);
      return typeof path === 'string' ? (typeof rootLabel === 'string' ? rootLabel + '/' : '') + path : '';
    }).filter(Boolean);
    if (chain.length) return message + '\n' + chain.join(' → ');
  }
  return message;
}

const primerLimits: Record<ErrorParams<'PRIMER_SEQUENCE_UNSUPPORTED'>['limit'], string> = {
  iupac_dna: 'collab:business.PRIMER_LIMIT_IUPAC_DNA',
  pcr: 'collab:business.PRIMER_LIMIT_PCR',
  crispr: 'collab:business.PRIMER_LIMIT_CRISPR',
  thermodynamics: 'collab:business.PRIMER_LIMIT_THERMODYNAMICS',
  primer_bindings: 'collab:business.PRIMER_LIMIT_BINDINGS',
};

export function algorithmErrorDetail(value: unknown, primerName?: string): string | undefined {
  const rejection = decodeAlgorithmError(value);
  if (rejection?.code === 'OVERLAP_PCR_UNSUPPORTED') {
    const reasons = { primer_pair: 'OVERLAP_PCR_PRIMER_PAIR', linear_only: 'OVERLAP_PCR_LINEAR_ONLY',
      terminal_binding: 'OVERLAP_PCR_TERMINAL_BINDING', recorded_binding: 'OVERLAP_PCR_RECORDED_BINDING' };
    return i18n.t('collab:business.' + reasons[rejection.params.reason]);
  }
  if (rejection?.code === 'PRIMER_SEQUENCE_UNSUPPORTED') {
    const detail = rejection.params;
    const positions = detail.empty ? i18n.t('collab:business.PRIMER_SEQUENCE_EMPTY')
      : detail.offending.map(item => i18n.t('collab:business.PRIMER_SEQUENCE_POSITION', item)).join(', ');
    const message = i18n.t('collab:business.PRIMER_SEQUENCE_UNSUPPORTED', {
      primer: primerName || detail.primer, positions, limit: i18n.t(primerLimits[detail.limit]),
    });
    return detail.minimum_annealing === undefined ? message : message + ' ' + i18n.t('collab:business.PRIMER_CONCRETE_SEGMENT_SHORT', { length: detail.concrete_3prime_length, minimum: detail.minimum_annealing });
  }
  if (rejection) return errorDisplayMessage(rejection);
  const detail = record(value);
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(item => record(item).msg || JSON.stringify(item)).join('; ');
  return typeof detail.message === 'string' ? detail.message : JSON.stringify(value);
}
