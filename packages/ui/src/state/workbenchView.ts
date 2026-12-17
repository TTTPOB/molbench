import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import type { AlertProps } from '@mui/material';

export type WorkbenchAlert = Pick<AlertProps, 'severity'> & { message: string };
interface AppInfo { frontendVersion?: string; backendVersion?: string; schemaVersion?: string }
interface WorkbenchViewState { alerts: WorkbenchAlert[]; appInfo: AppInfo }
const initialState: WorkbenchViewState = { alerts: [], appInfo: {} };

const slice = createSlice({
  name: 'workbenchView',
  initialState,
  reducers: {
    addAlert(state, { payload }: PayloadAction<WorkbenchAlert>) { state.alerts.push(payload); },
    removeAlert(state, { payload }: PayloadAction<string>) { state.alerts = state.alerts.filter(alert => alert.message !== payload); },
    updateAppInfo(state, { payload }: PayloadAction<AppInfo>) { Object.assign(state.appInfo, payload); },
  },
});
export const viewActions = slice.actions;
export default slice.reducer;
