import { useTranslation } from '@molbench/i18n';
import React from 'react';
import ButtonWithMenu from './ButtonWithMenu';

type MainAppBarProps = { onOpenShortcuts: () => void; onOpenDocumentation: () => void };

function MainAppBar({ onOpenShortcuts, onOpenDocumentation }: MainAppBarProps) {
  const { t } = useTranslation('ui');
  const helpMenu = [
    { display: t('ui:documentation'), onClick: onOpenDocumentation },
    { display: t('collab:shortcuts.title') + ' · F2', onClick: onOpenShortcuts },
  ];
  return <div className="project-utilities" style={{ display: 'flex', alignItems: 'center' }}>
    <ButtonWithMenu menuItems={helpMenu} hint={t('collab:shortcuts.holdHint')}>{t('ui:help')}</ButtonWithMenu>
  </div>;
}

export default MainAppBar;
