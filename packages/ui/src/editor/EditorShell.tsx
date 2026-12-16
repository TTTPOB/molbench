import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DragDropContext, Droppable, type DropResult } from '@hello-pangea/dnd';
import { Box } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { canSplitSequencePane, type EditorViewPanel } from '../config/sequenceViewPanels';
import { notifyLayoutResize } from '../hooks/useSettledSize';
import useResizeDrag from '../hooks/useResizeDrag';


export interface EditorShellProps {
  panels: readonly (readonly EditorViewPanel[])[];
  toolbar: React.ReactNode;
  toolbarPortalTarget?: HTMLElement | null;
  notices?: React.ReactNode;
  footer?: React.ReactNode;
  containerRef?: React.Ref<HTMLDivElement>;
  height: React.CSSProperties['height'];
  editorName: string;
  renderTabs: (panels: readonly EditorViewPanel[], group: number) => React.ReactNode;
  renderPanel: (panel: EditorViewPanel) => React.ReactNode;
  onResize: (fractions: readonly number[]) => void;
  onMoveTab: (result: DropResult) => void;
  onActivatePanel?: (id: string) => void;
  compactTabs: boolean;
  selectionDock?: boolean;
  splitterLabel: string;
}

const PaneViewport = React.memo(function PaneViewport({ panel, renderPanel, onActivatePanel, selectionDock }: Pick<EditorShellProps, 'renderPanel' | 'onActivatePanel' | 'selectionDock'> & { panel: EditorViewPanel }) {
  return <Box id={'editor-pane-' + panel.id} role="tabpanel" aria-labelledby={'editor-tab-' + panel.id}
    onPointerDownCapture={() => onActivatePanel?.(panel.id)} onFocusCapture={() => onActivatePanel?.(panel.id)} sx={{ position: 'relative', flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
    {selectionDock && (panel.id === 'map' || panel.id === 'sequence') && <Box data-selection-dock sx={{ flexShrink: 0 }} />}
    <Box sx={{ position: 'relative', flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden' }}>{renderPanel(panel)}</Box>
  </Box>;
});

interface ResizeStart { group: number; width: number; fractions: readonly number[] }

// Shift space between the two panes beside a splitter, keeping their combined share.
function resized({ group, width, fractions }: ResizeStart, dx: number) {
  const left = fractions[group], right = fractions[group + 1];
  if (left === undefined || right === undefined) return fractions;
  // Preserve the former Reflex minimum while keeping adjacent panes' total space.
  const minimum = Math.min(200 / width, (left + right) / 2);
  const next = Math.max(minimum, Math.min(left + right - minimum, left + dx / width));
  return fractions.map((value, index) => index === group ? next : index === group + 1 ? left + right - next : value);
}

/** Controlled view chrome only; document, camera, history and analysis remain outside. */
export default function EditorShell({ panels, toolbar, toolbarPortalTarget, notices, footer, containerRef, height, editorName, renderTabs, renderPanel, onResize, onMoveTab, onActivatePanel, compactTabs, selectionDock, splitterLabel }: EditorShellProps) {
  const { t } = useTranslation('ove');
  const host = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<readonly number[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const fullscreen = panels.findIndex(group => group.some(panel => panel.fullScreen));
  // Equal space is the existing layout's presentation default, not a document fact.
  const saved = panels.map(group => group.find(panel => Number.isFinite(panel.flex) && Number(panel.flex) > 0)?.flex ?? 1);
  const total = saved.reduce((sum, value) => sum + value, 0);
  const fractions = saved.map(value => value / total);
  const drag = useResizeDrag<ResizeStart>({
    move: (dx, start) => { if (host.current) notifyLayoutResize(host.current); setPreview(resized(start, dx)); },
    end: (dx, start, cancelled) => {
      setPreview(null);
      const result = resized(start, dx);
      if (!cancelled && result.some((value, index) => value !== start.fractions[index])) onResize(result);
    },
  });
  return <DragDropContext onDragStart={() => setDragging(true)} onDragEnd={result => { setDragging(false); onMoveTab(result); }}>
    {toolbarPortalTarget && fullscreen < 0 && createPortal(toolbar, toolbarPortalTarget)}
    <Box ref={containerRef} className="veEditor" data-testid="sequence-main-content" data-collab-dna-editor={editorName}
    sx={{ height, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column', textAlign: 'left',
      ...(fullscreen >= 0 ? { position: 'fixed', inset: 0, height: '100dvh', zIndex: theme => theme.zIndex.drawer, bgcolor: 'background.paper' } : {}) }}>
    {notices}
    {(!toolbarPortalTarget || fullscreen >= 0) && toolbar}
    <Box ref={host} data-testid="editor-pane-layout" sx={{ position: 'relative', flex: 1, display: 'flex', minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
      {panels.map((group, groupIndex) => {
        const active = group.find(panel => panel.active);
        const visible = fullscreen < 0 || fullscreen === groupIndex;
        return <React.Fragment key={groupIndex}>
          {groupIndex > 0 && fullscreen < 0 && <Box role="separator" aria-label={splitterLabel} aria-orientation="vertical" tabIndex={0}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(((preview ?? fractions)[groupIndex - 1] ?? 0) * 100)}
            onPointerDown={event => {
              if (!host.current) return;
              const width = host.current.getBoundingClientRect().width - 6 * (panels.length - 1);
              if (width > 0) drag.start(event, { group: groupIndex - 1, width, fractions });
            }}
            {...drag.handlers}
            onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              const bounds = host.current?.getBoundingClientRect();
              const width = bounds ? bounds.width - 6 * (panels.length - 1) : 0;
              const left = fractions[groupIndex - 1], right = fractions[groupIndex];
              if (!width || left === undefined || right === undefined) return;
              event.preventDefault();
              const minimum = Math.min(200 / width, (left + right) / 2);
              const next = Math.max(minimum, Math.min(left + right - minimum, left + (event.key === 'ArrowRight' ? 10 : -10) / width));
              if (host.current) notifyLayoutResize(host.current);
              onResize(fractions.map((value, index) => index === groupIndex - 1 ? next : index === groupIndex ? left + right - next : value));
            }} sx={{ width: 6, flexShrink: 0, cursor: 'col-resize', touchAction: 'none', bgcolor: 'divider', '&:hover, &:focus-visible': { bgcolor: 'primary.main' } }} />}
          <Box data-editor-pane-group={groupIndex} sx={{ display: visible ? 'flex' : 'none', flexDirection: 'column', flex: (preview ?? fractions)[groupIndex], minWidth: 0, minHeight: 0 }}>
            {(!compactTabs || panels.length > 1) && renderTabs(group, groupIndex)}
            {active ? <PaneViewport key={active.id} panel={active} renderPanel={renderPanel} onActivatePanel={onActivatePanel} selectionDock={selectionDock} /> : <Box role="status">{t('noPanel')}</Box>}
          </Box>
        </React.Fragment>;
      })}
      {panels.length === 1 && canSplitSequencePane(panels[0]) && <Droppable droppableId="editor-tabs-1" direction="horizontal">
        {(provided, snapshot) => <Box ref={provided.innerRef} {...provided.droppableProps}
          sx={{ position: 'absolute', right: 0, top: 0, width: '50%', height: '100%', zIndex: dragging ? 1 : -1,
            visibility: dragging ? 'visible' : 'hidden', pointerEvents: dragging ? 'auto' : 'none',
            bgcolor: snapshot.isDraggingOver ? 'action.selected' : 'action.hover', display: 'grid', placeItems: 'center' }}>
          <Box sx={{ fontSize: 26 }}>{t('addTab')}</Box>{provided.placeholder}
        </Box>}
      </Droppable>}
    </Box>
    <Box sx={{ flexShrink: 0 }}>{footer}</Box>
  </Box></DragDropContext>;
}
