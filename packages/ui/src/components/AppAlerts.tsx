import { Alert } from '@mui/material';
import { isEqual } from 'lodash-es';
import React from 'react';
import { useSelector } from 'react-redux';
import ExternalServicesStatusCheck from './ExternalServicesStatusCheck';
import type workbenchView from '../state/workbenchView';

type AlertProjection = Pick<ReturnType<typeof workbenchView>, 'alerts'>;
type AppAlertsProps<ReducerName extends string> = { reducerName: ReducerName; removeAlert: (message: string) => void };

function AppAlerts<ReducerName extends string>({ reducerName, removeAlert }: AppAlertsProps<ReducerName>) {
  const { alerts } = useSelector((state: Record<ReducerName, AlertProjection>) => state[reducerName], isEqual);
  return (
    <div className="app-alerts-container" style={{ position: 'absolute' }}>
      <div id="global-error-message-wrapper">
        {alerts.map((alert, index) => (<Alert key={index} severity={alert.severity} onClose={() => { removeAlert(alert.message); }}>{alert.message}</Alert>))}
        <ExternalServicesStatusCheck />
      </div>
    </div>
  );
}

export default AppAlerts;
