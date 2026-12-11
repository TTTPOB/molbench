import { mainEditorPanels } from './sequenceViewPanels';

export default {
  isFullscreen: false,
  readOnly: false,
  disableBpEditing: true,
  hideSingleImport: true,
  // Partial annotations are clipped, not copied as falsely complete features.
  copyOptions: { features: true, partialFeatures: true, parts: true, partialParts: true },
  annotationVisibility: { features: true, primers: true, reverseSequence: true, cutsites: false },
  adjustCircularLabelSpacing: true,
  panelsShown: mainEditorPanels,
  massageCmds: <Commands extends Record<string, { hotkey?: unknown }>>(cmds: Commands) => {
    // Workbench focus routing owns bindings; all entry points share annotated edits.
    Object.keys(cmds).forEach((key) => {
      delete cmds[key].hotkey;
    });
    return cmds;
  },
};
