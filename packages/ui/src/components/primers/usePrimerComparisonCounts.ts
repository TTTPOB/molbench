import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import React from 'react';
import { defineTask, useBackgroundTask } from '../../background/index.ts';
import { createPrimerComparisonCountsExecutor } from './primerRestrictionTasks.ts';

import type { WorkbenchView } from '../WorkbenchViewContext';
import type { CatalogModel } from '@molbench/utils/enzymeCatalog';

type CalculateProduct = WorkbenchView['calculatePrimerEnzymeProduct'];
type ProductInput = Parameters<CalculateProduct>[0];
type ComparisonProps = Omit<ProductInput, 'sequenceData'> & { sequenceData?: ProductInput['sequenceData'] | null; calculateProduct?: CalculateProduct; catalog: CatalogModel; enabled: boolean };
type Calculated = { basis: string; product: Awaited<ReturnType<CalculateProduct>>; error?: string };

const createPrimerComparisonCountsClient = defineTask(
  () => new Worker(new URL('./primerComparisonCounts.worker.ts', import.meta.url), { type: 'module' }),
  createPrimerComparisonCountsExecutor,
);
const emptyTemplate: Partial<ProductInput['sequenceData']> = {};
const primerInput = ({ id, name, sequence }: NonNullable<ProductInput['primers']>[number]) => ({ id, name, sequence });
export default function usePrimerComparisonCounts({ enabled, sequenceData: suppliedTemplate, bases, editedPrimerId, sources, primers, pcrContext, currentSourceId, currentPair, calculateProduct, catalog }: ComparisonProps) {
  const sequenceData = suppliedTemplate || emptyTemplate;
  const [calculated, setCalculated] = React.useState<Calculated | null>(null);
  // NN figures/notes and unrelated source metadata are not PCR sequence inputs.
  const inputPrimers = React.useMemo(() => primers?.map(primerInput), [primers]);
  const inputSources = React.useMemo(() => sources?.filter(source => source.type === 'PCRSource').map(({ id, type, input }) => ({ id, type, input })), [sources]);
  const context = React.useMemo(() => pcrContext ? { pair: pcrContext.pair, editedPrimerId: pcrContext.editedPrimerId,
    primers: pcrContext.primers?.map(primerInput), formValues: pcrContext.formValues } : undefined, [pcrContext]);
  const basisInput = { sequenceData: { id: sequenceData.id, sequence: sequenceData.sequence, circular: sequenceData.circular, overhang_crick_3prime: sequenceData.overhang_crick_3prime, overhang_watson_3prime: sequenceData.overhang_watson_3prime },
    bases, editedPrimerId, sources: inputSources, primers: inputPrimers, pcrContext: context, currentSourceId, currentPair };
  const basis = JSON.stringify(basisInput);
  // Keep the immutable typed input; JSON is only the calculation-facts equality key.
  const memo = React.useRef({ basis, input: basisInput });
  if (memo.current.basis !== basis) memo.current = { basis, input: basisInput };
  const input = memo.current.input;
  React.useEffect(() => {
    if (!enabled || !calculateProduct || !input.sequenceData.sequence || !dnaNonEmpty.test(input.bases)) return;
    const sequenceData = { ...input.sequenceData, sequence: input.sequenceData.sequence };
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const product = await calculateProduct({ ...input, sequenceData });
        if (active) setCalculated({ basis, product });
      } catch (error) {
        // Human-requested recovery: explicitly fall back to TEMPLATE counts, never stale product counts.
        if (active) setCalculated({ basis, product: null, error: error instanceof Error && error.message ? error.message : String(error) });
      }
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [enabled, basis, input, calculateProduct]);
  const current = enabled && calculated?.basis === basis ? calculated : null;
  const product = current?.product;
  const templateSequence = sequenceData.sequence, templateCircular = !!sequenceData.circular;
  const productSequence = product?.sequence, productCircular = !!product?.circular;
  const sameCounts = productSequence === templateSequence && productCircular === templateCircular;
  const templateInput = React.useMemo(() => enabled && templateSequence ? { sequence: templateSequence, circular: templateCircular, catalog } : null,
    [enabled, templateSequence, templateCircular, catalog]);
  const productInput = React.useMemo(() => !sameCounts && productSequence ? { sequence: productSequence, circular: productCircular, catalog } : null,
    [sameCounts, productSequence, productCircular, catalog]);
  const templateFacts = useBackgroundTask(createPrimerComparisonCountsClient, templateInput);
  const productFacts = useBackgroundTask(createPrimerComparisonCountsClient, productInput);
  const currentProductFacts = sameCounts ? templateFacts : productFacts;
  const showProduct = !!product && (currentProductFacts.phase === 'ready' || !productSequence);
  const visibleCounts = showProduct ? currentProductFacts : templateFacts;
  return { counts: visibleCounts.phase === 'ready' ? visibleCounts.value : null,
    scope: showProduct ? 'product' : 'template', error: current?.error,
    countsFailure: currentProductFacts.phase === 'error' ? currentProductFacts : !showProduct && templateFacts.phase === 'error' ? templateFacts : null,
    pending: currentProductFacts.phase === 'pending' || !showProduct && templateFacts.phase === 'pending'
      || (!!calculateProduct && enabled && !current && !!templateSequence && dnaNonEmpty.test(bases)) };
}
