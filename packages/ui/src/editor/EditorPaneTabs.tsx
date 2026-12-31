import React, { useLayoutEffect, useRef, useState } from 'react';
import { Box, IconButton, Menu, MenuItem, Tab, Tooltip } from '@mui/material';
import Close from '@mui/icons-material/Close';
import FullscreenExit from '@mui/icons-material/FullscreenExit';
import MoreHoriz from '@mui/icons-material/MoreHoriz';
import { Draggable, Droppable } from '@hello-pangea/dnd';
import { useTranslation } from '@molbench/i18n';
import { editorPanelName, canSplitSequencePane, type EditorViewPanel } from '../config/sequenceViewPanels';
import { workbenchTabStyles } from '../theme/workbenchTheme';

export interface EditorPaneTabsProps {
  panels: readonly EditorViewPanel[];
  group: number;
  split: boolean;
  focused: boolean;
  navigation?: React.ReactNode;
  renderLabel: (panel: EditorViewPanel) => React.ReactNode;
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
  onSplit: (id: string) => void;
  onCollapse: (id: string) => void;
  onClosePane: () => void;
  onFullscreen: (id: string) => void;
}

/** Native tab chrome, with the existing drag library and document-owned panel IDs. */
export default function EditorPaneTabs({ panels, group, split, focused, navigation, renderLabel, onActivate, onClose, onSplit, onCollapse, onClosePane, onFullscreen }: EditorPaneTabsProps) {
  const { t } = useTranslation();
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const fullscreen = panels.find(panel => panel.fullScreen);
  const singleTitle = split && panels.length === 1;
  const useOverflowMenu = split || !!navigation;
  const activeId = panels.find(panel => panel.active)?.id;
  const tablist = useRef<HTMLDivElement | null>(null);
  const more = useRef<HTMLButtonElement>(null);
  const [overflow, setOverflow] = useState(false);
  const menuPanel = panels.find(panel => panel.id === menu?.id);
  const [clippedTabs, setClippedTabs] = useState<ReadonlySet<string>>(new Set());
  const [overflowAnchor, setOverflowAnchor] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const list = tablist.current;
    const tab = activeId ? document.getElementById('editor-tab-' + activeId) : null;
    if (!list || !tab) return;
    const reveal = () => {
      setOverflow(useOverflowMenu && list.scrollWidth > list.clientWidth + (more.current?.offsetWidth ?? 0));
      const view = list.getBoundingClientRect(), label = tab.getBoundingClientRect();
      if (label.left < view.left) list.scrollLeft -= view.left - label.left;
      else if (label.right > view.right) list.scrollLeft += label.right - view.right;
    };
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    const hidePartialTabs = () => {
      const view = list.getBoundingClientRect();
      if (!useOverflowMenu) return;
      const next = new Set(tabs.filter(element => {
        const bounds = element.getBoundingClientRect();
        return bounds.left < view.left - 1 || bounds.right > view.right + 1;
      }).map(element => element.id));
      setClippedTabs(previous => previous.size === next.size && [...next].every(id => previous.has(id)) ? previous : next);
    };
    const update = () => { reveal(); hidePartialTabs(); };
    update();
    list.addEventListener('scroll', hidePartialTabs);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(list);
    tabs.forEach(element => observer?.observe(element));
    return () => { observer?.disconnect(); list.removeEventListener('scroll', hidePartialTabs); };
  }, [activeId, panels, useOverflowMenu]);
  const action = (run: (id: string) => void) => {
    if (!menu) return;
    run(menu.id); setMenu(null);
  };
  return <Box sx={{ display: 'flex', alignItems: 'stretch', minWidth: 0, flexShrink: 0,
    ...(split && { bgcolor: focused ? 'action.selected' : 'background.paper', borderBottom: 1, borderColor: 'divider' }) }}>
    {navigation}
    <Droppable droppableId={'editor-tabs-' + group} direction="horizontal">
      {provided => <Box role="tablist" aria-label={t('ui:navigationScope.views')} ref={(element: HTMLDivElement | null) => { tablist.current = element; provided.innerRef(element); }} {...provided.droppableProps}
        sx={{ display: 'flex', alignItems: 'stretch', minWidth: 0, overflowX: useOverflowMenu ? 'hidden' : 'auto', scrollbarWidth: 'thin', overflowY: 'hidden', flex: 1 }}>
        {panels.map((panel, index) => <Draggable key={panel.id} draggableId={panel.id} index={index}>
          {(drag, snapshot) => <Tab ref={drag.innerRef} {...drag.draggableProps} {...drag.dragHandleProps} style={{ ...drag.draggableProps.style, cursor: snapshot.isDragging ? 'move' : 'pointer' }} component="div" role="tab" tabIndex={panel.active ? 0 : -1} aria-selected={!!panel.active}
              aria-controls={'editor-pane-' + panel.id} id={'editor-tab-' + panel.id} aria-current={split && focused && panel.active ? true : undefined}
              onClick={() => onActivate(panel.id)}
              onKeyDown={event => {
                if (event.key === 'Enter') { event.preventDefault(); onActivate(panel.id); }
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                  event.preventDefault();
                  const next = panels[(index + panels.length + (event.key === 'ArrowRight' ? 1 : -1)) % panels.length];
                  if (next) {
                    onActivate(next.id);
                    requestAnimationFrame(() => document.getElementById('editor-tab-' + next.id)?.focus({ preventScroll: true }));
                  }
                }
              }}
              onContextMenu={event => { event.preventDefault(); event.stopPropagation(); setMenu({ id: panel.id, x: event.clientX, y: event.clientY }); }}
              label={<Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: .5, minWidth: 0, maxWidth: '100%' }}>
                <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{renderLabel(panel)}</Box>
                {panel.canClose && <Tooltip title={t('ui:close')}><IconButton component="span" role="button" tabIndex={0} size="small" aria-label={t('ui:close')}
                  onClick={event => { event.stopPropagation(); onClose(panel.id); }}
                  onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onClose(panel.id); } }}><Close fontSize="small" /></IconButton></Tooltip>}
              </Box>}
              sx={theme => ({ ...workbenchTabStyles({ theme }), color: panel.active && (!split || focused) ? 'primary.main' : 'text.primary', position: 'relative',
                ...(useOverflowMenu && { minWidth: 0, maxWidth: '100%',
                  visibility: !panel.active && !snapshot.isDragging && clippedTabs.has('editor-tab-' + panel.id) ? 'hidden' : 'visible',
                  '&:focus-visible': { outlineOffset: -2 } }),
                ...(singleTitle && { color: 'text.primary', fontWeight: 600, opacity: 1 }),
                '&::after': { display: singleTitle ? 'none' : 'block', content: '""', position: 'absolute', bottom: 0, left: 0, right: 0, height: 2,
                  bgcolor: panel.active ? (split && !focused ? 'text.secondary' : 'primary.main') : 'transparent' } })} />
          }
        </Draggable>)}
        {provided.placeholder}
      </Box>}
    </Droppable>
    {(fullscreen || split || overflow) && <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0, px: fullscreen || split ? .25 : 0 }}>
      {overflow && <Tooltip title={t('ove:splitViews.moreViews')}><IconButton ref={more} size="small" aria-label={t('ove:splitViews.moreViews')}
        aria-haspopup="menu" aria-expanded={!!overflowAnchor} onClick={event => setOverflowAnchor(event.currentTarget)}><MoreHoriz fontSize="small" /></IconButton></Tooltip>}
      {fullscreen && <Tooltip title={t('ove:minimizeTab')}><IconButton size="small" aria-label={t('ove:minimizeTab')} onClick={() => onFullscreen(fullscreen.id)}><FullscreenExit fontSize="small" /></IconButton></Tooltip>}
      {split && <Tooltip title={t('ove:splitViews.closePane')}><IconButton size="small" aria-label={t('ove:splitViews.closePane')} onClick={onClosePane}><Close fontSize="small" /></IconButton></Tooltip>}
    </Box>}
    {useOverflowMenu && <Menu anchorEl={overflowAnchor} open={!!overflowAnchor} onClose={() => setOverflowAnchor(null)}>
      {panels.map(panel => <MenuItem key={panel.id} selected={!!panel.active} onClick={() => { onActivate(panel.id); setOverflowAnchor(null); }}>
        {renderLabel(panel)}
      </MenuItem>)}
    </Menu>}
    <Menu open={!!menu} anchorReference="anchorPosition" anchorPosition={menu ? { top: menu.y, left: menu.x } : undefined} onClose={() => setMenu(null)}>
      <MenuItem disabled={!split && !canSplitSequencePane(panels)} onClick={() => action(split ? onCollapse : onSplit)}>{split ? t('ove:collapseSplit') : menuPanel && t('ove:viewSplit', { view: editorPanelName(menuPanel, t) || menuPanel.id })}</MenuItem>
      <MenuItem onClick={() => action(onFullscreen)}>{t('ove:viewFullscreen')}</MenuItem>
    </Menu>
  </Box>;
}
