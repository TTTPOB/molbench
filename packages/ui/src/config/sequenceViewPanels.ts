import type { EditorViewPanel } from '@molbench/core/editor/viewTypes';
export type { EditorViewPanel } from '@molbench/core/editor/viewTypes';

export const DISPLAY_RAIL_WIDTH = 72;



export interface SequenceViewPanel extends EditorViewPanel {
  id: 'map' | 'sequence' | 'properties' | 'sequencing';
  name: string;
}

export const mainEditorPanels: SequenceViewPanel[][] = [[
  { id: 'map', name: 'Map', mapLayout: 'linear' },
  { id: 'sequence', name: 'Sequence', active: true },
  { id: 'properties', name: 'Properties' },
  { id: 'sequencing', name: 'Alignments' },
]];

export const mapLayoutPanels = <Panel extends EditorViewPanel>(panels: readonly (readonly Panel[])[], mapLayout: 'linear' | 'circular') => panels.map(group => group.map(panel => panel.id === 'map' ? { ...panel, mapLayout } : panel));

const lastActive = (panel: EditorViewPanel) => 'lastActive' in panel && typeof panel.lastActive === 'number' ? panel.lastActive : 0;

export const activeSequencePanel = (panels: readonly (readonly EditorViewPanel[])[]) => panels.flat().filter(panel => panel.active)
  .reduce<EditorViewPanel | undefined>((latest, panel) => !latest || lastActive(panel) > lastActive(latest) ? panel : latest, undefined);

export const activateSequencePanel = <Panel extends EditorViewPanel>(panels: readonly (readonly Panel[])[], id: string) => {
  const now = Math.max(Date.now(), ...panels.flat().map(panel => lastActive(panel) + 1));
  return panels.map(group => group.some(panel => panel.id === id)
    ? group.map(panel => ({ ...panel, active: panel.id === id, ...(panel.id === id ? { lastActive: now } : {}) })) : group);
};

export function closeSequencePanel(panels: readonly (readonly EditorViewPanel[])[], id: string) {
  return panels.map(group => {
    const index = group.findLastIndex(panel => panel.id === id);
    if (index < 0) return group;
    const remaining = group.filter((_, position) => position !== index);
    let mostRecent: EditorViewPanel | undefined;
    for (const panel of remaining) if (!mostRecent || lastActive(panel) > lastActive(mostRecent)) mostRecent = panel;
    return remaining.map(panel => panel === mostRecent ? { ...panel, active: true } : panel);
  }).filter(group => group.length);
}

export function splitSequencePanel(panels: readonly (readonly EditorViewPanel[])[], id: string) {
  const first = panels[0], moving = first?.find(panel => panel.id === id);
  if (!first || !moving) return panels;
  return activateSequencePanel([first.filter(panel => panel.id !== id).map((panel, index) => ({ ...panel, active: index === 0 })), [{ ...moving, active: true }]], id);
}

export const collapseSequencePanels = (panels: readonly (readonly EditorViewPanel[])[], id = activeSequencePanel(panels)?.id) => {
  if (!id) return panels;
  return activateSequencePanel([panels.flat().map(panel => ({ ...panel, fullScreen: false }))], id);
};

export const closeSequencePane = (panels: readonly (readonly EditorViewPanel[])[], group: number) => {
  const remaining = panels.filter((_, index) => index !== group);
  return collapseSequencePanels(panels, activeSequencePanel(remaining)?.id);
};

export const toggleSequencePanelFullscreen = (panels: readonly (readonly EditorViewPanel[])[], id: string) => activateSequencePanel(panels.map(group => {
  const contains = group.some(panel => panel.id === id);
  return group.map(panel => ({ ...panel, active: panel.id === id ? true : contains ? false : panel.active,
    fullScreen: panel.id === id ? !panel.fullScreen : contains ? false : panel.fullScreen }));
}), id);

export function openSequencePanel(panels: readonly (readonly EditorViewPanel[])[], panel: EditorViewPanel) {
  const existing = panels.some(group => group.some(item => item.id === panel.id));
  return activateSequencePanel(existing ? panels : panels.map((group, index) => index === 0 ? [panel, ...group] : group), panel.id);
}
