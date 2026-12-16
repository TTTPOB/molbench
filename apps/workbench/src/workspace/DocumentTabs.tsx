import { t, useTranslation } from '@molbench/i18n';
import React from 'react';
import { Box, ButtonBase, ListItemButton, Typography, IconButton, Tab, Tooltip } from '@mui/material';
import ChevronRight from '@mui/icons-material/ChevronRight';
import ExpandMore from '@mui/icons-material/ExpandMore';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';
import Close from '@mui/icons-material/Close';
import EntityTypeIcon from '@molbench/ui/components/EntityTypeIcon';
import CompactName from '@molbench/ui/components/CompactName';
import { contextMenuEvents } from './useDocumentContextMenu.tsx';
import DocumentTabList from './DocumentTabList.tsx';
import DocumentTabStatus from './DocumentTabStatus.tsx';
import DocumentTabOverview, { useDocumentOverviewData } from './DocumentTabOverview.tsx';
import { useDocumentTabOverview } from './useDocumentTabOverview.ts';
import { documentQualifiers, sharedDirectoryDepth, shortPath } from './tabPaths.ts';

import type { SessionSnapshot } from '../../../bridge/snapshot.ts';
import type { Molecule } from '@molbench/protocol/schema';
type SnapshotView = SessionSnapshot['views'][number];
type OpenedDocument = SessionSnapshot['workspace']['openedDocuments'][number];
export type TabEntry = Partial<Pick<SnapshotView, 'kind' | 'dirty' | 'hasDraft' | 'agentModified' | 'sequenceId'>>
  & { name: string; key: SnapshotView['viewKey']; sessionKey?: SnapshotView['documentKey']; path?: string | null; identity?: string; circular?: Molecule['circular']; shortPath?: string;
    uploadSource?: string; contentRevision?: OpenedDocument['contentRevision']; historyEntryId?: string; lastChange?: { timestamp: number; actor?: string };
    fileStatus?: { binding?: OpenedDocument['binding'] } };
export type OpenDocumentEntry = { key: string; name: string; active: boolean; currentMaterialId?: number; kind: 'project' | 'molecule'; circular?: Molecule['circular']; materials: readonly { id: ValidatedProject['strategy']['sequences'][number]['id']; name?: Molecule['name']; choicePrefix?: string; length: number; circular?: Molecule['circular'] }[] };
type Material = OpenDocumentEntry['materials'][number];
type Props = {
  projects?: readonly OpenDocumentEntry[];
  collapsed?: boolean;
  onClearReveal?: () => void;
  onOpenMaterial?: (key: string, id: Material['id']) => unknown;
  onMaterialContextMenu?: (position: { left: number; top: number }, key: string, id: Material['id'], name: string) => unknown;
  documents: readonly TabEntry[]; activeDocument?: string | null; onSelect(key: string): unknown; onClose(key: string): unknown; disabled?: boolean; onDocumentContextMenu?: (position: { left: number; top: number }, key: string) => void };

const disclosureWidth = 22;

// Documents are identities; map/sequence/properties remain native OVE views of one DNA.
export default function DocumentTabs({ documents, projects, collapsed, onClearReveal, onOpenMaterial, onMaterialContextMenu, activeDocument, onSelect, onClose, disabled, onDocumentContextMenu }: Props) {
  useTranslation('collab');
  const [folded, setFolded] = React.useState(false);
  const visible = !collapsed && !folded;
  const [expandedKey, setExpandedKey] = React.useState<string>();
  const panelId = React.useId();
  const groups = React.useMemo(() => {
    const result = new Map<string, OpenDocumentEntry>();
    for (const project of projects ?? []) {
      if (project.kind !== 'project') continue;
      const opened = new Set(documents.filter(doc => doc.sessionKey === project.key && doc.kind === 'project-node').map(doc => doc.sequenceId));
      const materials = project.materials.filter(item => !opened.has(item.id));
      if (materials.length) result.set(project.key, { ...project, materials });
    }
    return result;
  }, [documents, projects]);
  const project = expandedKey ? groups.get(expandedKey) : undefined;
  const strip = React.useRef<HTMLDivElement>(null);
  const activeTab = React.useRef<HTMLDivElement>(null);
  const revealTab = React.useCallback((element: HTMLElement | null) => {
    if (!strip.current || !element) return;
    const viewport = strip.current.getBoundingClientRect();
    const tab = element.getBoundingClientRect();
    // Scroll only the strip, not the workspace or the page.
    if (tab.top < viewport.top) strip.current.scrollTop += tab.top - viewport.top;
    else if (tab.bottom > viewport.bottom) strip.current.scrollTop += tab.bottom - viewport.bottom;
  }, []);
  const revealActive = React.useCallback(() => revealTab(activeTab.current), [revealTab]);
  const previous = React.useRef<{ tab: HTMLElement; min: number; max: number } | null>(null);
  const keepActiveVisible = React.useCallback(() => {
    const viewport = strip.current, tab = activeTab.current;
    if (!viewport || !tab) { previous.current = null; return; }
    // Compare the live scroll position with the range that showed the whole tab
    // before statuses changed. Never undo a scroll away to browse other tabs.
    const last = previous.current;
    const port = viewport.getBoundingClientRect(), bounds = tab.getBoundingClientRect();
    const y = viewport.scrollTop;
    previous.current = { tab, min: y + bounds.bottom - port.bottom, max: y + bounds.top - port.top };
    if (last?.tab !== tab || (y >= last.min - 1 && y <= last.max + 1)) revealActive();
  }, [revealActive]);
  React.useLayoutEffect(keepActiveVisible, [activeDocument, documents, keepActiveVisible, visible]);
  React.useLayoutEffect(() => {
    if (!strip.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(keepActiveVisible);
    observer.observe(strip.current);
    return () => observer.disconnect();
  }, [keepActiveVisible, visible]);
  React.useLayoutEffect(() => {
    const viewport = strip.current;
    if (!viewport || typeof IntersectionObserver === 'undefined') return;
    // Do not expose a close action clipped away from its tab label. Keep the slot
    // in the scroll layout, and let keyboard focus scroll the whole tab into view.
    // Scroll offsets are rounded to CSS pixels but tab bounds can be fractional.
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) entry.target.toggleAttribute('data-clipped', entry.intersectionRatio < 1);
    }, { root: viewport, rootMargin: '1px 0px', threshold: 1 });
    for (const tab of viewport.children) observer.observe(tab);
    return () => observer.disconnect();
  }, [documents, visible]);
  // Paths shown to the eye drop the directories all open documents share; search and aria keep the full path.
  const qualifiers = React.useMemo(() => documentQualifiers(documents), [documents]);
  const entries = React.useMemo(() => {
    const depth = sharedDirectoryDepth(documents.flatMap(document => document.path ? [document.path] : []));
    return documents.map(document => {
      const qualifier = qualifiers.get(document.key);
      // The list and preview already show the path, but need the strip's copy number.
      return {
        ...document,
        name: qualifier?.numbered ? qualifier.fullName : document.name,
        shortPath: document.path ? shortPath(document.path, depth) : document.shortPath,
      };
    });
  }, [documents, qualifiers]);
  const hover = useDocumentTabOverview();
  const shown = disabled ? undefined : entries.find(document => document.key === hover.anchor?.key);
  const overview = useDocumentOverviewData(shown, documents);

  const current = entries.find(entry => entry.key === activeDocument);
  const heading = t('collab:documentMenu.openDocuments');
  return <Box component="nav" aria-label={t('collab:documentTabs.label')} onContextMenuCapture={hover.close}
    onPointerDownCapture={onClearReveal} onClickCapture={onClearReveal}
    onKeyDownCapture={event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { hover.close(); onClearReveal?.(); }
    }}
    sx={{ display: 'flex', flexDirection: 'column', flex: '0 1 auto', minHeight: 0, maxHeight: '100%', borderBottom: 1, borderColor: 'divider' }}>
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      {!collapsed && <ButtonBase aria-label={heading} aria-expanded={!folded} onClick={() => setFolded(!folded)}
        sx={{ flex: 1, minWidth: 0, justifyContent: 'start', minHeight: 32, px: .5, gap: .5, typography: 'body2', fontWeight: 600, '&:focus-visible': { outline: '2px solid', outlineOffset: -2, outlineColor: 'primary.main' } }}>
        {folded ? <ChevronRight fontSize="small" /> : <ExpandMore fontSize="small" />}
        {folded && current ? <CompactName name={qualifiers.get(current.key)?.fullName ?? current.name} bold /> : heading}
      </ButtonBase>}
      {documents.length > 0 && <DocumentTabList documents={entries} activeDocument={activeDocument} disabled={disabled} onSelect={key => {
        if (key === activeDocument) revealActive();
        onSelect(key);
      }} />}
    </Box>
    {visible && <Box ref={strip} role="tablist" aria-orientation="vertical" aria-label={t('collab:documentTabs.tabsLabel')} onPointerLeave={hover.leave}

      onPointerDownCapture={hover.close} onClickCapture={hover.close}
      sx={{ overflowY: 'auto', overflowAnchor: 'none', minHeight: project ? 64 : 0, flex: '1 1 auto' }}>
      {documents.map((document, index) => {
        const group = groups.get(document.key);
        const expanded = group != null && group === project;
        const qualifier = qualifiers.get(document.key);
        const suffix = qualifier?.suffix;
        const closeLabel = t('collab:documentTabs.close', { v1: qualifier?.fullName ?? document.name });
        // MUI Tab.js reads selected, which its public d.ts omits.
        const selectionProps: { selected: boolean } = { selected: document.key === activeDocument };
        return <Box key={document.key} ref={selectionProps.selected ? activeTab : undefined}
        {...(onDocumentContextMenu ? contextMenuEvents(position => onDocumentContextMenu(position, document.key)) : {})}
        onFocusCapture={event => { if (event.target.matches(':focus-visible')) revealTab(event.currentTarget); }}
        onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
        onAuxClick={event => {
          if (event.button !== 1 || disabled) return;
          event.preventDefault();
          onClose(document.key);
        }}
        sx={{ display: 'flex', alignItems: 'stretch', '&[data-clipped] > .document-tab-close': { opacity: 0, pointerEvents: 'none' }, bgcolor: selectionProps.selected ? 'action.selected' : 'transparent', borderLeft: 2, borderLeftColor: selectionProps.selected ? 'primary.main' : 'transparent', '&:hover': { bgcolor: 'action.hover' } }}>
        {group && <IconButton size="small" aria-label={t(expanded ? 'collab:folderSidebar.collapseProject' : 'collab:folderSidebar.expandProject', { v1: group.name })}
          aria-expanded={expanded} aria-controls={expanded ? panelId : undefined} sx={{ alignSelf: 'center', p: 0, width: disclosureWidth, height: 24, flexShrink: 0 }} onClick={() => setExpandedKey(expanded ? undefined : group.key)}>
          {expanded ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}
        </IconButton>}
        <Tab data-document-key={document.sessionKey} data-view-key={document.key}
          tabIndex={disabled ? -1 : 0} {...selectionProps}
          onKeyDown={event => {
            if (disabled || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const count = documents.length;
            const next = event.key === 'ArrowUp' ? (index + count - 1) % count
              : event.key === 'ArrowDown' ? (index + 1) % count
              : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : null;
            if (next === null) return;
            event.preventDefault();
            event.stopPropagation();
            strip.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus({ preventScroll: true });
            onClearReveal?.();
            const target = documents[next];
            if (target && target.key !== activeDocument) onSelect(target.key);
          }} aria-selected={document.key === activeDocument}
          aria-controls="workbench-document-content"
          aria-description={[document.path || document.fileStatus?.binding?.displayName, document.uploadSource && t('collab:documentTabs.uploadSource', { name: document.uploadSource }), document.identity].filter(Boolean).join(' · ') || undefined} aria-disabled={disabled || undefined}
          onPointerEnter={event => { if (!disabled && event.pointerType !== 'touch') hover.show(document.key, event.currentTarget); }}
          onFocusVisible={event => hover.show(document.key, event.currentTarget, true)} onBlur={hover.close}
          onClick={() => { if (!disabled) onSelect(document.key); }} sx={{ '&[aria-disabled=true]': { cursor: 'default', opacity: .5 }, minWidth: 0, minHeight: 32, flex: '1 1 auto', maxWidth: '100%', overflow: 'hidden', textAlign: 'left', alignItems: 'stretch', pl: group ? 0 : `${disclosureWidth}px`, pr: .25, py: .5, textTransform: 'none', color: 'text.primary', opacity: 1, '&.Mui-selected': { color: 'text.primary' } }}
          label={<Box component="span" sx={{ display: 'flex', alignItems: 'baseline', gap: .5, minWidth: 0, flexWrap: 'wrap' }}>
            <span className="workbench-entry-icon" style={{ alignSelf: 'center' }}><EntityTypeIcon type={document.kind === 'project' ? 'project' : 'dna'} circular={document.circular} /></span>
            <Box component="span" sx={{ display: 'flex', alignItems: 'baseline', minWidth: 0, flex: 1, gap: .5 }}>
              <CompactName name={document.name} bold={selectionProps.selected} />
              {suffix && <Box component="bdi" dir="ltr" aria-hidden={!qualifier.numbered} sx={{ typography: 'body2', color: 'text.secondary', maxWidth: '45%', flexShrink: 0, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{suffix}</Box>}
            </Box>
            {(document.dirty || document.hasDraft || document.agentModified) && <Box component="span" sx={{ display: 'flex', alignItems: 'baseline', gap: .5, minWidth: 0, flexBasis: document.hasDraft || document.agentModified ? '100%' : 'auto', flexWrap: 'wrap', whiteSpace: 'normal', overflowWrap: 'anywhere', typography: 'body2' }}>
              <DocumentTabStatus document={document} inTabStrip />
            </Box>}
          </Box>} />
        <Tooltip title={closeLabel}><Box component="span" className="document-tab-close" sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
          <IconButton data-view-key={document.key} size="small" disabled={disabled} aria-label={closeLabel} onClick={() => onClose(document.key)}><Close fontSize="small" /></IconButton>
        </Box></Tooltip>
      </Box>; })}
    </Box>}
    {visible && project && <Box id={panelId} role="group" aria-label={project.name} sx={{ borderTop: 1, borderColor: 'divider', overflowY: 'auto', maxHeight: 'calc(21px + round(nearest, 16vh - 21px, 28px))', flex: '0 0 auto', minHeight: 49, scrollPaddingTop: 20 }}>
      <Typography component="div" variant="body2" noWrap sx={{ px: 1, lineHeight: '20px', fontWeight: 600, position: 'sticky', top: 0, bgcolor: 'background.paper', zIndex: 1 }}>{project.name}</Typography>
      {project.materials.map(item => <Tooltip key={item.id} placement="right" title={disabled ? '' : t('collab:documentMenu.openMaterialHint', { name: (item.choicePrefix ?? '') + (item.name ?? '') })} describeChild>
        <ListItemButton component="button" aria-current={project.currentMaterialId === item.id ? 'location' : undefined} sx={{ width: '100%', height: 28, gap: .5, pl: 3, pr: .5, py: .5, typography: 'body2' }} disabled={disabled}
          {...(onMaterialContextMenu ? contextMenuEvents(position => onMaterialContextMenu(position, project.key, item.id, item.name || '')) : {})}
          onClick={() => onOpenMaterial?.(project.key, item.id)}>
          <span className="workbench-entry-icon"><EntityTypeIcon type="dna" circular={item.circular} /></span>
          {item.choicePrefix && <span style={{ flexShrink: 0 }}>{item.choicePrefix}</span>}
          <CompactName name={item.name ?? ''} bold={project.currentMaterialId === item.id} />
          <Typography component="small" variant="caption" color="text.secondary" sx={{ ml: 'auto', whiteSpace: 'nowrap', flexShrink: 0 }}>{item.length} bp</Typography>
        </ListItemButton>
      </Tooltip>)}
    </Box>}
    {visible && shown && hover.anchor && <DocumentTabOverview document={shown} anchor={hover.anchor.element} overview={overview} />}
  </Box>;
}
