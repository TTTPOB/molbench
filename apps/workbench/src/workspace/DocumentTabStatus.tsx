import React from 'react';
import { t } from '@molbench/i18n';

type Props = { document: { dirty?: boolean; hasDraft?: boolean; agentModified?: boolean }; inTabStrip?: boolean };

export default function DocumentTabStatus({ document: { dirty, hasDraft, agentModified }, inTabStrip }: Props) {
  return <>
    {dirty && <span aria-label={t('collab:projectFiles.unsaved')}> ●</span>}
    {hasDraft && <span>{t('collab:documentTabs.unconfirmed')}</span>}
    {agentModified && <span data-testid={inTabStrip ? 'document-agent-modified' : undefined}>{t('collab:documentTabs.agentModified')}</span>}
  </>;
}
