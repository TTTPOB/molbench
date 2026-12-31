import i18n from 'i18next';
import enCommon from './locales/en/common.json' with { type: 'json' };
import zhCommon from './locales/zh/common.json' with { type: 'json' };
import enCollab from './locales/en/collab.json' with { type: 'json' };
import zhCollab from './locales/zh/collab.json' with { type: 'json' };
import enUi from './locales/en/ui.json' with { type: 'json' };
import zhUi from './locales/zh/ui.json' with { type: 'json' };
import enOve from './locales/en/ove.json' with { type: 'json' };
import zhOve from './locales/zh/ove.json' with { type: 'json' };
import enEditorControls from './locales/en/editorControls.json' with { type: 'json' };
import zhEditorControls from './locales/zh/editorControls.json' with { type: 'json' };

import type { ErrorCode } from '@molbench/protocol/errors';
import enDemo from './locales/en/demo.json' with { type: 'json' };
import zhDemo from './locales/zh/demo.json' with { type: 'json' };

// Reuse UI copy by value. Both locales must cover every code, including non-UI callers.
function businessMessages(collab: typeof enCollab | typeof zhCollab, common: typeof enCommon | typeof zhCommon,
  ui: typeof enUi | typeof zhUi, demo: typeof enDemo | typeof zhDemo) {
  return { ...collab.business, ...collab.libraryApi,
    BACKGROUND_TASK_FAILED: common.loadingState.calculationFailed,
    TASK_DRAFT_ACTIVE: ui.taskDraft.otherTask,
    VIEWPORT_TAKEN_OVER: collab.sessionViewport.takenOver,
    DOCUMENT_SESSIONS_TARGET_ALREADY_OPEN: collab.documentSessions.targetAlreadyOpen,
    WORKBENCH_BUSY: collab.workbenchContext.busy,
    NO_DOWNSTREAM_STEPS: collab.scheme.noDownstream,
    MATERIAL_NOT_PENDING_RECOMPUTE: collab.scheme.notPending,
    KEEP_CURRENT_VERSION_UNAVAILABLE: collab.scheme.keepCurrentNeedsProduct,
    KEEP_CURRENT_VERSION_INPUT_CHANGED: collab.scheme.inputChanged,
    HISTORY_CONSENT_REQUIRES_SAVED_PROJECT: collab.historyDecision.saveRequired,
    OPERATION_PRODUCT_CONTENT_READ_ONLY: collab.inputImpact.readOnly,
    SHARED_RESOLVE_DRAFT: collab.shared.resolveDraft,
    DESCRIPTION_PENDING_REVIEW: ui.project_description_review_pending,
    DEMO_OPERATION_UNAVAILABLE: demo.errors.operationUnavailable,
    DEMO_ALGORITHM_UNAVAILABLE: demo.errors.algorithmUnavailable,
    CLI_LIBRARY_ROOT_SELECTION: collab.cliLibrary.rootSelection,
    LINK_INVALID_TARGET: collab.cliLink.invalidTarget,
    LINK_FILE_ROOT_REQUIRED: collab.cliLink.rootRequired,
    LINK_TARGET_NOT_FOUND: collab.cliLink.targetNotFound,
    LINK_SEQUENCE_REQUIRED: collab.cliLink.sequenceRequired,
    INVALID_DELIMITED_FILE_FORMAT: ui.inputErrors.delimitedFormat,
    MIXED_FILE_DELIMITERS: ui.inputErrors.mixedDelimiters,
    EMPTY_FILE: ui.inputErrors.emptyFile,
    FILE_HEADERS_MISSING: ui.inputErrors.headersMissing,
    INCONSISTENT_FILE_COLUMNS: ui.inputErrors.columnsDiffer,
    UNKNOWN_OPERATION: collab.sessionViewport.operationNotExecuted,
    INVALID_SELECTION: collab.sessionViewport.operationNotExecuted,
    OPERATION_FAILED: collab.sessionViewport.operationNotExecuted,
    SESSION_NOT_FOUND: collab.workspaceSessions.notFound,
    NCBI_RESPONSE_INVALID: ui.ncbiResponseLoadFailed,
    REPOSITORY_CATALOGUE_INVALID: ui.repositoryCatalogueLoadFailed,
  } satisfies Record<ErrorCode, string>;
}

// Vite and Node can load this module separately while sharing the i18next instance.
if (!i18n.isInitialized) {
  i18n.init({
    resources: {
      en: { common: enCommon, collab: { ...enCollab, business: businessMessages(enCollab, enCommon, enUi, enDemo) }, ui: enUi, ove: enOve, editorControls: enEditorControls },
      zh: { common: zhCommon, collab: { ...zhCollab, business: businessMessages(zhCollab, zhCommon, zhUi, zhDemo) }, ui: zhUi, ove: zhOve, editorControls: zhEditorControls },
    },
    lng: 'en',
    fallbackLng: 'en', supportedLngs: ['zh', 'en'], defaultNS: 'common',
    initAsync: false, showSupportNotice: false,
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
}

export { i18n };
export { errorDisplayMessage, algorithmErrorDetail, localizedError } from './errorDisplay.ts';
// Resolve the active language at call time, including non-React formatters.
export const t: typeof i18n.t = i18n.t.bind(i18n);
export const getLanguage = () => i18n.resolvedLanguage;
