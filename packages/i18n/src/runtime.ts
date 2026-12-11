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

// Vite and Node can load this module separately while sharing the i18next instance.
if (!i18n.isInitialized) {
  i18n.init({
    resources: {
      en: { common: enCommon, collab: enCollab, ui: enUi, ove: enOve, editorControls: enEditorControls },
      zh: { common: zhCommon, collab: zhCollab, ui: zhUi, ove: zhOve, editorControls: zhEditorControls },
    },
    lng: 'en',
    fallbackLng: 'en', supportedLngs: ['zh', 'en'], defaultNS: 'common',
    initAsync: false, showSupportNotice: false,
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
}

export { i18n };
export { errorDisplayMessage, algorithmErrorDetail } from './errorDisplay.ts';
// Resolve the active language at call time, including non-React formatters.
export const t: typeof i18n.t = i18n.t.bind(i18n);
export const getLanguage = () => i18n.resolvedLanguage;
