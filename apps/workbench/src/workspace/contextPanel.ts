import type { SearchScopeRequest } from '../materials/search/searchScope.ts';
import type { ValidatedProject } from '@molbench/core/document/projectModel';

export type WorkbenchToolParameters = SearchScopeRequest & {
  targetId?: number; reloadRequest?: { handle: FileSystemFileHandle } | null;
  primerId?: ValidatedProject['strategy']['primers'][number]['id'];
};
export type WorkbenchTool = WorkbenchToolParameters & { type: string; targetRecordKey?: string };

export type ContextView = 'design' | 'results' | 'tools';
export type ContextIntent =
  | { type: 'open'; view: Exclude<ContextView, 'tools'> }
  | { type: 'openTool'; tool: WorkbenchTool }
  | { type: 'select'; view: ContextView }
  | { type: 'receive' | 'changeOwner' | 'collapse' }
  | { type: 'closeTool' }
  | { type: 'replaceTarget'; id: number };
export type NavigateContext = (intent: ContextIntent) => void;

export type ContextPanel = {
  view: ContextView | null;
  tool: WorkbenchTool | null;
  focus: Extract<ContextIntent, { type: 'open' }> | null;
};
export const closedPanel: ContextPanel = { view: null, tool: null, focus: null };

// Only explicit opens request focus. Selecting a tab keeps focus on the tab;
// receiving a result never repeats a user gesture or changes the canvas target.
export function contextPanelReducer(panel: ContextPanel, intent: ContextIntent): ContextPanel {
  const { view, tool } = panel;
  switch (intent.type) {
    case 'open': return { view: intent.view, tool, focus: intent };
    case 'openTool': return { view: 'tools', tool: intent.tool, focus: null };
    case 'select': return { view: intent.view, tool, focus: null };
    case 'receive': return { view: 'results', tool, focus: null };
    case 'changeOwner': return closedPanel;
    case 'collapse': return { ...closedPanel, tool };
    case 'closeTool': return { ...closedPanel, view: view === 'tools' ? null : view };
    case 'replaceTarget': return tool ? { ...panel, tool: { ...tool, targetId: intent.id, reloadRequest: null } } : panel;
  }
}
