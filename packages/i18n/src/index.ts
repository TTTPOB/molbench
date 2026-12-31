import { initReactI18next } from 'react-i18next';
import { i18n, t, getLanguage, errorDisplayMessage, algorithmErrorDetail, localizedError } from './runtime.ts';
import { detectLanguage, readPreference, rememberLanguage, type Language } from './language.ts';

// Attach browser/React capabilities to the same initialized translation instance.
i18n.use(initReactI18next);
initReactI18next.init(i18n);
i18n.changeLanguage(detectLanguage(globalThis.navigator, readPreference()));
function updateDocumentLanguage(language: string | undefined) {
  if (globalThis.document) document.documentElement.lang = language ?? '';
}
updateDocumentLanguage(i18n.resolvedLanguage);
i18n.on('languageChanged', updateDocumentLanguage);

export { i18n, t, getLanguage, errorDisplayMessage, algorithmErrorDetail, localizedError };
export { useTranslation, withTranslation } from 'react-i18next';
export function setLanguage(language: Language) {
  rememberLanguage(language);
  return i18n.changeLanguage(language);
}
