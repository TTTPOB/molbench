import React, { useId } from 'react';
import { Box, Tab, Tabs } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { workbenchTabStyles } from '../../theme/workbenchTheme';

export interface PropertyPaneTab { readonly id: string; readonly title: string; readonly content: React.ReactNode }
export interface PropertiesPaneProps {
  readonly tabs: readonly PropertyPaneTab[];
  readonly selectedId: string | undefined;
  readonly onSelect: (id: string) => void;
}

/** The document owns the selected tab; each native table owns its facts and counts. */
export default function PropertiesPane({ tabs, selectedId, onSelect }: PropertiesPaneProps) {
  const { t } = useTranslation();
  const prefix = useId();
  const selected = tabs.find(tab => tab.id === selectedId) ?? tabs[0];
  return <Box sx={{ height: '100%', minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
    <Tabs aria-label={t('ove:properties')} value={selected.id} onChange={(_event, id: string) => onSelect(id)}
      variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile
      sx={{ minHeight: 34, flexShrink: 0, borderBottom: 1, borderColor: 'divider' }}>
      {tabs.map(tab => <Tab key={tab.id} value={tab.id} label={tab.title} id={prefix + '-tab-' + tab.id}
        aria-controls={prefix + '-panel-' + tab.id} sx={theme => workbenchTabStyles({ theme })} />)}
    </Tabs>
    {tabs.map(tab => <Box key={tab.id} role="tabpanel" id={prefix + '-panel-' + tab.id} aria-labelledby={prefix + '-tab-' + tab.id}
      hidden={tab.id !== selected.id} sx={{ display: tab.id === selected.id ? 'block' : 'none', flex: 1, minHeight: 0, minWidth: 0, overflow: 'auto', p: 1, boxSizing: 'border-box' }}>
      {tab.id === selected.id ? tab.content : null}
    </Box>)}
  </Box>;
}
