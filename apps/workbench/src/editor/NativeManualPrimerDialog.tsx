import { useProjectSelector } from '@molbench/ui/components/WorkbenchViewContext';
import React from 'react';
import ManualPrimerDialog from '@molbench/ui/components/primers/ManualPrimerDialog';
import { sequenceDataFromOve } from '@molbench/utils/coordinates';
import { referencedPrimer } from '@molbench/utils/manualPrimer';
import { useCurrentEditorSource } from './useCurrentEditorSource.ts';

// The dialog consumes the same canonical molecule as the current canvas.
export default function NativeManualPrimerDialog(props: Omit<React.ComponentProps<typeof ManualPrimerDialog>, 'sequenceData'>) {
  const source = useCurrentEditorSource();
  const primers = useProjectSelector(cloning => cloning.primers);
  const initialValues = React.useMemo(() => {
    const initial = props.initialValues || {};
    if (initial.oligoFeatures == null) return initial;
    const reference = referencedPrimer(initial, primers);
    const sequence = initial.bases ?? initial.sequence ?? reference?.sequence;
    const local = sequenceDataFromOve({ sequence, circular: false, oligoFeatures: initial.oligoFeatures });
    return { ...initial, oligoFeatures: local.oligoFeatures };
  }, [props.initialValues, primers]);
  // The active source owns template identity; molecule metadata may omit it.
  const sequenceData = React.useMemo(() => source ? { ...source.molecule, id: source.sequenceId } : null, [source]);
  if (!sequenceData) throw new Error('Manual primer dialog requires an active DNA source');
  return <ManualPrimerDialog {...props} sequenceData={sequenceData} initialValues={initialValues} />;
}
