import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { Project } from '@molbench/protocol/schema';
import type { ViewportSelection } from '@molbench/protocol/session';

// Startup has no document projection; loaded fields come from projectSnapshotData.
export type CloningProjectionState = Partial<ProjectSnapshotData> & {
  sources: ProjectSnapshotData['sources'];
  sequences: ProjectSnapshotData['sequences'];
  primers: ProjectSnapshotData['primers'];
  files: ProjectSnapshotData['files'];
  sourcesWithHiddenAncestors?: ProjectSnapshotData['sources'][number]['id'][];
  moleculesById: ProjectSnapshotData['moleculesById'];
  mainSequenceId: ViewportSelection['sequenceId'] | null;
  target?: Project['target'];
  replayRecipes?: Project['replayRecipes'];
  keepInputBaselines?: Project['keepInputBaselines'];
};
const initialState: CloningProjectionState = { sources: [], sequences: [], primers: [], files: [], sourcesWithHiddenAncestors: [], description: '', moleculesById: {}, mainSequenceId: null };

// Read-only content projection. Canonical selection stays in its scoped viewport owner.
const cloningSlice = createSlice({
  name: 'cloning',
  initialState,
  reducers: { projectSnapshotReplaced: (_state, action: PayloadAction<CloningProjectionState>) => action.payload },
});

export const { projectSnapshotReplaced } = cloningSlice.actions;
export default cloningSlice.reducer;
