import { useDispatch } from 'react-redux';
import type { viewActions, WorkbenchAlert } from '../state/workbenchView';

export default function useAlerts({ actions }: { actions: Pick<typeof viewActions, 'addAlert' | 'removeAlert'> }) {
  const dispatch = useDispatch();

  const addAlert = (alert: WorkbenchAlert) => {
    dispatch(actions.addAlert(alert));
  };

  const removeAlert = (message: string) => {
    dispatch(actions.removeAlert(message));
  };

  return { addAlert, removeAlert };
}
