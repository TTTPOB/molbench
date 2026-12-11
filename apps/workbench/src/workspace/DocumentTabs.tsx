import { t, useTranslation } from '@molbench/i18n';
import React from 'react';
import { Box, IconButton, Tab, Tooltip } from '@mui/material';
import Close from '@mui/icons-material/Close';
import EntityTypeIcon from '@molbench/ui/components/EntityTypeIcon';
import { contextMenuEvents } from './useDocumentContextMenu.tsx';
import DocumentTabList from './DocumentTabList.tsx';
import DocumentTabStatus from './DocumentTabStatus.tsx';
import DocumentTabOverview, { useDocumentOverviewData } from './DocumentTabOverview.tsx';
import { useDocumentTabOverview } from './useDocumentTabOverview.ts';
import { sharedDirectoryDepth, shortPath } from './tabPaths.ts';

import type { SessionSnapshot } from '../../../bridge/snapshot.ts';
import type { Molecule } from '@molbench/protocol/schema';
type SnapshotView = SessionSnapshot['views'][number];
type OpenedDocument = SessionSnapshot['workspace']['openedDocuments'][number];
export type TabEntry = Partial<Pick<SnapshotView, 'kind' | 'dirty' | 'hasDraft' | 'agentModified' | 'sequenceId'>>
  & { name: string; key: SnapshotView['viewKey']; sessionKey?: SnapshotView['documentKey']; path?: string | null; identity?: string; circular?: Molecule['circular']; shortPath?: string;
    contentRevision?: OpenedDocument['contentRevision']; historyEntryId?: string; lastChange?: { timestamp: number; actor?: string };
    fileStatus?: { binding?: OpenedDocument['binding'] } };
type Props = { documents: readonly TabEntry[]; activeDocument?: string | null; onSelect(key: string): unknown; onClose(key: string): unknown; disabled?: boolean; actionsRef?: React.Ref<HTMLDivElement>; onDocumentContextMenu?: (position: { left: number; top: number }, key: string) => void };

// Documents are identities; map/sequence/properties remain native OVE views of one DNA.
export default function DocumentTabs({ documents, activeDocument, onSelect, onClose, disabled, actionsRef, onDocumentContextMenu }: Props) {
  useTranslation('collab');
  const strip = React.useRef<HTMLDivElement>(null);
  const activeTab = React.useRef<HTMLDivElement>(null);
  const revealActive = React.useCallback(() => {
    if (!strip.current || !activeTab.current) return;
    const viewport = strip.current.getBoundingClientRect();
    const tab = activeTab.current.getBoundingClientRect();
    // Scroll only the strip, not the workspace or the page.
    if (tab.left < viewport.left) strip.current.scrollLeft += tab.left - viewport.left;
    else if (tab.right > viewport.right) strip.current.scrollLeft += tab.right - viewport.right;
  }, []);
  React.useLayoutEffect(revealActive, [activeDocument, revealActive]);
  // Paths shown to the eye drop the directories all open documents share; search and aria keep the full path.
  const entries = React.useMemo(() => {
    const depth = sharedDirectoryDepth(documents.flatMap(document => document.path ? [document.path] : []));
    return documents.map(document => document.path ? { ...document, shortPath: shortPath(document.path, depth) } : document);
  }, [documents]);
  const hover = useDocumentTabOverview();
  const shown = disabled ? undefined : entries.find(document => document.key === hover.anchor?.key);
  const overview = useDocumentOverviewData(shown, documents);

  return <nav className="workbench-document-tabs" aria-label={t('collab:documentTabs.label')} onContextMenuCapture={hover.close}>
    <Box ref={strip} role="tablist" aria-label={t('collab:documentTabs.tabsLabel')} onPointerLeave={hover.leave}
      onPointerDownCapture={hover.close} onClickCapture={hover.close}
      onKeyDownCapture={event => { if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) hover.close(); }}
      sx={{ display: 'flex', alignItems: 'stretch', minHeight: 34 }}>
      {documents.map(document => {
        // MUI Tab.js reads selected, which its public d.ts omits.
        const selectionProps: { selected: boolean } = { selected: document.key === activeDocument };
        return <Box key={document.key} ref={selectionProps.selected ? activeTab : undefined}
        {...(onDocumentContextMenu ? contextMenuEvents(position => onDocumentContextMenu(position, document.key)) : {})}
        onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
        onAuxClick={event => {
          if (event.button !== 1 || disabled) return;
          event.preventDefault();
          onClose(document.key);
        }}
        sx={{ display: 'flex', flexShrink: 0, maxWidth: 270, borderRight: 1, borderColor: 'divider', bgcolor: document.key === activeDocument ? 'background.paper' : 'transparent', borderTop: 2, borderTopColor: document.key === activeDocument ? 'primary.main' : 'transparent' }}>
        <Tab data-document-key={document.sessionKey} data-view-key={document.key}
          tabIndex={0} {...selectionProps} aria-selected={document.key === activeDocument}
          aria-controls="workbench-document-content"
          aria-description={[document.path || document.fileStatus?.binding?.displayName, document.identity].filter(Boolean).join(' · ') || undefined} disabled={disabled}
          onPointerEnter={event => { if (!disabled && event.pointerType !== 'touch') hover.show(document.key, event.currentTarget); }}
          onFocusVisible={event => hover.show(document.key, event.currentTarget, true)} onBlur={hover.close}
          onClick={() => onSelect(document.key)} sx={{ minWidth: 0, minHeight: 32, flex: '1 1 auto', maxWidth: '100%', overflow: 'hidden', textAlign: 'left', color: 'text.secondary', '&.Mui-selected': { color: 'text.primary' } }}
          label={<Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
            <span className="workbench-entry-icon"><EntityTypeIcon type={document.kind === 'project' ? 'project' : 'dna'} circular={document.circular} /></span> {document.name}<DocumentTabStatus document={document} inTabStrip />
          </Box>} />
        <Tooltip title={t('collab:documentTabs.close', { v1: document.name })}><Box component="span" sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
          <IconButton data-view-key={document.key} size="small" disabled={disabled} aria-label={t('collab:documentTabs.close', { v1: document.name })} onClick={() => onClose(document.key)}><Close fontSize="small" /></IconButton>
        </Box></Tooltip>
      </Box>; })}
    </Box>
    {documents.length > 0 && <DocumentTabList documents={entries} activeDocument={activeDocument} disabled={disabled} onSelect={key => {
      if (key === activeDocument) revealActive();
      onSelect(key);
    }} />}
    {shown && hover.anchor && <DocumentTabOverview document={shown} anchor={hover.anchor.element} overview={overview} />}
    <div className="workbench-document-actions" ref={actionsRef} />
  </nav>;
}
