import React from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { Alert, Box, Button, Popover, Typography } from '@mui/material';
import FolderOpen from '@mui/icons-material/FolderOpen';
import ArrowDropDown from '@mui/icons-material/ArrowDropDown';
import LoadingState from '../LoadingState';
import AlignmentView, { type AlignmentReadingState } from '../../editor/alignment/AlignmentView.tsx';
import { useSequenceAnalysis } from '../../editor/SequenceAnalysisContext';
import useSettledSize from '../../hooks/useSettledSize';
import LayoutSkeleton from '../LayoutSkeleton';

import { useSequencingDisplay } from '../../editor/alignment/useAlignmentPreferences.ts';
import { VerificationFilesPanel } from './VerificationFileDialog';
import { useWorkbenchView } from '../WorkbenchViewContext';
import type { CloningProjectionState } from '../../state/cloning';
import type workbenchViewReducer from '../../state/workbenchView';

type AlignmentState = { cloning: CloningProjectionState; workbenchView: ReturnType<typeof workbenchViewReducer> };
function SequencingFiles({ id, count, onSelectRead, renderVisibility }: React.ComponentProps<typeof VerificationFilesPanel> & { count: number }) {
  const { t } = useTranslation('ui');
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  return <>
    <Button startIcon={<FolderOpen />} endIcon={<ArrowDropDown />} aria-expanded={!!anchor} aria-haspopup="dialog"
      onClick={event => setAnchor(event.currentTarget)}>{t('verification_files')} ({count})</Button>
    <Popover anchorEl={anchor} open={!!anchor} keepMounted onClose={() => setAnchor(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      onKeyDown={event => event.stopPropagation()}>
      <Box role={anchor ? 'dialog' : undefined} aria-label={t('verification_files')} sx={{ width: 420, boxSizing: 'border-box', maxWidth: 'calc(100dvw - 32px)', p: 1 }}>
        <VerificationFilesPanel id={id} renderVisibility={renderVisibility} onSelectRead={name => { onSelectRead?.(name); setAnchor(null); }} />
      </Box>
    </Popover>
  </>;
}

type ReadingMemory = { current: AlignmentReadingState | null };
export type SequencingReading = WeakMap<NonNullable<AlignmentState['workbenchView']['sequencing']>['model'], ReadingMemory>;

/** A tab can resume its published result without keeping that result alive. */
export function useSequencingReading(tabReading?: SequencingReading) {
  const id = useSelector((state: AlignmentState) => state.cloning.mainSequenceId);
  const projection = useSelector((state: AlignmentState) => state.workbenchView.sequencing);
  const { getDocumentViewState } = useWorkbenchView();
  const documentKey = getDocumentViewState()?.sceneKey;
  const model = projection?.sequenceId === id && projection?.documentKey === documentKey ? projection?.model ?? null : null;
  const memoryForResult = (): ReadingMemory => (model && tabReading?.get(model)) || { current: null };
  const [reading, setReading] = React.useState(() => ({ id, documentKey, model, tabReading, version: 0, memory: memoryForResult() }));
  React.useLayoutEffect(() => {
    if (reading.model) reading.tabReading?.set(reading.model, reading.memory);
  }, [reading]);
  if (reading.id !== id || reading.documentKey !== documentKey || reading.model !== model || reading.tabReading !== tabReading) {
    const next = { id, documentKey, model, tabReading, version: reading.version + 1, memory: memoryForResult() };
    setReading(next);
    return next;
  }
  return reading;
}

export default function SequencingAlignmentPanel({ reading }: { reading: ReturnType<typeof useSequencingReading> }) {
  const { t } = useTranslation('ui');
  const frame = useSequenceAnalysis();
  const reference = React.useMemo(() => frame.phase === 'ready' ? { molecule: frame.analysis.content.molecule, analysis: frame.analysis } : undefined, [frame]);
  const { id, model: alignment, version, memory } = reading;
  const [display, onDisplayChange] = useSequencingDisplay(id);
  const files = useSelector((state: AlignmentState) => state.cloning.files.filter(file => file.sequence_id === id), shallowEqual);
  const { realignVerification } = useWorkbenchView();
  const [realigning, setRealigning] = React.useState(false);
  const [realignError, setRealignError] = React.useState('');
  const realign = async () => {
    if (id == null) return;
    setRealigning(true); setRealignError('');
    try { await realignVerification(id); }
    catch (error) { setRealignError(t('alignmentView.realignFailed', { reason: errorDisplayMessage(error) })); }
    finally { setRealigning(false); }
  };

  const canvas = React.useRef<HTMLDivElement>(null);
  const canvasSize = useSettledSize(canvas);
  return <Box aria-label={t('sequencing_alignments')} sx={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
    {!alignment && <Box sx={{ flex: 'none', maxHeight: '100%', overflow: 'auto', p: 2, textAlign: 'center' }}>
      {!files.length && <Typography variant="body2" color="text.secondary">{t('no_sequencing_alignments')}</Typography>}
      {id != null && <VerificationFilesPanel id={id} />}
    </Box>}
    {realigning && <LoadingState variant="inline" label={t('aligning')} />}
    {realignError && <Alert severity="error" onClose={() => setRealignError('')}>{realignError}</Alert>}
    <Box ref={canvas} sx={{ flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative' }}>
      {alignment && canvasSize.width > 0 && canvasSize.height > 0 && <AlignmentView key={version} readingMemory={memory}
        onRealign={realign} realigning={realigning}
        tracks={alignment.tracks} reference={reference} differences={alignment.differences} display={display} onDisplayChange={onDisplayChange}
        kind="sequencing" renderFiles={(renderVisibility, onSelectRead) => id != null && <SequencingFiles id={id} count={files.length}
          renderVisibility={renderVisibility} onSelectRead={onSelectRead} />}
        label={t('sequencing_alignments')} height={canvasSize.height} />}
      <LayoutSkeleton shape="rows" visible={canvasSize.pending} />
    </Box>
  </Box>;
}
