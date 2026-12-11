import React from 'react';
import type { Analysis, RowDisplay } from '@molbench/core/editor/types';
import type { OrfSettings } from '@molbench/core/editor/orfs';
import type { DisplaySettings, FindState } from '@molbench/core/editor/viewTypes';
import type { CatalogModel } from '@molbench/utils/enzymeCatalog';
import type { SearchAnalysis } from '@molbench/core/editor/search';
import type { WorkbenchView } from '../components/WorkbenchViewContext';
import type { SourceColoring } from './sourceColoring';

export type AnalysisDemand = 'cutsites' | 'orfs';
export type RequestedFacts<T> =
  | { readonly phase: 'unrequested' | 'pending' }
  | { readonly phase: 'error'; readonly error: unknown; readonly retry: () => void }
  | { readonly phase: 'ready'; readonly value: T };
export type SequenceAnalysis =
  | { readonly phase: 'unavailable' }
  | { readonly phase: 'ready'; readonly source: NonNullable<ReturnType<WorkbenchView['getCurrentEditorSource']>>; readonly analysis: Analysis; readonly display: DisplaySettings; readonly rowDisplay: RowDisplay; readonly frames: readonly number[]; readonly orfSettings: OrfSettings; readonly find:FindState; readonly search:SearchAnalysis;
      readonly catalog: CatalogModel; readonly sourceColoring: SourceColoring; readonly cutsites: RequestedFacts<Analysis['cutsites']>;
      readonly orfs: RequestedFacts<Analysis['orfs']>; readonly requestAnalysis: (demand: AnalysisDemand) => void };

/** One frame-owned derivation is shared by all panes; unavailable facts are never reported as zero results. */
const SequenceAnalysisContext = React.createContext<SequenceAnalysis | null>(null);
export default SequenceAnalysisContext;
export function useSequenceAnalysis(): SequenceAnalysis {
  const value = React.useContext(SequenceAnalysisContext);
  if (!value) throw new Error('Sequence analysis requires its frame provider');
  return value;
}
