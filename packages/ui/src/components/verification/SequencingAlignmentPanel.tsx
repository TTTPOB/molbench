import React from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { Alert, Box, Typography } from '@mui/material';
import LoadingState from '../LoadingState';
import AlignmentView from '../../editor/alignment/AlignmentView.tsx';
import { useSequenceAnalysis } from '../../editor/SequenceAnalysisContext';
import useSettledSize from '../../hooks/useSettledSize';
import LayoutSkeleton from '../LayoutSkeleton';

import { useSequencingDisplay } from '../../editor/alignment/useAlignmentPreferences.ts';
import { VerificationFilesPanel } from './VerificationFileDialog';
import { useWorkbenchView } from '../WorkbenchViewContext';
import type { CloningProjectionState } from '../../state/cloning';
import type workbenchViewReducer from '../../state/workbenchView';

type AlignmentState = { cloning: CloningProjectionState; workbenchView: ReturnType<typeof workbenchViewReducer> };
type Navigation = NonNullable<React.ComponentProps<typeof AlignmentView>['navigation']> & { documentKey: string; sequenceId: CloningProjectionState['mainSequenceId']; serial: number };

export default function SequencingAlignmentPanel() {
  const { t } = useTranslation('ui');
  const frame = useSequenceAnalysis();
  const reference = React.useMemo(() => frame.phase === 'ready' ? { molecule: frame.analysis.content.molecule, analysis: frame.analysis } : undefined, [frame]);
  const id = useSelector((state: AlignmentState) => state.cloning.mainSequenceId);
  const [display, onDisplayChange] = useSequencingDisplay(id);
  const files = useSelector((state: AlignmentState) => state.cloning.files.filter(file => file.sequence_id === id), shallowEqual);
  const projection = useSelector((state: AlignmentState) => state.workbenchView.sequencing);
  const { getDocumentViewState, realignVerification } = useWorkbenchView();
  const [realigning, setRealigning] = React.useState(false);
  const [realignError, setRealignError] = React.useState('');
  const realign = async () => {
    if (id == null) return;
    setRealigning(true); setRealignError('');
    try { await realignVerification(id); }
    catch (error) { setRealignError(t('alignmentView.realignFailed', { reason: errorDisplayMessage(error) })); }
    finally { setRealigning(false); }
  };
  const owner = getDocumentViewState();
  const alignment = projection && projection.sequenceId === id && projection.documentKey === owner?.sceneKey ? projection.model : null;
  const [navigation, setNavigation] = React.useState<Navigation | null>(null);
  const canvas = React.useRef<HTMLDivElement>(null);
  const canvasSize = useSettledSize(canvas);
  const viewRead: NonNullable<React.ComponentProps<typeof VerificationFilesPanel>['onSelectRead']> = name => {
    const track = alignment?.tracks.find(item => item.name === name && item.id !== 'reference');
    if (track && projection && id != null) setNavigation(previous => ({ documentKey: projection.documentKey, sequenceId: id, trackId: track.id, column: track.map.coverage?.startColumn ?? 0, serial: (previous?.serial ?? 0) + 1 }));
  };
  return <Box aria-label={t('sequencing_alignments')} sx={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
    <Box sx={{ flex: 'none', maxHeight: '40%', overflow: 'auto', px: 1, py: .5 }}>
      {id != null && <VerificationFilesPanel id={id} onSelectRead={viewRead} />}
      {!files.length && <Typography variant="body2" color="text.secondary">{t('no_sequencing_alignments')}</Typography>}
    </Box>
    {realigning && <LoadingState variant="inline" label={t('aligning')} />}
    {realignError && <Alert severity="error" onClose={() => setRealignError('')}>{realignError}</Alert>}
    <Box ref={canvas} sx={{ flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative' }}>
      {alignment && projection && canvasSize.width > 0 && canvasSize.height > 0 && <AlignmentView key={JSON.stringify([projection.documentKey, id])}
        onRealign={realign} realigning={realigning}
        tracks={alignment.tracks} reference={reference} differences={alignment.differences} display={display} onDisplayChange={onDisplayChange}
        navigation={navigation?.documentKey === projection.documentKey && navigation.sequenceId === id ? navigation : null} kind="sequencing"
        label={t('sequencing_alignments')} height={canvasSize.height} />}
      <LayoutSkeleton shape="rows" visible={canvasSize.pending} />
    </Box>
  </Box>;
}
