import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import type { AlertProps } from '@mui/material';
import type { Identifier } from '@molbench/protocol/schema';
import type { SequencingAlignmentModel } from '@molbench/core/editor/sequencingAlignment';

export type WorkbenchAlert = Pick<AlertProps, 'severity'> & { message: string };
interface AppInfo { frontendVersion?: string; backendVersion?: string; schemaVersion?: string }
export interface SequencingProjection {
  documentKey: string;
  sequenceId: Identifier;
  model: SequencingAlignmentModel;
}
interface WorkbenchViewState { alerts: WorkbenchAlert[]; appInfo: AppInfo; sequencing: SequencingProjection | null }
const initialState: WorkbenchViewState = { alerts: [], appInfo: {}, sequencing: null };

const slice = createSlice({
  name: 'workbenchView',
  initialState,
  reducers: {
    publishSequencing(state, { payload }: PayloadAction<SequencingProjection | null>) { return { ...state, sequencing: payload }; },
    addAlert(state, { payload }: PayloadAction<WorkbenchAlert>) { state.alerts.push(payload); },
    removeAlert(state, { payload }: PayloadAction<string>) { state.alerts = state.alerts.filter(alert => alert.message !== payload); },
    updateAppInfo(state, { payload }: PayloadAction<AppInfo>) { Object.assign(state.appInfo, payload); },
  },
});
export const viewActions = slice.actions;
export default slice.reducer;
