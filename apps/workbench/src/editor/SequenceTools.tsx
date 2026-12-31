import { errorDisplayMessage, t, useTranslation } from '@molbench/i18n';
import React from 'react';
import type { EditorSource, ViewSelection } from '@molbench/core/editor/viewTypes';
import { useDocumentViewport, useEditorChanges, usePrimerTools, useProjectView, type EditorSourceView } from '@molbench/ui/components/WorkbenchViewContext';
import { useSequenceAnalysis } from '@molbench/ui/editor/SequenceAnalysisContext';
import { Alert, Button, Stack, TextField, Typography } from '@mui/material';
import SequenceCommandShortcuts from './SequenceCommandShortcuts.tsx';
import { isHistoryDecisionCancelled } from '../session/historyDecision.ts';
import WorkbenchDialog from '@molbench/ui/components/dialogs/WorkbenchDialog';
import { toDisplay, rangeLength } from '@molbench/protocol/coordinates';
import { createSequenceToolCommands, parseSequenceToolRange, sequenceToolMenu, sequenceToolsUnavailable } from './sequenceToolCommands.ts';
import { selectedSequenceSpan } from '@molbench/ui/editor/sequenceSelectionCommands';
import type { SequenceMenuCommand, SequenceToolContext } from './sequenceToolCommands.ts';
import { PublishSequenceFileCommands } from './SequenceFileCommands';
import NativeSequenceMenu from './NativeSequenceMenu';

type Props = Omit<SequenceToolContext, 'editorName' | 'sequenceId' | 'readOnly' | 'disabled'> & Partial<Pick<SequenceToolContext, 'editorName' | 'sequenceId' | 'readOnly' | 'disabled'>>;

/** Bind the Main frame's existing source and S0 ports to one controlled menu. */
export default function SequenceTools({ editorName = 'mainEditor', sequenceDataId, sequenceId = null, readOnly = true, disabled = false,
  onSelectionOrCaretChanged, onOpenVerification, onOpenTool, onFind, onNewFeature, onNewPrimer, onPrint, panelsShown, onPanelsChange }: Props) {
  useTranslation('collab');
  const { getDocumentViewState } = useDocumentViewport();
  const { getEditorAccess, getRecordEditorEdit } = useEditorChanges();
  const { getRecordPrimerEdit } = usePrimerTools();
  const { getHasDraft } = useProjectView();
  const owner = getDocumentViewState(), frame = useSequenceAnalysis();
  const frameRef = React.useRef(frame); frameRef.current = frame;
  const getSource = (): ReturnType<EditorSourceView['getCurrentEditorSource']> => frameRef.current.phase === 'ready' ? frameRef.current.source : null;
  const currentSource = getSource(), sequenceData = currentSource?.molecule;
  const toolsRef = React.useRef<HTMLDivElement | null>(null), definitionsRef = React.useRef<Record<string, SequenceMenuCommand>>({});
  const [rangeRequest, setRangeRequest] = React.useState<{ owner: typeof owner; sequenceDataId: EditorSource['sequenceId']; kind: 'select' | 'goTo' } | null>(null);
  const [from, setFrom] = React.useState('1'), [to, setTo] = React.useState('1');
  const [shortcutError, setShortcutError] = React.useState<string | null>(null);
  const context = React.useRef<SequenceToolContext>({ editorName, sequenceDataId, sequenceId, readOnly, disabled });
  context.current = { editorName, sequenceDataId, sequenceId, readOnly, disabled, onSelectionOrCaretChanged, onOpenVerification,
    onOpenTool, onFind, onNewFeature, onNewPrimer, onPrint, panelsShown, onPanelsChange };
  const openRange = (kind: 'select' | 'goTo') => {
    const source = getSource(); if (!source) return;
    const selection = owner?.read('selection') ?? null, geometry = { length: source.molecule.sequence.length, circular: !!source.molecule.circular };
    const position = Math.min(selection?.boundary?.position ?? 0, geometry.length - 1);
    const span = kind === 'select' ? selectedSequenceSpan(selection, source).span : null;
    const display = toDisplay(span ?? { start: position, end: position + 1 }, geometry);
    setFrom(String(display.start)); setTo(String(display.end)); setRangeRequest({ owner, sequenceDataId: source.sequenceId, kind });
  };
  definitionsRef.current = createSequenceToolCommands({
    getDocumentViewState, getEditorAccess, getRecordEditorEdit, getRecordPrimerEdit, getHasDraft,
    getContext: () => context.current, getSource, openRange,
  });
  const unavailable = sequenceToolsUnavailable(context.current, currentSource);
  const publish = React.useContext(PublishSequenceFileCommands);
  const canPrint = !!onPrint, canOpenTool = !!onOpenTool;
  React.useLayoutEffect(() => {
    if (!publish) return;
    const { print, exportLocalSequence } = definitionsRef.current;
    publish({ print, exportLocalSequence });
    return () => publish(null);
  }, [publish, owner, sequenceDataId, unavailable, canPrint, canOpenTool]);
  const goTo = rangeRequest?.kind === 'goTo', staleRange = !!rangeRequest && (rangeRequest.owner !== owner || rangeRequest.sequenceDataId !== sequenceDataId);
  const rangeResult = sequenceData ? parseSequenceToolRange(from, goTo ? from : to, sequenceData) : { error: t('collab:shared.noBases') };
  const applyRange = (event: React.FormEvent) => {
    event.preventDefault();
    if (unavailable || staleRange || !rangeResult.span || !currentSource) return;
    const selection: ViewSelection = { sequenceId: currentSource.sequenceId,
      location: goTo ? null : { operator: 'join', parts: [{ span: rangeResult.span, strand: 0 }] }, boundary: goTo ? { position: rangeResult.span.start } : null };
    context.current.onSelectionOrCaretChanged?.(selection); owner?.navigate(selection, { edge: 'start' }); setRangeRequest(null);
  };
  const reportShortcutError = React.useCallback((cause: unknown) => setShortcutError(cause == null || isHistoryDecisionCancelled(cause) ? null : typeof cause === 'string' ? cause : errorDisplayMessage(cause)), []);
  return <div ref={toolsRef} className="sequence-tools" aria-label={t('collab:sequenceTools.label')}>
    <div className="sequence-tools-primary">
      <NativeSequenceMenu key={JSON.stringify([owner?.documentKey, owner?.sceneKey, sequenceDataId])} groups={sequenceToolMenu(panelsShown)} commands={definitionsRef.current} onError={reportShortcutError} subscribe={owner?.subscribe} />
      <SequenceCommandShortcuts definitions={definitionsRef} owner={toolsRef} onError={reportShortcutError} />
    </div>
    {shortcutError && <Alert severity="warning" onClose={() => setShortcutError(null)}>{shortcutError}</Alert>}
    <WorkbenchDialog open={!!rangeRequest} title={t(goTo ? 'collab:shortcuts.goTo' : 'collab:sequenceTools.rangeTitle')} onClose={() => setRangeRequest(null)} maxWidth="xs" aria-labelledby="sequence-tools-range-title"
      PaperProps={{ component: 'form', onSubmit: applyRange }}
      actions={<><Button onClick={() => setRangeRequest(null)}>{t('collab:sequenceTools.cancel')}</Button>
          <Button variant="contained" type="submit" disabled={!!unavailable || staleRange || !!rangeResult.error}>{t(goTo ? 'collab:shortcuts.goTo' : 'collab:sequenceTools.apply')}</Button></>}>
          <Typography variant="body2" sx={{ mb: 2 }}>{goTo ? t('collab:shortcuts.goToHint') : t('collab:sequenceTools.coordinatesHint', { v1: sequenceData?.circular
            ? t('collab:sequenceTools.circularRangeHint') : t('collab:sequenceTools.linearRangeHint') })}</Typography>
          <Stack direction="row" spacing={2}>
            <TextField label={t(goTo ? 'collab:shortcuts.position' : 'collab:sequenceTools.start')} type="number" size="small" autoFocus value={from} onChange={event => setFrom(event.target.value)}
              inputProps={{ min: 1, max: sequenceData?.sequence?.length, step: 1 }} />
            {!goTo && <TextField label={t('collab:sequenceTools.end')} type="number" size="small" value={to} onChange={event => setTo(event.target.value)}
              inputProps={{ min: 1, max: sequenceData?.sequence?.length, step: 1 }} />}
          </Stack>
          <Typography variant="body2" role={rangeResult.error || staleRange ? 'alert' : 'status'} sx={{ mt: 2 }}>
            {staleRange ? t('collab:sequenceTools.staleRange') : rangeResult.error || (rangeResult.span && sequenceData && (goTo ? t('collab:shortcuts.goToStatus', { position: toDisplay(rangeResult.span, { length: sequenceData.sequence.length, circular: !!sequenceData.circular }).start }) : t('collab:sequenceTools.selectionLength', { v1: rangeLength(rangeResult.span, { length: sequenceData.sequence.length, circular: !!sequenceData.circular }) })))}
          </Typography>
    </WorkbenchDialog>
  </div>;
}
