import { useMemo } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { grey } from '@mui/material/colors';
import type { SourceColorRun } from '@molbench/core/editor/types';
import { legibleOnWhite } from '@molbench/core/editor/cutsitePaint';
import { splitSpan } from '@molbench/protocol/coordinates';
import type { CloningProjectionState } from '../state/cloning';
import { cloningSchematicModel, productSourceRanges } from '../components/cloningSchematic/cloningSchematicModel';
import { colorOf } from '../components/cloningSchematic/schematicHighlight';
import { useWorkbenchView, type WorkbenchView } from '../components/WorkbenchViewContext';

// Source colours paint letters and the thin backbone, so every colour must read as
// text on white. Input hues keep the schematic palette, darkened only where needed.
// The added region is the lightest grey that still passes; overlap stays near-black.
const specialColors = { overlap: grey[800], added: grey[600] };
const inputColor = (index: number) => legibleOnWhite(colorOf(index));
type Input = NonNullable<ReturnType<WorkbenchView['getCurrentEditorSource']>>;
type LegendEntry = { color: string } & (
  | { kind: 'input'; index: number; name: string }
  | { kind: 'overlap' | 'added' }
);
export type SourceColoring =
  | { status: 'startingMaterial' | 'missingRanges' | 'pending' }
  | { status: 'ready'; legend: readonly LegendEntry[]; runs: readonly SourceColorRun[] };

/** One recorded-step analysis for every Main pane. Selection and view state are not inputs. */
export function useSourceColoring(current: Input | null): SourceColoring {
  const id = current?.sequenceId;
  const { source, product, molecules, primers, pending } = useSelector(({ cloning }: { cloning: CloningProjectionState }) => ({
    source: cloning.sources.find(step => step.id === id),
    product: id === undefined ? undefined : cloning.moleculesById[id],
    molecules: cloning.moleculesById,
    primers: cloning.primers,
    pending: id !== undefined && cloning.pendingRecompute?.includes(id),
  }), shallowEqual);
  const { getMaterialDisplayName } = useWorkbenchView();
  const sequence = current?.molecule.sequence, circular = !!current?.molecule.circular;
  return useMemo<SourceColoring>(() => {
    if (!source?.input.length) return { status: 'startingMaterial' };
    if (pending) return { status: 'pending' };
    if (!product || sequence !== product.sequence || circular !== !!product.circular) return { status: 'missingRanges' };
    const model = cloningSchematicModel({ source, readMolecule: inputId => molecules[inputId], primers,
      nameOf: inputId => inputId == null ? '' : primers.find(primer => primer.id === inputId)?.name || getMaterialDisplayName(inputId) || '' });
    const placement = model && productSourceRanges(model);
    if (!model || !placement?.length) return { status: 'missingRanges' };
    const legend: LegendEntry[] = model.inputs.filter(input => placement.some(range => range.kind === 'input' && range.inputIndex === input.index))
      .map(input => ({ kind: 'input', index: input.index, name: input.name, color: inputColor(input.index) }));
    for (const kind of ['overlap', 'added'] as const) {
      if (placement.some(range => range.kind === kind)) legend.push({ kind, color: specialColors[kind] });
    }
    const context = { length: product.sequence.length, circular };
    const runs = placement.flatMap(range => splitSpan(range.span, context).map(span => ({ start: span.start, end: span.end,
      color: range.kind === 'input' ? inputColor(range.inputIndex) : specialColors[range.kind] })))
      .sort((a, b) => a.start - b.start);
    return { status: 'ready', legend, runs };
  }, [source, product, molecules, primers, pending, getMaterialDisplayName, sequence, circular]);
}
