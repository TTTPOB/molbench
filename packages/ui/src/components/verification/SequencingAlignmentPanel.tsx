import React from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { Alert, Box, Button, Popover, Typography } from '@mui/material';
import FolderOpen from '@mui/icons-material/FolderOpen';
import ArrowDropDown from '@mui/icons-material/ArrowDropDown';
import LoadingState, { useDelayedProgress } from '../LoadingState';
import AlignmentView, { type AlignmentReadingState } from '../../editor/alignment/AlignmentView.tsx';
import { useSequenceAnalysis } from '../../editor/SequenceAnalysisContext';
import useSettledSize from '../../hooks/useSettledSize';
import LayoutSkeleton from '../LayoutSkeleton';

import { useSequencingDisplay } from '../../editor/alignment/useAlignmentPreferences.ts';
import { VerificationFilesPanel } from './VerificationFileDialog';
import { useWorkbenchView } from '../WorkbenchViewContext';
import type { CloningProjectionState } from '../../state/cloning';
import useSequencingProjection from '../../hooks/useSequencingProjection';

type AlignmentState = { cloning: CloningProjectionState };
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
type Files = CloningProjectionState['files'];
export type SequencingReading = WeakMap<Files[number], { files: Files; memory: ReadingMemory }>;

export default function SequencingAlignmentPanel({ reading }: { reading?: SequencingReading }) {
  const { t } = useTranslation('ui');
  const frame = useSequenceAnalysis();
  const id = useSelector((state: AlignmentState) => state.cloning.mainSequenceId);
  const files = useSelector((state: AlignmentState) => state.cloning.files.filter(file => file.sequence_id === id), shallowEqual);
  const source = frame.phase === 'ready' && frame.source.sequenceId === id ? frame.source : null;
  // Only the committed material determines how saved reads wrap. A topology draft changes the mapping alone.
  const circular = useSelector((state: AlignmentState) => id != null && !!state.cloning.moleculesById[id]?.circular);
  const { tracks, differences, mapped, status } = useSequencingProjection(files, circular, source);
  const reference = React.useMemo(() => mapped && frame.phase === 'ready' ? { molecule: frame.analysis.content.molecule, analysis: frame.analysis } : undefined, [frame, mapped]);
  // Reading coordinates belong to the saved rows, not the current draft's mapping.
  const memory = React.useMemo(() => {
    const previous = files.length && reading?.get(files[0]);
    return previous && shallowEqual(previous.files, files) ? previous.memory : { current: null };
  }, [reading, files]);
  React.useLayoutEffect(() => {
    if (files.length) reading?.set(files[0], { files, memory });
  }, [reading, files, memory]);
  const [display, onDisplayChange] = useSequencingDisplay(id);
  const pending = useDelayedProgress(status.phase === 'pending');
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
    {!files.length && <Box sx={{ flex: 'none', maxHeight: '100%', overflow: 'auto', p: 2, textAlign: 'center' }}>
      <Typography variant="body2" color="text.secondary">{t('no_sequencing_alignments')}</Typography>
      {id != null && <VerificationFilesPanel id={id} />}
    </Box>}
    {realigning && <LoadingState variant="inline" label={t('aligning')} />}
    {realignError && <Alert severity="error" onClose={() => setRealignError('')}>{realignError}</Alert>}
    <Box ref={canvas} sx={{ flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative' }}>
      {tracks && differences && canvasSize.width > 0 && canvasSize.height > 0 && <AlignmentView readingMemory={memory}
        onRealign={realign} realigning={realigning}
        tracks={tracks} reference={reference} differences={differences} display={display} onDisplayChange={onDisplayChange}
        kind="sequencing" renderFiles={(renderVisibility, onSelectRead) => id != null && <SequencingFiles id={id} count={files.length}
          renderVisibility={renderVisibility} onSelectRead={onSelectRead} />}
        label={t('sequencing_alignments')} height={canvasSize.height} />}
      <LayoutSkeleton shape="rows" visible={canvasSize.pending} />
    </Box>
    {!realigning && (pending || status.phase === 'error') && <LoadingState variant="inline"
      error={status.phase === 'error' ? errorDisplayMessage(status.error) : undefined}
      onRetry={status.phase === 'error' ? status.retry : undefined} />}
  </Box>;
}
