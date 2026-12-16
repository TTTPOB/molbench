import React, { useId, useState } from 'react';
import { Box, Button, Menu, MenuItem, Tab, Tabs, tabsClasses } from '@mui/material';
import ArrowDropDown from '@mui/icons-material/ArrowDropDown';
import { useTranslation } from '@molbench/i18n';
import './PropertiesPane.css';

export interface PropertyPaneTab { readonly id: string; readonly title: string; readonly content: React.ReactNode }
export interface PropertiesPaneProps {
  readonly tabs: readonly PropertyPaneTab[];
  readonly selectedId: string | undefined;
  readonly onSelect: (id: string) => void;
}

export default function PropertiesPane({ tabs, selectedId, onSelect }: PropertiesPaneProps) {
  const { t } = useTranslation();
  const prefix = useId();
  const selected = tabs.find(tab => tab.id === selectedId) ?? tabs[0];
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return <Box sx={{ height: '100%', minHeight: 0, minWidth: 0, container: 'properties / inline-size' }}>
    <Box className="property-layout" sx={{ height: '100%', display: 'flex' }}>
      <Tabs orientation="vertical" aria-label={t('ove:properties')} value={selected.id} onChange={(_event, id: string) => onSelect(id)}
        variant="scrollable" scrollButtons={false}
        sx={{ width: 132, flexShrink: 0, borderRight: 1, borderColor: 'divider', py: .5,
          [`& .${tabsClasses.indicator}`]: { left: 0, width: 3 }, display: 'var(--property-index-display, flex)' }}>
        {tabs.map(tab => <Tab key={tab.id} value={tab.id} label={tab.title} id={prefix + '-tab-' + tab.id}
          aria-controls={prefix + '-panel-' + tab.id} sx={{ minHeight: 34, minWidth: 0, whiteSpace: 'normal', px: 1.5, py: .75, textAlign: 'left', alignItems: 'flex-start',
            textTransform: 'none', overflowWrap: 'anywhere', '&.Mui-selected': { bgcolor: 'action.selected', fontWeight: 600 } }} />)}
      </Tabs>
      <Button aria-haspopup="menu" aria-expanded={!!anchor} aria-controls={anchor ? prefix + '-menu' : undefined}
        onClick={event => setAnchor(event.currentTarget)} endIcon={<ArrowDropDown />}
        sx={{ display: 'var(--property-menu-display, none)', alignSelf: 'flex-start', flexShrink: 0, px: 1.5, fontWeight: 600 }}>
        {t('ui:propertyCategory', { name: selected.title })}
      </Button>
      <Menu open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)}
        MenuListProps={{ id: prefix + '-menu', 'aria-label': t('ove:properties') }}>
        {tabs.map(tab => <MenuItem key={tab.id} role="menuitemradio" aria-checked={tab === selected} selected={tab === selected}
          onClick={() => { setAnchor(null); onSelect(tab.id); }}>{tab.title}</MenuItem>)}
      </Menu>
      {tabs.map(tab => <Box key={tab.id} role="tabpanel" id={prefix + '-panel-' + tab.id} aria-label={tab.title}
        hidden={tab !== selected} sx={{ display: tab === selected ? 'block' : 'none', flex: 1, minHeight: 0, minWidth: 0, overflow: 'auto', p: 'var(--property-panel-padding, 8px)', boxSizing: 'border-box' }}>
        {tab === selected ? tab.content : null}
      </Box>)}
    </Box>
  </Box>;
}
