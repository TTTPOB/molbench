import type { EditorViewPanel } from '@molbench/core/editor/viewTypes';
export type { EditorViewPanel } from '@molbench/core/editor/viewTypes';

export const DISPLAY_RAIL_WIDTH = 72;

const builtInNames = new Map<string, readonly string[]>([
  ['map', ['Map']],
  ['sequencing', ['Alignments']],
  ['sequence', ['Sequence', 'Sequence Map']],
  ['properties', ['Properties']],
  ['digestTool', ['New Digest']],
]);

/** Translate built-in panel defaults, never caller-supplied custom tab names. */
export function editorPanelName({ id, name }: Pick<EditorViewPanel, 'id' | 'name'>, t: (key: string) => string) {
  const defaults = builtInNames.get(id);
  return defaults && (!name || defaults.includes(name)) ? t('ove:panels.' + id) : name;
}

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
  const target = panels.find(group => group.some(panel => panel.id === id));
  if (!target) return panels;
  const now = Math.max(Date.now(), ...panels.flat().map(panel => lastActive(panel) + 1));
  // Fullscreen belongs to the visible pane, but its marker follows the selected tab.
  const fullscreen = target.some(panel => panel.fullScreen);
  const leaveFullscreen = (panel: Panel) => panel.fullScreen ? { ...panel, fullScreen: false } : panel;
  return panels.map(group => {
    if (group !== target) return group.some(panel => panel.fullScreen) ? group.map(leaveFullscreen) : group;
    return group.map(panel => panel.id === id
      ? { ...panel, active: true, lastActive: now, ...(fullscreen ? { fullScreen: true } : {}) }
      : { ...leaveFullscreen(panel), active: false });
  });
};

export function closeSequencePanel(panels: readonly (readonly EditorViewPanel[])[], id: string) {
  return panels.map(group => {
    const index = group.findLastIndex(panel => panel.id === id);
    if (index < 0) return group;
    const remaining = group.filter((_, position) => position !== index);
    if (remaining.some(panel => panel.active)) return remaining;
    let mostRecent: EditorViewPanel | undefined;
    for (const panel of remaining) if (!mostRecent || lastActive(panel) > lastActive(mostRecent)) mostRecent = panel;
    return remaining.map(panel => panel === mostRecent ? { ...panel, active: true } : panel);
  }).filter(group => group.length);
}

export const canSplitSequencePane = (panels: readonly EditorViewPanel[]) => panels.length > 1 && !panels.some(panel => panel.fullScreen);

export function splitSequencePanel(panels: readonly (readonly EditorViewPanel[])[], id: string) {
  const first = panels[0], moving = first?.find(panel => panel.id === id);
  if (panels.length !== 1 || !first || !moving || !canSplitSequencePane(first)) return panels;
  const remaining = first.filter(panel => panel !== moving);
  const map = remaining.find(panel => panel.id === 'map');
  const sequence = remaining.find(panel => panel.id === 'sequence');
  // A fresh document starts on Sequence without an activation timestamp.
  const preferMap = map && sequence && (map.active || (!sequence.active && lastActive(map) > lastActive(sequence)));
  const left = preferMap ? map : sequence ?? map ?? remaining[0];
  return activateSequencePanel([remaining.map(panel => ({ ...panel, active: panel === left })), [{ ...moving, active: true }]], id);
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
