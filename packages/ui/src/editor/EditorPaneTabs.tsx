import React, { useState } from 'react';
import { Box, Button, IconButton, Menu, MenuItem, Tab, Tooltip } from '@mui/material';
import Close from '@mui/icons-material/Close';
import FullscreenExit from '@mui/icons-material/FullscreenExit';
import { Draggable, Droppable } from '@hello-pangea/dnd';
import { useTranslation } from '@molbench/i18n';
import type { EditorViewPanel } from '../config/sequenceViewPanels';
import { workbenchTabStyles } from '../theme/workbenchTheme';

export interface EditorPaneTabsProps {
  panels: readonly EditorViewPanel[];
  group: number;
  split: boolean;
  renderLabel: (panel: EditorViewPanel) => React.ReactNode;
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
  onSplit: (id: string) => void;
  onCollapse: (id: string) => void;
  onClosePane: () => void;
  onCancelSplit: () => void;
  onFullscreen: (id: string) => void;
}

/** Native tab chrome, with the existing drag library and document-owned panel IDs. */
export default function EditorPaneTabs({ panels, group, split, renderLabel, onActivate, onClose, onSplit, onCollapse, onClosePane, onCancelSplit, onFullscreen }: EditorPaneTabsProps) {
  const { t } = useTranslation();
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const fullscreen = panels.some(panel => panel.fullScreen);
  const action = (run: (id: string) => void) => {
    if (!menu) return;
    run(menu.id); setMenu(null);
  };
  return <Box sx={{ display: 'flex', alignItems: 'stretch', minWidth: 0, flexShrink: 0 }}>
    <Droppable droppableId={'editor-tabs-' + group} direction="horizontal">
      {provided => <Box role="tablist" ref={provided.innerRef} {...provided.droppableProps}
        sx={{ display: 'flex', alignItems: 'stretch', minWidth: 0, overflow: 'auto', flex: 1 }}>
        {panels.map((panel, index) => <Draggable key={panel.id} draggableId={panel.id} index={index}>
          {(drag, snapshot) => <Tab ref={drag.innerRef} {...drag.draggableProps} {...drag.dragHandleProps} style={{ ...drag.draggableProps.style, cursor: snapshot.isDragging ? 'move' : 'pointer' }} component="div" role="tab" tabIndex={panel.active ? 0 : -1} aria-selected={!!panel.active}
              aria-controls={'editor-pane-' + panel.id} id={'editor-tab-' + panel.id}
              onClick={() => onActivate(panel.id)}
              onKeyDown={event => {
                if (event.key === 'Enter') { event.preventDefault(); onActivate(panel.id); }
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                  event.preventDefault();
                  const next = panels[(index + panels.length + (event.key === 'ArrowRight' ? 1 : -1)) % panels.length];
                  if (next) { onActivate(next.id); document.getElementById('editor-tab-' + next.id)?.focus(); }
                }
              }}
              onContextMenu={event => { event.preventDefault(); event.stopPropagation(); setMenu({ id: panel.id, x: event.clientX, y: event.clientY }); }}
              label={<Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: .5 }}>
                {renderLabel(panel)}
                {panel.canClose && <Tooltip title={t('ui:close')}><IconButton component="span" role="button" tabIndex={0} size="small" aria-label={t('ui:close')}
                  onClick={event => { event.stopPropagation(); onClose(panel.id); }}
                  onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onClose(panel.id); } }}><Close fontSize="small" /></IconButton></Tooltip>}
              </Box>}
              sx={theme => ({ ...workbenchTabStyles({ theme }), color: panel.active ? 'primary.main' : 'text.primary', position: 'relative',
                '&::after': { content: '""', position: 'absolute', bottom: 0, left: 0, right: 0, height: 2, bgcolor: panel.active ? 'primary.main' : 'transparent' } })} />
          }
        </Draggable>)}
        {provided.placeholder}
        {fullscreen && <Tooltip title={t('ove:minimizeTab')}><IconButton size="small" aria-label={t('ove:minimizeTab')} onClick={() => {
          const panel = panels.find(item => item.fullScreen); if (panel) onFullscreen(panel.id);
        }}><FullscreenExit fontSize="small" /></IconButton></Tooltip>}
      </Box>}
    </Droppable>
    {split && <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
      <Button size="small" variant="text" onClick={onCancelSplit}>{t('ove:splitViews.cancel')}</Button>
      <Tooltip title={t('ove:splitViews.closePane')}><IconButton size="small" aria-label={t('ove:splitViews.closePane')} onClick={onClosePane}><Close fontSize="small" /></IconButton></Tooltip>
    </Box>}
    <Menu open={!!menu} anchorReference="anchorPosition" anchorPosition={menu ? { top: menu.y, left: menu.x } : undefined} onClose={() => setMenu(null)}>
      <MenuItem onClick={() => action(split ? onCollapse : onSplit)}>{t(split ? 'ove:collapseSplit' : 'ove:viewSplit')}</MenuItem>
      <MenuItem onClick={() => action(onFullscreen)}>{t('ove:viewFullscreen')}</MenuItem>
    </Menu>
  </Box>;
}
