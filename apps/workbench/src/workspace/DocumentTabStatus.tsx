import React from 'react';
import Circle from '@mui/icons-material/Circle';
import Edit from '@mui/icons-material/Edit';
import SmartToyOutlined from '@mui/icons-material/SmartToyOutlined';
import Box from '@mui/material/Box';
import { t } from '@molbench/i18n';
import type { TabEntry } from './tabPaths.ts';

type StatusDocument = Pick<TabEntry, 'kind' | 'dirty' | 'hasDraft' | 'agentModified'>;

export function documentStatusLabels({ kind, dirty, hasDraft, agentModified }: StatusDocument) {
  return {
    dirty: dirty ? t('collab:projectFiles.unsaved') : undefined,
    hasDraft: hasDraft ? t('collab:documentTabs.unconfirmed') : undefined,
    agentModified: agentModified ? t(kind === 'project-node' ? 'collab:documentTabs.projectAgentModified' : 'collab:documentTabs.agentModified') : undefined,
  };
}

export default function DocumentTabStatus({ document }: { document: StatusDocument }) {
  const { dirty, hasDraft, agentModified } = documentStatusLabels(document);
  if (!dirty && !hasDraft && !agentModified) return null;
  return <Box component="span" sx={{ display: 'inline-flex', flex: 'none', alignSelf: 'center', alignItems: 'center', gap: '2px', whiteSpace: 'nowrap', color: 'text.secondary', lineHeight: 0 }}>
    {dirty && <span role="img" aria-label={dirty}><Circle sx={{ fontSize: 9 }} /></span>}
    {hasDraft && <span role="img" aria-label={hasDraft}><Edit sx={{ fontSize: 14 }} /></span>}
    {agentModified && <span role="img" aria-label={agentModified}><SmartToyOutlined sx={{ fontSize: 16 }} /></span>}
  </Box>;
}
