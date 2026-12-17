import i18n from 'i18next';

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};

const DISPLAY_KEYS: Record<string, string> = {
  BACKGROUND_TASK_FAILED: 'common:loadingState.calculationFailed',
  ROOT_MARKER_INVALID: 'collab:libraryApi.ROOT_MARKER_INVALID',
  ROOT_IDENTITY_EXPIRED: 'collab:libraryApi.ROOT_IDENTITY_EXPIRED',
  ROOT_EPHEMERAL: 'collab:libraryApi.ROOT_EPHEMERAL',
  ROOT_EXPECTED_ID: 'collab:libraryApi.ROOT_EXPECTED_ID',
  ROOT_PATH_INVALID: 'collab:libraryApi.ROOT_PATH_INVALID',
  ROOT_NOT_ATTACHED: 'collab:libraryApi.ROOT_NOT_ATTACHED',
  ROOT_INVALID: 'collab:libraryApi.ROOT_INVALID',
  ROOT_MOUNT_INVALID: 'collab:libraryApi.ROOT_MOUNT_INVALID',
  LIBRARY_UNAVAILABLE: 'collab:libraryApi.LIBRARY_UNAVAILABLE',
  ROOT_FILE_INVALID: 'collab:libraryApi.ROOT_FILE_INVALID',
  ROOT_FILE_SIZE_MISMATCH: 'collab:libraryApi.ROOT_FILE_SIZE_MISMATCH',
  BINARY_CONTENT_TYPE_REQUIRED: 'collab:libraryApi.BINARY_CONTENT_TYPE_REQUIRED',
  LIBRARY_MANIFEST_INVALID: 'collab:libraryApi.LIBRARY_MANIFEST_INVALID',
  LIBRARY_SEARCH_INVALID_LIMIT: 'collab:libraryApi.LIBRARY_SEARCH_INVALID_LIMIT',
  LIBRARY_FOLDER_REQUIRES_ONE_ROOT: 'collab:libraryApi.LIBRARY_FOLDER_REQUIRES_ONE_ROOT',
  LIBRARY_EXTRACTION_FAILED: 'collab:libraryApi.LIBRARY_EXTRACTION_FAILED',
  LIBRARY_OPERATION_FAILED: 'collab:libraryApi.LIBRARY_OPERATION_FAILED',
  LIBRARY_WORKER_STOPPED: 'collab:libraryApi.LIBRARY_WORKER_STOPPED',
  LIBRARY_CLOSED: 'collab:libraryApi.LIBRARY_CLOSED',
  INVALID_PRIMER_SEQUENCE: 'ui:manualPrimer.invalidDna', INVALID_PRIMER_WINDOW: 'ui:manualPrimer.invalidWindow',
  PRIMER_SHORTER_THAN_WINDOW: 'ui:manualPrimer.tooShort', INVALID_PRIMER_GEOMETRY: 'ui:manualPrimer.invalidGeometry',
  UNSUPPORTED_GENBANK_QUALIFIER: 'ui:inputErrors.qualifierUnsupported', INVALID_RESTRICTION_SOURCE: 'ui:inputErrors.restrictionSourceRequired',
  SEARCH_MISSING_QUERY: 'collab:search.missingQuery',
  SEARCH_INVALID_TYPE: 'collab:search.invalidType',
  SEARCH_INVALID_DIRECTION: 'collab:search.invalidDirection',
  SEARCH_INVALID_MOTIF: 'collab:search.invalidMotif',
  SEARCH_INVALID_MISMATCHES: 'collab:search.invalidMismatches',
  SEARCH_EXCESSIVE_MISMATCHES: 'collab:search.excessiveMismatches',
  SEARCH_IUPAC_MISMATCHES: 'collab:search.iupacMismatches',
  SEARCH_PROTEIN_EXCLUDED: 'collab:search.proteinExcluded',
  DRAFT_ACTIVE: 'collab:business.CORE_DRAFT_ACTIVE',
  DRAFT_TARGET_MISMATCH: 'collab:business.CORE_DRAFT_TARGET_CHANGED',
  MISSING_TARGET: 'collab:business.CORE_SEQUENCE_MISSING',
  INVALID_HISTORY_CURSOR: 'collab:business.CORE_HISTORY_CURSOR_UNAVAILABLE',
  DRAFT_RESOLUTION_REQUIRED: 'collab:business.CORE_RESOLVE_DRAFT_BEFORE_NAVIGATION',
  EMPTY_DRAFT: 'collab:business.CORE_EMPTY_DRAFT',
  CANDIDATE_REQUIRED: 'collab:business.CORE_CHOOSE_CANDIDATE',
  MISSING_CANDIDATE: 'collab:business.CORE_CANDIDATE_MISSING',
  INVALID_OPEN_CANDIDATE: 'collab:business.CORE_CHOOSE_OPEN_CANDIDATE',
  EMPTY_EDIT: 'collab:business.CORE_EMPTY_EDIT',
  DANGLING_PRIMER: 'collab:business.DANGLING_PRIMER_REFERENCE',
  TASK_DRAFT_ACTIVE: 'ui:taskDraft.otherTask',
  INVALID_HISTORY_ENTRY: 'collab:business.CORE_HISTORY_TYPE_INVALID',
  REDO_SAVE_REQUIRED: 'collab:business.CORE_SAVE_BEFORE_REDO_TRUNCATION',
  FILE_READ_FAILED: 'ui:inputErrors.readFileFailed',
  FILE_READ_ABORTED: 'ui:inputErrors.readAborted',
  SEQUENCE_FORMAT_UNSUPPORTED: 'ui:inputErrors.sequenceFormatUnsupported',
  INVALID_SEQUENCE_RECORD_COUNT: 'ui:inputErrors.sequenceRecordCount',
  SEQUENCE_PARSE_FAILED: 'ui:inputErrors.sequenceParseFailed',
  SEQUENCE_LOCATION_TAG_MISSING: 'ui:inputErrors.sequenceLocationMissing',
  VERIFICATION_SEQUENCE_NOT_FOUND: 'ui:verificationImport.sequenceMissing',
  VERIFICATION_FILES_REQUIRED: 'ui:verificationImport.noFiles',
  VERIFICATION_FILE_NAME_REQUIRED: 'ui:verificationImport.nameMissing',
  VERIFICATION_FILE_FORMAT_UNSUPPORTED: 'ui:verificationImport.unsupportedFormat',
  DUPLICATE_VERIFICATION_FILE: 'ui:verificationImport.duplicateFile',
  INVALID_VERIFICATION_FILE_BASE64: 'ui:verificationImport.invalidBase64',
  VERIFICATION_ATTACHMENT_NOT_FOUND: 'ui:verificationImport.attachmentMissing',
  VERIFICATION_BASECALLS_MISSING: 'ui:verificationImport.basecallsMissing',
  INVALID_VERIFICATION_ALIGNMENT: 'ui:verificationImport.invalidAlignment',
  VIEWPORT_TAKEN_OVER: 'collab:sessionViewport.takenOver', SESSION_DISCONNECTED: 'collab:sessionViewport.disconnected',
  SESSION_REQUEST_FAILED: 'collab:sessionViewport.requestFailed', SESSION_STATE_UNREADABLE: 'collab:sessionViewport.stateUnreadable',
  SESSION_NOT_FOUND: 'collab:workspaceSessions.notFound',
  INVALID_SESSION_ID: 'collab:workspaceSessions.invalidId',
  SESSION_IN_USE: 'collab:workspaceSessions.inUse',
  DOCUMENT_SESSIONS_TARGET_ALREADY_OPEN: 'collab:documentSessions.targetAlreadyOpen',
  WORKBENCH_UNINITIALIZED: 'collab:workbenchContext.uninitialized', WORKBENCH_BUSY: 'collab:workbenchContext.busy',
  NO_DOWNSTREAM_STEPS: 'collab:scheme.noDownstream', MATERIAL_NOT_PENDING_RECOMPUTE: 'collab:scheme.notPending',
  KEEP_CURRENT_VERSION_UNAVAILABLE: 'collab:scheme.keepCurrentNeedsProduct', KEEP_CURRENT_VERSION_INPUT_CHANGED: 'collab:scheme.inputChanged', NO_DRAFT: 'collab:business.CORE_NO_DRAFT',
  HISTORY_CONSENT_REQUIRES_SAVED_PROJECT: 'collab:historyDecision.saveRequired',
  INPUT_IMPACT_CONFIRMATION_REQUIRED: 'collab:inputImpact.required', OPERATION_PRODUCT_CONTENT_READ_ONLY: 'collab:inputImpact.readOnly',
  REDO_TRUNCATION_REQUIRED: 'collab:historyDecision.redoRequired', HISTORY_CAPACITY_REQUIRED: 'collab:historyDecision.trimRequired',
  WORKBENCH_CREATE_RUNTIME_UNCOMMITTED_DESCRIPTION: 'collab:workbenchCreateRuntime.uncommittedDescription',
  WORKBENCH_EDITS_FINISH_DRAFT: 'collab:workbenchEdits.finishDraft', WORKBENCH_EDITS_STALE_BINDING: 'collab:workbenchEdits.staleBinding',
  DOCUMENT_SESSIONS_SELECT_PROJECT: 'collab:documentSessions.selectProject',
  WORKBENCH_COMMANDS_RESOLVE_DRAFT_BEFORE_PREVIEW: 'collab:workbenchCommands.resolveDraftBeforePreview',
  WORKBENCH_COMMANDS_INVALID_COMBINED_PRIMER_CHANGE: 'collab:workbenchCommands.invalidCombinedPrimerChange',
  WORKBENCH_COMMANDS_ATTACHMENT_MODE: 'collab:workbenchCommands.attachmentMode',
  WORKBENCH_COMMANDS_RESOLVE_DRAFT_BEFORE_REPLAY: 'collab:workbenchCommands.resolveDraftBeforeReplay',
  WORKBENCH_COMMANDS_PROJECT_CHANGED: 'collab:workbenchCommands.projectChanged', STALE_PREVIEW: 'collab:workbenchCommands.projectChanged',
  WORKBENCH_COMMANDS_RESOLVE_DRAFT_BEFORE_RECOMPUTE: 'collab:workbenchCommands.resolveDraftBeforeRecompute',
  WORKBENCH_COMMANDS_STALE_CANDIDATES: 'collab:workbenchCommands.staleCandidates',
  WORKBENCH_COMMANDS_RESOLVE_DRAFT_BEFORE_DESIGN: 'collab:workbenchCommands.resolveDraftBeforeDesign',
  SHARED_RESOLVE_DRAFT: 'collab:shared.resolveDraft',
  WORKBENCH_COMMANDS_NOT_PRIMER_CANDIDATE: 'collab:workbenchCommands.notPrimerCandidate',
  WORKBENCH_COMMANDS_MISSING_CANDIDATE_PRIMER: 'collab:workbenchCommands.missingCandidatePrimer',
  WORKBENCH_COMMANDS_INVALID_PRIMER: 'collab:workbenchCommands.invalidPrimer',
  WORKBENCH_COMMANDS_RESOLVE_DRAFT_BEFORE_SEQUENCING: 'collab:workbenchCommands.resolveDraftBeforeSequencing',
  SEQUENCING_UPLOAD_PENDING_REVIEW: 'ui:sequencing_upload_pending_review',
  DESCRIPTION_PENDING_REVIEW: 'ui:project_description_review_pending',
  WORKBENCH_COMMANDS_ALIGNMENT_STALE: 'collab:workbenchCommands.alignmentStale', STALE_VERIFICATION: 'collab:workbenchCommands.alignmentStale',
  WORKBENCH_COMMANDS_INVALID_PRIMERS: 'collab:workbenchCommands.invalidPrimers',
  WORKBENCH_COMMANDS_TEMPLATE_CHANGED: 'collab:workbenchCommands.templateChanged',
  WORKBENCH_COMMANDS_DISCONNECTED_OPERATION: 'collab:workbenchCommands.disconnectedOperation',
  DEMO_OPERATION_UNAVAILABLE: 'demo:errors.operationUnavailable',
  DEMO_ALGORITHM_UNAVAILABLE: 'demo:errors.algorithmUnavailable',
};

const FILE_DISPLAY_KEYS: Record<string, string> = {
  MATERIAL_REQUEST_FAILED: 'collab:materialFileErrors.readFailed',
};

/** Translate at render time so an already visible failure follows the viewport language. */
export function errorDisplayMessage(value: unknown): string {
  const error = record(value);
  if (!error.code) return String(error.message || value || '');
  const code = String(error.code);
  const params: Record<string, unknown> = { ...record(error.params), code };
  const details = record(error.details);
  if (code === 'OVERLAP_PCR_UNSUPPORTED') return algorithmErrorDetail({ ...error, ...params }) || '';
  if (params.nativeFileName && code === 'ARCHIVE_KIND_MISMATCH' && typeof details.expectedKind === 'string') {
    const extension = details.actualKind === 'project' ? '.mbproj' : details.actualKind === 'molecule' ? '.mbmol' : null;
    if (extension) return i18n.t('collab:sessionViewport.nativeFileWrongExtension', { name: params.nativeFileName, extension, code });
  }
  if (params.nativeFileName) return i18n.t('collab:sessionViewport.nativeFileInvalid', { name: params.nativeFileName, code: code });
  if (code === 'INVALID_MANUAL_PRIMER') return errorDisplayMessage(params.reason);
  if (code === 'HUMAN_EDIT_PENDING' && params.browserDisconnected) return i18n.t('collab:sessionViewport.humanPageDisconnected', { ...params, retryAfterSeconds: Math.ceil(Number(params.retryAfterMs) / 1000) });
  if (['ALGORITHM_HTTP_FAILED', 'ALGORITHM_REQUEST_FAILED', 'REPLAY_ALGORITHM_FAILED', 'REPLAY_NO_MATCHING_PRODUCT', 'OPERATION_FAILED'].includes(code)) {
    const diagnostic = code === 'ALGORITHM_HTTP_FAILED' ? params.detail
      : code === 'ALGORITHM_REQUEST_FAILED' ? params.v1
        : code === 'OPERATION_FAILED' ? details.diagnostic : details.detail ?? details.diagnostic;
    const category = code === 'OPERATION_FAILED'
      ? i18n.t('collab:sessionViewport.operationNotExecuted', { code: code })
      : i18n.t('collab:business.' + code, params);
    const reason = ['PRIMER_HOMOLOGY_UNAVAILABLE', 'OVERLAP_PCR_UNSUPPORTED'].includes(String(record(diagnostic).code)) ? algorithmErrorDetail(diagnostic)
      : typeof diagnostic === 'string' ? diagnostic : JSON.stringify(diagnostic);
    return diagnostic === undefined || diagnostic === '' ? category : category + '\n' + reason;
  }
  if (params.detail !== undefined) params.detail = algorithmErrorDetail(params.detail);
  if (code === 'UNSUPPORTED_GENBANK_QUALIFIER' && !params.name) params.name = i18n.t('ui:inputErrors.annotation');
  if (code === 'FILE_READ_FAILED' && !params.reason) return i18n.t('ui:inputErrors.readTextFailed');
  if (code === 'REFERENCE_FILE_INACCESSIBLE' && typeof params.reason === 'string') {
    params.reason = i18n.t('collab:projectReferences.reasons.' + params.reason, { defaultValue: params.reason });
  }
  const message = i18n.t((params.fileName ? FILE_DISPLAY_KEYS[code] : undefined) || DISPLAY_KEYS[code] || 'collab:business.' + code, { ...params,
    defaultValue: i18n.t('collab:sessionViewport.operationNotExecuted', { code: code }) });
  if (code.startsWith('REFERENCE_') && Array.isArray(details.pathChain)) {
    const chain = details.pathChain.map(entry => {
      const { rootLabel, path } = record(entry);
      return typeof path === 'string' ? (typeof rootLabel === 'string' ? rootLabel + '/' : '') + path : '';
    }).filter(Boolean);
    if (chain.length) return message + '\n' + chain.join(' → ');
  }
  return message;
}

const primerLimits: Record<string, string> = {
  iupac_dna: 'collab:business.PRIMER_LIMIT_IUPAC_DNA',
  pcr: 'collab:business.PRIMER_LIMIT_PCR',
  crispr: 'collab:business.PRIMER_LIMIT_CRISPR',
  thermodynamics: 'collab:business.PRIMER_LIMIT_THERMODYNAMICS',
  primer_bindings: 'collab:business.PRIMER_LIMIT_BINDINGS',
};

export function algorithmErrorDetail(value: unknown, primerName?: string): string | undefined {
  const detail = record(value);
  if (detail.code === 'OVERLAP_PCR_UNSUPPORTED') {
    const reasons: Record<string, string> = { primer_pair: 'OVERLAP_PCR_PRIMER_PAIR', linear_only: 'OVERLAP_PCR_LINEAR_ONLY',
      terminal_binding: 'OVERLAP_PCR_TERMINAL_BINDING', recorded_binding: 'OVERLAP_PCR_RECORDED_BINDING' };
    const key = reasons[String(detail.reason)];
    if (key) return i18n.t('collab:business.' + key);
  }
  if (detail?.code === 'EXTERNAL_REQUESTS_DISABLED' || detail?.code === 'PRIMER_HOMOLOGY_UNAVAILABLE') return errorDisplayMessage(detail);
  if (detail?.code === 'PRIMER_SEQUENCE_UNSUPPORTED' && primerLimits[String(detail.limit)]) {
    const positions = detail.empty ? i18n.t('collab:business.PRIMER_SEQUENCE_EMPTY')
      : (Array.isArray(detail.offending) ? detail.offending : []).map(item => i18n.t('collab:business.PRIMER_SEQUENCE_POSITION', record(item))).join(', ');
    const message = i18n.t('collab:business.PRIMER_SEQUENCE_UNSUPPORTED', {
      primer: primerName || detail.primer, positions, limit: i18n.t(primerLimits[String(detail.limit)]),
    });
    return detail.minimum_annealing === undefined ? message : message + ' ' + i18n.t('collab:business.PRIMER_CONCRETE_SEGMENT_SHORT', { length: detail.concrete_3prime_length, minimum: detail.minimum_annealing });
  }
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(item => record(item).msg || JSON.stringify(item)).join('; ');
  return typeof detail.message === 'string' ? detail.message : JSON.stringify(value);
}
