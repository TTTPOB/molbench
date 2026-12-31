import { t, useTranslation, errorDisplayMessage } from '@molbench/i18n';
import useCommandShortcuts from '@molbench/ui/hooks/useCommandShortcuts';
import { historyShortcuts, acceptsSequenceShortcut } from '../workspace/workbenchShortcuts.ts';
import { isHistoryDecisionCancelled } from '../session/historyDecision.ts';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import Close from '@mui/icons-material/Close';
import Undo from '@mui/icons-material/Undo';
import Redo from '@mui/icons-material/Redo';
import OperationTypeIcon, { historyOperationType } from '@molbench/ui/components/OperationTypeIcon';

import ToolPanel from '@molbench/ui/components/ToolPanel';
import type { ValidatedProject } from '@molbench/core/document/projectModel';
import { historyEntryTitle } from '../operations/candidateLabels.ts';
import { sameContent } from '@molbench/core/document/shared';
import { MOLECULE_ANNOTATION_COLLECTIONS, type Draft, type Entry, type History, type Molecule } from '@molbench/protocol/schema';

export function historyDisplayRows(entries: History['entries'], project?: ValidatedProject, translate = t) {
  return entries.map((entry, index) => ({ ...entry, index, label: historyEntryTitle(entry, project, translate), at: entry.timestamp, isDraft: !!entry.hasDraft }));
}

type HistoryRow = ReturnType<typeof historyDisplayRows>[number] & { targetName?: Molecule['name']; groupLabel?: string };
type DraftView = Partial<Pick<Draft, 'targetId' | 'primerChanges' | 'baseSequenceData' | 'sequenceData'>> & {
  targetName?: Molecule['name']; inPlace?: boolean; createsSequence?: boolean; hasDownstream?: boolean; hasChanges?: boolean;
};
type DraftAction = () => void | Promise<unknown>;
type ReportError = (error: unknown, operation: 'jump' | 'confirm' | 'cancel') => void;
type DraftControlProps = { draft?: DraftView | null; disabled?: boolean; onConfirm?: DraftAction; onCancel?: DraftAction; onError?: ReportError; onEditPrimer?: (change: Draft['primerChanges'][number]) => void };
type Jump = (id: Entry['id'], entry: HistoryRow) => void | Promise<unknown>;
type PanelProps = Omit<DraftControlProps, 'draft' | 'onEditPrimer'> & {
  entries?: HistoryRow[]; cursor?: Entry['id'] | number | null; onJump?: Jump; requiresDraftResolution?: boolean; onClose?: () => void; compact?: boolean; trimmedCount?: number;
} & ({ showDraftControls: false; draft?: DraftView | boolean | null } | { showDraftControls?: true; draft?: DraftView | null });
type NavigationProps = {
  history: { canUndo: boolean; canRedo: boolean; requiresDraftResolution?: boolean };
  disabled?: boolean; historyPending?: () => boolean; onStep: (delta: -1 | 1) => void;
};

const formatTime = (at: Entry['timestamp']) => {
  if (!at) return '';
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? String(at) : date.toLocaleString(undefined, { hour12: false });
};

const errorText = errorDisplayMessage;

// Descriptors are projected by historyDisplayRows; supplied string titles stay saved user data.
const entryLabel = (entry: HistoryRow, position: number) => entry.label ?? historyEntryTitle(entry) ?? t('collab:history.step', { v1: position + 1 });

export function HistoryNavigation({ history, disabled = false, historyPending, onStep }: NavigationProps) {
  useTranslation('collab');
  const reasonId = useId();
  const enabled = (id: string) => !disabled && (id === 'undo' ? history.canUndo : history.canRedo);
  useCommandShortcuts(historyShortcuts, id => {
    // A queued Undo can create the first Redo before the toolbar has its receipt.
    if (disabled || (!enabled(id) && !historyPending?.())) return;
    onStep(id === 'undo' ? -1 : 1);
  }, acceptsSequenceShortcut, enabled);
  const showReason = history?.requiresDraftResolution && !history.canRedo;
  return <Stack direction="row" spacing={0.5} alignItems="center">
    <Tooltip title={t('collab:workbenchShell.undo')}><span><IconButton size="small" data-shortcut="undo" aria-label={t('collab:workbenchShell.undo')} disabled={disabled || !history?.canUndo} aria-describedby={showReason ? reasonId : undefined} onClick={() => onStep(-1)}><Undo fontSize="small" /></IconButton></span></Tooltip>
    <Tooltip title={showReason ? t('collab:historyTimeline.resolveDraft') : t('collab:workbenchShell.redo')}><span><IconButton size="small" data-shortcut="redo" aria-label={t('collab:workbenchShell.redo')} disabled={disabled || !history?.canRedo} aria-describedby={showReason ? reasonId : undefined} onClick={() => onStep(1)}><Redo fontSize="small" /></IconButton></span></Tooltip>
    {showReason && <span id={reasonId} hidden>{t('collab:historyTimeline.resolveDraft')}</span>}
  </Stack>;
}

/** Read-only inspection is local state; only the explicit restore action invokes onJump. */
export default function HistoryPanel(props: PanelProps) {
  const { entries = [], cursor, onJump, onConfirm, onCancel, draft, requiresDraftResolution = !!draft, disabled = false, onError, showDraftControls = true, onClose, compact = false, trimmedCount = 0 } = props;
  useTranslation('collab');
  const detailsId = useId();
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const [selectedId, setSelectedId] = useState<Entry['id'] | null>(null);
  const stepRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const stripRef = useRef<HTMLOListElement | null>(null);
  const list = useMemo(() => entries.filter(Boolean), [entries]);
  const byId = list.findIndex(entry => entry.id === cursor);
  const numeric = Number(cursor);
  const cursorIndex = cursor == null ? -1 : byId >= 0 ? byId : Number.isInteger(numeric) && numeric >= 0 && numeric < list.length ? numeric : -1;
  const current = list[cursorIndex];
  const selectedIndex = list.findIndex(entry => entry.id === selectedId);
  const selected = list[selectedIndex];
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return undefined;
    let needsReveal = true;
    const revealCurrent = () => {
      const node = stepRefs.current[cursorIndex];
      if (!needsReveal || !node || !strip.clientWidth) return;
      needsReveal = false;
      const left = node.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
      if (left < strip.scrollLeft) strip.scrollLeft = left;
      else if (left + node.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = left + node.offsetWidth - strip.clientWidth;
    };
    // Reveal a changed cursor once the strip is visible; inspection never snaps back to it.
    const observer = new ResizeObserver(revealCurrent);
    observer.observe(strip);
    revealCurrent();
    return () => observer.disconnect();
  }, [cursorIndex, list.length]);
  const positionLabel = (position: number) => t(position === cursorIndex ? 'collab:historyTimeline.current' : position > cursorIndex ? 'collab:historyTimeline.redo' : 'collab:historyTimeline.previous');
  const restore = async (selected: HistoryRow, onJump: Jump) => {
    setError(null);
    setPending(true);
    try { await onJump(selected.id, selected); }
    catch (cause) { if (!isHistoryDecisionCancelled(cause)) { setError(cause); onError?.(cause, 'jump'); } }
    finally { setPending(false); }
  };
  const focusStep = (event: React.KeyboardEvent<HTMLElement>, position: number) => {
    const positions: Record<string, number | undefined> = { ArrowLeft: position - 1, ArrowRight: position + 1, Home: 0, End: list.length - 1 };
    const next = positions[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    stepRefs.current[Math.max(0, Math.min(list.length - 1, next))]?.focus();
  };

  const single = list.length === 1 && !!current;
  const showEarliest = list.length > 1 && cursorIndex !== 0;
  const inspectionHints = <>{showEarliest && <span data-testid="history-earliest">{t('collab:history.earliest', { v1: entryLabel(list[0], 0) })}</span>}
    {trimmedCount > 0 && <span data-testid="history-trimmed">{t('collab:history.trimmed', { v1: trimmedCount })}</span>}</>;
  return <ToolPanel compact={compact} title={t('collab:history.title')} onClose={onClose} data-testid="history-panel" aria-label={t('collab:history.title')} actions={selected && selectedIndex !== cursorIndex && <>{requiresDraftResolution && <Typography variant="caption" color="text.secondary">{t('collab:historyTimeline.resolveDraft')}</Typography>}<Button variant={draft && showDraftControls ? "text" : "contained"} data-testid="history-restore" disabled={disabled || pending || !onJump} onClick={onJump ? () => restore(selected, onJump) : undefined}>{t('collab:historyTimeline.restore')}</Button></>}>
    {!single && list.length > 0 && <Stack direction="row" gap={1.5} flexWrap="wrap" color="text.secondary">
      {list.length > 1 && <span>{t('collab:history.stateCount', { v1: list.length })}</span>}
      <span data-testid="history-current" title={current && entryLabel(current, cursorIndex)}>{t('collab:history.current', { v1: current ? entryLabel(current, cursorIndex) : t('collab:history.noPosition') })}</span>
      {compact && inspectionHints}
    </Stack>}
    {list.length === 0 ? <Typography variant="body2" color="text.secondary" data-testid="history-empty">{t('collab:history.empty')}</Typography> : <>
      <Box component="ol" ref={stripRef} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, overflowWrap: 'anywhere', listStyle: 'none', p: 0.5, m: 0, overflowX: 'auto', overflowY: 'hidden' }} aria-label={t('collab:historyTimeline.steps')} data-testid="history-timeline">
        {list.map((entry, position) => {
          const isCurrent = position === cursorIndex;
          const expanded = entry.id === selectedId;
          const label = entryLabel(entry, position);
          const operationType = historyOperationType(entry, position === 0);
          const summary = [label, positionLabel(position), entry.isDraft && t('collab:history.draftSnapshot')].filter(Boolean).join(' · ');
          return <Box component="li" key={entry.id} sx={{ flex: 'none', maxWidth: single ? '100%' : undefined, ml: position > 0 && entry.groupId !== list[position - 1].groupId ? 0.75 : 0 }} data-future={position > cursorIndex} data-group-start={position > 0 && entry.groupId !== list[position - 1].groupId}>
            <Tooltip title={summary} placement="top" arrow>
              <Button type="button" variant="text" sx={{ display: 'flex', flexDirection: single ? 'row' : 'column', gap: single ? 1 : 0, p: 0.5, minWidth: 0, borderStyle: position > cursorIndex ? 'dashed' : 'solid', color: isCurrent || expanded ? 'primary.main' : 'text.secondary', bgcolor: isCurrent || expanded ? 'action.selected' : 'background.paper' }} ref={element => { stepRefs.current[position] = element; }}
                data-testid={'history-entry-' + entry.id} aria-label={t('collab:historyTimeline.inspect', { number: position + 1, label, state: positionLabel(position) })}
                aria-description={t('ui:operationTypes.' + operationType)}
                aria-current={isCurrent ? 'step' : undefined} aria-expanded={expanded} aria-controls={detailsId}
                onKeyDown={event => focusStep(event, position)} onClick={() => setSelectedId(expanded ? null : entry.id)}>
                <OperationTypeIcon type={operationType} decorative />{single ? <span data-testid="history-current">{label}</span> : <Typography component="span" variant="caption">{position + 1}</Typography>}
              </Button>
            </Tooltip>
          </Box>;
        })}
      </Box>
      {(!compact || single) && (trimmedCount > 0 || showEarliest) && <Stack direction="row" gap={1.5} justifyContent="space-between" flexWrap="wrap" color="text.secondary">{inspectionHints}</Stack>}
    </>}
    {selected && <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1 }} id={detailsId} data-testid="history-step-details">
      <Stack direction="row" alignItems="center" gap={1}><strong>{entryLabel(selected, selectedIndex)}</strong><span className="history-position-tag">{positionLabel(selectedIndex)}</span>
        <Tooltip title={t('collab:historyTimeline.closeDetails')}><IconButton size="small" sx={{ ml: 'auto' }} aria-label={t('collab:historyTimeline.closeDetails')} onClick={() => { setSelectedId(null); stepRefs.current[selectedIndex]?.focus(); }}><Close fontSize="small" /></IconButton></Tooltip>
      </Stack>
      <Box component="dl" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, my: 1, '& > div': { display: 'flex', gap: 0.75 }, '& dt': { color: 'text.secondary' }, '& dd': { m: 0, overflowWrap: 'anywhere' } }}>
        <div><dt>{t('collab:historyTimeline.step')}</dt><dd>{selectedIndex + 1} / {list.length}</dd></div>
        {selected.actor && <div><dt>{t('collab:historyTimeline.actor')}</dt><dd>{selected.actor === 'human' ? t('collab:historyTimeline.humanActor') : selected.actor === 'agent' ? t('collab:documentMenu.agentActor') : selected.actor}</dd></div>}
        {(selected.targetName || selected.targetId != null) && <div><dt>{t('collab:historyTimeline.material')}</dt><dd>{selected.targetName || '#' + selected.targetId}</dd></div>}
        {selected.at && <div><dt>{t('collab:historyTimeline.time')}</dt><dd>{formatTime(selected.at)}</dd></div>}
        {selected.groupLabel && <div><dt>{t('collab:historyTimeline.group')}</dt><dd>{selected.groupLabel}</dd></div>}
        {selected.isDraft && <div><dt>{t('collab:historyTimeline.state')}</dt><dd>{t('collab:history.draftSnapshot')}</dd></div>}
      </Box>
    </Box>}
    {!!error && <Alert severity="error" data-testid="history-error" onClose={() => setError(null)}>{t('collab:history.operationFailed', { v1: errorText(error) })}</Alert>}
    {props.draft && props.showDraftControls !== false && <DraftControls draft={props.draft} disabled={disabled} onConfirm={onConfirm} onCancel={onCancel} onError={onError} />}
  </ToolPanel>;
}

// Compare the current draft with its original baseline, not the last step or a truncated event log.
function annotationChanges(before: Molecule, after: Molecule) {
  let added = 0, removed = 0, modified = 0;
  for (const key of MOLECULE_ANNOTATION_COLLECTIONS) {
    if (before[key] === after[key]) continue;
    const original = new Map(Object.values(before[key] ?? {}).map(item => [String(item.id), item]));
    for (const item of Object.values(after[key] ?? {})) {
      const id = String(item.id), previous = original.get(id);
      if (!previous) added++;
      else if (!sameContent(previous, item)) modified++;
      original.delete(id);
    }
    removed += original.size;
  }
  return { added, removed, modified };
}

function MoleculeDraftSummary({ draft }: { draft: DraftView }) {
  const { baseSequenceData: before, sequenceData: after } = draft;
  const annotations = useMemo(() => before && after && annotationChanges(before, after), [before, after]);
  if (!draft.hasChanges) return t('collab:history.noChanges');
  const changes: string[] = [];
  if (before && after) {
    if (before.sequence !== after.sequence) changes.push(t('collab:history.draftSequence'));
    if (!!before.circular !== !!after.circular) changes.push(after.circular ? t('collab:history.draftCircular') : t('collab:history.draftLinear'));
    if (before.overhang_crick_3prime !== after.overhang_crick_3prime || before.overhang_watson_3prime !== after.overhang_watson_3prime
      || !sameContent(before.endChemistry, after.endChemistry)) changes.push(t('collab:history.draftEnds'));
    if (before.name !== after.name) changes.push(t('collab:history.draftRename'));
  }
  if (annotations?.added) changes.push(t('collab:history.draftAdded', { count: annotations.added }));
  if (annotations?.removed) changes.push(t('collab:history.draftRemoved', { count: annotations.removed }));
  if (annotations?.modified) changes.push(t('collab:history.draftModified', { count: annotations.modified }));
  if (draft.primerChanges?.length) changes.push(t('collab:history.draftPrimers', { count: draft.primerChanges.length }));
  return changes.length ? t('collab:history.draftSummary', { changes: changes.join(t('collab:shared.listSeparator')) }) : t('collab:history.draftPending');
}

/** Shared draft actions can sit beside the editor without duplication in history. */
export function DraftControls({ draft, disabled = false, onConfirm, onCancel, onError, onEditPrimer }: DraftControlProps) {
  useTranslation('collab');
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const returnFocus = useRef<HTMLElement | SVGElement | null>(null);
  if (!draft) return null;
  const confirmationHint = draft.inPlace ? t('collab:documentSessions.confirmHint')
    : draft.createsSequence ? t('collab:history.confirmDerivedHint') + (draft.hasDownstream ? ' ' + t('collab:history.confirmDownstreamHint') : '')
      : t('collab:history.confirmPrimersHint');
  const invoke = (handler: DraftAction | undefined, context: 'confirm' | 'cancel') => {
    setError(null);
    const focusTarget = returnFocus.current; returnFocus.current = null;
    const complete = () => { setPending(false); if (focusTarget?.isConnected) focusTarget.focus({ preventScroll: true }); };
    const report = (cause: unknown) => { setPending(false); if (!isHistoryDecisionCancelled(cause)) { setError(cause); onError?.(cause, context); } };
    try {
      const result = handler?.();
      if (result && result.then) { setPending(true); result.then(complete, report); }
      else complete();
    } catch (cause) { report(cause); }
  };
  return <Alert severity="info" data-testid="history-draft" sx={{ py: 0.5 }} onPointerDownCapture={() => {
    const active = document.activeElement;
    returnFocus.current = (active instanceof HTMLElement || active instanceof SVGElement) && active.closest('[data-editor-interaction-root]') ? active : null;
  }}>
    <Stack spacing={0.5}>
      <Typography variant="body2">{draft.inPlace ? <MoleculeDraftSummary draft={draft} />
        : t('collab:history.draftHint', { v1: draft.targetName ? `「${draft.targetName}」` : '', v2: draft.targetId != null ? ` #${draft.targetId}` : '', v3: !draft.hasChanges ? t('collab:history.noChanges') : '' })}</Typography>
      <Stack direction="row" spacing={1}>
        <Tooltip title={draft.hasChanges ? confirmationHint : ''}><span>
        <Button size="small" variant="contained" data-testid="history-confirm" disabled={disabled || pending || !draft.hasChanges} onClick={() => invoke(onConfirm, 'confirm')}>{draft.inPlace ? t('collab:documentSessions.confirm') : draft.createsSequence ? t('collab:history.confirmDerived') : t('collab:history.confirmPrimers')}</Button>
        </span></Tooltip>
        <Button size="small" color="error" data-testid="history-cancel" disabled={disabled || pending} onClick={() => invoke(onCancel, 'cancel')}>{t('collab:history.discard')}</Button>
      </Stack>
      {(draft.primerChanges || []).map(change => <Stack direction="row" spacing={1} alignItems="center" key={change.editKey}>
        <Typography variant="body2">{change.name}{t('collab:shared.colon')}{change.stale || change.bindingSearch?.stale ? t('collab:history.staleBinding') : change.attachmentMode === 'oligo-only' ? t('collab:history.oligoOnly') : t('collab:history.pendingHits')}</Typography>
        {onEditPrimer && <Button size="small" disabled={disabled || pending} onClick={() => onEditPrimer(change)}>{t('collab:history.editAgain', { v1: change.name })}</Button>}
      </Stack>)}
      {!!error && <Typography role="alert" color="error">{t('collab:history.draftOperationFailed', { v1: errorText(error) })}</Typography>}
    </Stack>
  </Alert>;
}
