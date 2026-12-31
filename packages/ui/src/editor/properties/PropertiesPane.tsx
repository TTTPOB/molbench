import React, { useId, useState } from 'react';
import { Box, Button, Menu, ListSubheader, MenuItem, MenuList } from '@mui/material';
import ArrowDropDown from '@mui/icons-material/ArrowDropDown';
import { useTranslation } from '@molbench/i18n';
import './PropertiesPane.css';

export interface PropertyPaneTab { readonly id: string; readonly group: string; readonly title: string; readonly content: React.ReactNode }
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
  const activeTab = React.useRef<HTMLLIElement>(null);
  React.useLayoutEffect(() => {
    activeTab.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [selected?.id]);
  const directory = (compact: boolean) => tabs.flatMap((tab, index) => {
    const active = tab === selected;
    const heading = tabs[index - 1]?.group !== tab.group;
    const groupId = prefix + (compact ? '-menu-group-' : '-group-') + tabs.findIndex(item => item.group === tab.group);
    return [
      heading && <ListSubheader id={groupId} key={'group-' + tab.id} disableSticky role="presentation"
        sx={{ px: 1.5, pt: 1, pb: .25, typography: 'caption', fontWeight: 600, color: 'text.secondary', lineHeight: 1.6 }}>
        {tab.group}
      </ListSubheader>,
      <MenuItem key={tab.id} ref={active && !compact ? activeTab : undefined} selected={active} aria-describedby={groupId}
        {...(compact ? { role: 'menuitemradio', 'aria-checked': active } : {
          role: 'tab', 'aria-selected': active, id: prefix + '-tab-' + tab.id, 'aria-controls': prefix + '-panel-' + tab.id,
        })}
        onClick={() => { if (compact) setAnchor(null); onSelect(tab.id); }}
        sx={{ typography: 'body2', minHeight: 34, pl: 2, pr: 1.5, py: .75, whiteSpace: 'normal', overflowWrap: 'anywhere',
          '&.Mui-selected': { color: 'primary.main', fontWeight: 600, boxShadow: 'inset 3px 0 currentColor' } }}>
        {tab.title}
      </MenuItem>,
    ];
  });
  return <Box sx={{ height: '100%', minHeight: 0, minWidth: 0, container: 'properties / inline-size' }}>
    <Box className="property-layout" sx={{ height: '100%', display: 'flex' }}>
      <MenuList role="tablist" aria-orientation="vertical" aria-label={t('ove:properties')}
        sx={{ width: 156, flexShrink: 0, borderRight: 1, borderColor: 'divider', py: .5, overflowY: 'auto', display: 'var(--property-index-display, block)' }}>
        {directory(false)}
      </MenuList>
      <Button aria-haspopup="menu" aria-expanded={!!anchor} aria-controls={anchor ? prefix + '-menu' : undefined}
        onClick={event => setAnchor(event.currentTarget)} endIcon={<ArrowDropDown />}
        sx={{ display: 'var(--property-menu-display, none)', alignSelf: 'flex-start', flexShrink: 0, px: 1.5, fontWeight: 600 }}>
        {t('ui:propertyCategory', { name: selected.title })}
      </Button>
      <Menu open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)}
        MenuListProps={{ id: prefix + '-menu', 'aria-label': t('ove:properties') }}>
        {directory(true)}
      </Menu>
      {tabs.map(tab => <Box key={tab.id} role="tabpanel" id={prefix + '-panel-' + tab.id} aria-label={tab.title}
        hidden={tab !== selected} sx={{ display: tab === selected ? 'block' : 'none', flex: 1, minHeight: 0, minWidth: 0, overflow: 'auto', p: 'var(--property-panel-padding, 8px)', boxSizing: 'border-box' }}>
        {tab === selected ? tab.content : null}
      </Box>)}
    </Box>
  </Box>;
}
