import React from 'react';
import { MenuItem, Select } from '@mui/material';
import { setLanguage, useTranslation } from '@molbench/i18n';

export default function LanguageSelector() {
  const { t, i18n } = useTranslation('common');
  return <Select variant="standard" disableUnderline value={i18n.resolvedLanguage}
    onChange={event => {
      const language = event.target.value;
      if (language === 'zh' || language === 'en') setLanguage(language);
    }}
    renderValue={language => language === 'zh' ? t('collab:business.LANGUAGE_NATIVE_ZH') : t('collab:business.LANGUAGE_SHORT_EN')}
    inputProps={{ 'aria-label': t('language') }} sx={{
      fontSize: 12, height: 26, color: 'text.secondary',
      '& .MuiSelect-select': { padding: '3px 20px 3px 4px', minHeight: 20, lineHeight: '20px', boxSizing: 'border-box' },
      '& .MuiSelect-icon': { fontSize: 18, right: 0 },
    }}>
    <MenuItem value="zh">{t('collab:business.LANGUAGE_NATIVE_ZH')}</MenuItem>
    <MenuItem value="en">{t('collab:business.LANGUAGE_NATIVE_EN')}</MenuItem>
  </Select>;
}
