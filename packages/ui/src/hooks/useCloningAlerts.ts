
import { viewActions } from '../state/workbenchView.ts';
import useAlerts from './useAlerts';

export default function useCloningAlerts() {
  return useAlerts({ actions: viewActions });
}
