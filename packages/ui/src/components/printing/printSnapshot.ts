import type { EnzymeGroups } from '@molbench/utils/enzymeGroups';
import type { SequenceAnalysis } from '../../editor/SequenceAnalysisContext';
import { projectMapAnalysis } from '../../editor/maps/mapAnalysis.ts';

export type ReadyAnalysis = Extract<SequenceAnalysis, { phase: 'ready' }>;
export const freezePrintSource = (captured: ReadyAnalysis, current: ReadyAnalysis, groups: EnzymeGroups) => {
  const { source, display, rowDisplay } = captured;
  const circular = projectMapAnalysis(current.analysis, display.restrictionEnzymes?.enzymeDisplayFilter, rowDisplay, current.catalog.byName, groups);
  const sourceColors = display.showSourceColors && captured.sourceColoring.status === 'ready' ? captured.sourceColoring.runs : undefined;
  return structuredClone({ source, display, rowDisplay, circular, sourceColors, analysis: { ...current.analysis, cutsites: circular.cutsites } });
};
export type PrintSnapshot = ReturnType<typeof freezePrintSource>;
