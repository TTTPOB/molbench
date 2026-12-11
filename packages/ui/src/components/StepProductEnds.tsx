import React from 'react';
import { Alert, Button } from '@mui/material';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { displayPhosphorylation, projectTerminalColumns, validateEndDisplay } from '@molbench/utils/sequenceEndDisplay';
import { useWorkbenchView } from './WorkbenchViewContext';
import type { WorkbenchView } from './WorkbenchViewContext';
import type { Molecule } from '@molbench/protocol/schema';

type Inspect = NonNullable<ReturnType<WorkbenchView['getInspectTerminalState']>>;
type Inspection = Awaited<ReturnType<Inspect>>;
type Duplex = Extract<ReturnType<typeof validateEndDisplay>, { duplex: unknown }>['duplex'];
interface StepProductEndsProps { sequenceId: Parameters<Inspect>[0]['sequenceId']; sequenceData?: Molecule; contextBases?: number }
type DisplayResult = Pick<StepProductEndsProps, 'sequenceId' | 'sequenceData'> & { basis: Molecule; busy?: boolean; duplex?: Duplex; warnings?: Inspection['warnings']; error?: Error };
type Translate = ReturnType<typeof useTranslation>['t'];

function endLabel(t: Translate, side: 'left' | 'right', value: number, duplex?: Duplex) {
  const end = duplex?.[side];
  const length = end?.bases.length || 0;
  const topExtends = duplex && (side === 'left' ? duplex.watsonSpan.start < duplex.crickSpan.start : duplex.watsonSpan.end > duplex.crickSpan.end);
  return end && length ? t('ui:stepFacts.endShort', { length, polarity: end.polarity === "5'" ? '5′' : '3′',
    strand: t(topExtends ? 'ui:stepFacts.topStrand' : 'ui:stepFacts.bottomStrand') })
    : (end || !value) ? t('ui:processGraph.bluntEnd') : t(value > 0 ? 'ui:processGraph.threePrimeOverhang' : 'ui:processGraph.fivePrimeOverhang', { length: Math.abs(value) });
}

function CombinedDuplex({ t, sequenceData, duplex, contextBases }: { t: Translate; sequenceData?: Molecule; duplex?: Duplex; contextBases: number }) {
  const labels = Object.fromEntries((['left', 'right'] satisfies ('left' | 'right')[]).map(side => [side, t('ui:stepFacts.endDescription', {
    side: t(side === 'left' ? 'ui:processGraph.leftEnd' : 'ui:processGraph.rightEnd'),
    label: endLabel(t, side, sequenceData?.[side === 'left' ? 'overhang_crick_3prime' : 'overhang_watson_3prime'] || 0, duplex),
  })]));
  const columns = duplex ? { left: projectTerminalColumns(duplex, 'left', { contextBases, minimumColumns: 0 }), right: projectTerminalColumns(duplex, 'right', { contextBases, minimumColumns: 0 }) } : null;
  // These are already physical columns. Join like chains without trimming their
  // leading/trailing spaces, and never duplicate an overlapping short molecule.
  const row = columns ? (chain: 'watson' | 'crick') => columns.left.span.end < columns.right.span.start ? columns.left[chain] + '......' + columns.right[chain]
    : columns.left[chain] + columns.right[chain].slice(columns.left.span.end - columns.right.span.start) : null;
  return <li className="step-product-ends">
    {row && <pre role="img" aria-label={t('ui:stepFacts.combinedDuplexAccessible', {
      top: row('watson').trim(), bottom: row('crick').trim(), ...labels,
    })}>{row('watson') + '\n' + row('crick')}</pre>}
    <div className="step-end-descriptions"><span>{labels.left}</span><span>{labels.right}</span></div>
  </li>;
}

// Inspect the exact committed molecule shown by this dialog through the same
// backend DTO and column projector as the main editor's physical end panel.
export default function StepProductEnds({ sequenceId, sequenceData, contextBases = 2 }: StepProductEndsProps) {
  const { t } = useTranslation('ui');
  const { getInspectTerminalState } = useWorkbenchView();
  const inspectTerminalState = getInspectTerminalState();
  const [result, setResult] = React.useState<DisplayResult | null>(null);
  const [retry, setRetry] = React.useState(0);
  React.useEffect(() => {
    if (typeof sequenceData?.sequence !== 'string' || !inspectTerminalState) return undefined;
    let current = true;
    setResult({ sequenceId, basis: sequenceData, busy: true });
    Promise.resolve().then(() => inspectTerminalState({ sequenceId, sequenceData })).then(value => {
      const checked = validateEndDisplay(value.duplex, displayPhosphorylation(value.sequence.endChemistry));
      if ('error' in checked) throw new Error(checked.error);
      if (current) setResult({ sequenceId, basis: sequenceData, duplex: checked.duplex, warnings: value.warnings });
    }).catch(error => { if (current) setResult({ sequenceId, basis: sequenceData, error: error instanceof Error ? error : new Error(String(error)) }); });
    return () => { current = false; };
  }, [sequenceId, sequenceData, inspectTerminalState, retry]);
  const active = result?.sequenceId === sequenceId && result.basis === sequenceData ? result : null;
  return <>
    {active?.busy && <li role="status">{t('ui:stepFacts.endDisplayLoading')}</li>}
    {active?.error && <li><Alert severity="error" action={<Button size="small" onClick={() => setRetry(value => value + 1)}>{t('ui:stepFacts.retryEndDisplay')}</Button>}>
      {t('ui:stepFacts.endDisplayFailed', { message: active.error.message })}</Alert></li>}
    {active?.warnings?.map((warning, index) => <li key={index}><Alert severity="warning">{errorDisplayMessage(warning)}</Alert></li>)}
    <CombinedDuplex t={t} sequenceData={sequenceData} duplex={active?.duplex} contextBases={contextBases} />
    <li className="step-end-legend">{t('ui:stepFacts.strandDirections')}</li>
  </>;
}
