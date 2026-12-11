export const LANGUAGE_STORAGE_KEY = 'molbench.language';

export type Language = 'zh' | 'en';
type BrowserLanguages = { languages?: readonly string[]; language?: string };

export function detectLanguage(navigator: BrowserLanguages | undefined = globalThis.navigator, preference?: string | null): Language {
  if (preference === 'zh' || preference === 'en') return preference;
  const languages = navigator?.languages?.length ? navigator.languages : [navigator?.language];
  for (const language of languages) {
    const base = language?.toLowerCase().split('-')[0];
    if (base === 'zh' || base === 'en') return base;
  }
  return 'en';
}

export function readPreference() {
  try { return globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY); }
  catch { return null; } // Storage can be disabled by browser privacy settings.
}

export function rememberLanguage(language: Language) {
  try { globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, language); }
  catch { /* Language switching still works when storage is unavailable. */ }
}
