import { getLanguage } from '@molbench/i18n';

export function openUserGuide() {
  window.open(`/guide.html?lang=${getLanguage() ?? 'zh'}`, '_blank', 'noopener,noreferrer');
}
