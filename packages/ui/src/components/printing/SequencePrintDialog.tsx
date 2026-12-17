import React from 'react';
import { Box, Button, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { errorDisplayMessage } from '@molbench/i18n/runtime';
import SequencePrintTrigger from './SequencePrintTrigger';
import { useEnzymeGroups } from '@molbench/utils/enzymeGroups';
import { useSequenceAnalysis } from '../../editor/SequenceAnalysisContext';
import type { SequenceAnalysis } from '../../editor/SequenceAnalysisContext';
import { projectMapAnalysis } from '../../editor/maps/oveDrawingAdapter';
import LoadingState from '../LoadingState';
import WorkbenchDialog from '../dialogs/WorkbenchDialog';
import type { WorkbenchDialogProps } from '../dialogs/WorkbenchDialog';
import SequencePrintContent from './SequencePrintContent';

type ReadyAnalysis = Extract<SequenceAnalysis, { phase: 'ready' }>;
const freezePrintSource = (captured: ReadyAnalysis, current: ReadyAnalysis, groups: ReturnType<typeof useEnzymeGroups>) => {
  const { source, display, rowDisplay } = captured;
  const circular = projectMapAnalysis(current.analysis, display.restrictionEnzymes?.enzymeDisplayFilter, rowDisplay, current.catalog.byName, groups);
  return structuredClone({ source, display, rowDisplay, circular, analysis: { ...current.analysis, cutsites: circular.cutsites } });
};
export type PrintSnapshot = ReturnType<typeof freezePrintSource>;

interface SequencePrintDialogProps {
  editorName?: string;
  hideModal: () => void;
  open?: boolean;
  dialogProps?: Partial<Pick<WorkbenchDialogProps, 'title'>> & { isCloseButtonShown?: boolean };
  hideLinearCircularToggle?: boolean;
  hidePrintButton?: boolean;
  addPaddingBottom?: boolean;
}

/** Each open owns one immutable print source; layout toggles never alter molecular topology. */
export function SequencePrintDialog({ open = true, ...props }: SequencePrintDialogProps) {
  return open ? <PrintSession {...props} /> : null;
}

function PrintSession({ editorName = 'StandaloneEditor', hideModal, dialogProps,
  hideLinearCircularToggle = false, hidePrintButton = false, addPaddingBottom = false }: Omit<SequencePrintDialogProps, 'open'>) {
  const { t } = useTranslation(['ove', 'ui']);
  const shared = useSequenceAnalysis();
  const groups = useEnzymeGroups();
  const [capturedGroups] = React.useState(() => structuredClone(groups));
  const [captured, setCaptured] = React.useState<ReadyAnalysis | null>(() => shared.phase === 'ready' ? shared : null);
  const [snapshot, setSnapshot] = React.useState<PrintSnapshot | null>(null);
  const [circularOverride, setCircularOverride] = React.useState<boolean | null>(null);
  const [ready, setReady] = React.useState(false);
  const [printing, setPrinting] = React.useState(false);
  const componentRef = React.useRef<HTMLDivElement>(null);
  const current = shared.phase === 'ready' ? shared : null;
  const sourceChanged = Boolean(!snapshot && captured && (!current || current.source.sequenceId !== captured.source.sequenceId
    || current.source.molecule !== captured.source.molecule || current.display !== captured.display));
  const needsCuts = captured?.rowDisplay.cutsites === true;
  const needsOrfs = captured?.rowDisplay.orfs === true || captured?.rowDisplay.orfTranslations === true;
  const needsTranslations = captured?.rowDisplay.translations === true;
  const translationError = !snapshot && needsTranslations && current?.translations.phase === 'error' ? current.translations : null;
  const cutError = !snapshot && needsCuts && current?.cutsites.phase === 'error' ? current.cutsites : null;
  const orfError = !snapshot && needsOrfs && current?.orfs.phase === 'error' ? current.orfs : null;
  const failed = cutError || orfError || translationError;
  React.useEffect(() => {
    if (snapshot || sourceChanged || !current) return;
    if (!captured) { setCaptured(current); return; }
    if (needsCuts && current.cutsites.phase === 'unrequested') current.requestAnalysis('cutsites');
    if (needsOrfs && current.orfs.phase === 'unrequested') current.requestAnalysis('orfs');
    if (needsCuts && current.cutsites.phase !== 'ready' || needsOrfs && current.orfs.phase !== 'ready'
      || needsTranslations && current.translations.phase !== 'ready') return;
    setSnapshot(freezePrintSource(captured, current, capturedGroups));
  }, [captured, capturedGroups, current, needsCuts, needsOrfs, needsTranslations, snapshot, sourceChanged]);
  const circular = circularOverride ?? Boolean(snapshot?.source.molecule.circular ?? captured?.source.molecule.circular);
  const closeDisabled = printing || dialogProps?.isCloseButtonShown === false;
  const error = sourceChanged ? t('ui:printPreview.sourceChanged') : failed ? errorDisplayMessage(failed.error)
    : !captured && !current ? t('ui:printPreview.unavailable') : undefined;
  return <WorkbenchDialog title={dialogProps?.title || t('ove:print')} onClose={hideModal} closeDisabled={closeDisabled}
    disableEscapeKeyDown={closeDisabled} hideCloseButton={dialogProps?.isCloseButtonShown === false} contentSx={{ p: 0 }}
    actions={hidePrintButton ? null : <>
      <Button onClick={hideModal} disabled={closeDisabled}>{t('ove:cancel')}</Button>
      <SequencePrintTrigger trigger={() => <Button variant="contained" disabled={!ready || !snapshot || printing}>{t('ove:print')}</Button>}
        content={() => componentRef.current} bodyClass="ve-print" ignoreLinks
        pageStyle={"@page { size: auto; margin: 0mm; } @media print { body { -webkit-print-color-adjust: exact; page-break-after: always; } }"}
        onBeforePrint={() => setPrinting(true)} onAfterPrint={() => { setPrinting(false); hideModal(); }} />
    </>}>
    {!hideLinearCircularToggle && <Box sx={{ display: 'flex', justifyContent: 'center', p: 2, borderBottom: 1, borderColor: 'divider' }}>
      <ToggleButtonGroup exclusive size="small" color="primary" value={circular ? 'circular' : 'linear'} aria-label={t('ove:print')}
        disabled={printing || !snapshot} onChange={(_, value) => {
          if (value === null || (value === 'circular') === circular) return;
          setReady(false); setCircularOverride(value === 'circular');
        }}>
        <ToggleButton value="circular">{t('ove:circular')}</ToggleButton><ToggleButton value="linear">{t('ove:linear')}</ToggleButton>
      </ToggleButtonGroup>
    </Box>}
    <Box sx={{ overflow: 'auto', p: { xs: 1, sm: 3 }, bgcolor: 'background.paper' }}>
      {snapshot ? <Box sx={{ width: 'fit-content', mx: 'auto' }}><SequencePrintContent key={String(circular)} snapshot={snapshot}
        editorName={editorName} circular={circular} contentRef={componentRef} addPaddingBottom={addPaddingBottom} onReady={() => setReady(true)} /></Box>
        : <LoadingState label={t('ui:printPreview.preparing')} error={error} onRetry={failed?.retry} />}
    </Box>
  </WorkbenchDialog>;
}

export default SequencePrintDialog;
