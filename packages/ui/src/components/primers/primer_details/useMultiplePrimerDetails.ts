import React from 'react';
import { t } from '@molbench/i18n';
import error2String from '@molbench/utils/error2String';
import { usePrimerDetailsEndpoints } from './usePrimerDetailsEndpoints';

import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type RequestStatusWrapper from '../../form/RequestStatusWrapper';

type PrimerInput = Pick<ProjectSnapshotData['primers'][number], 'id' | 'name' | 'sequence'>;
type PrimerDetails = Awaited<ReturnType<ReturnType<typeof usePrimerDetailsEndpoints>['getPrimerDetails']>> & PrimerInput;
type RequestStatus = React.ComponentProps<typeof RequestStatusWrapper>['requestStatus'];

export default function useMultiplePrimerDetails(primers: readonly PrimerInput[]) {
  const [primerDetails, setPrimerDetails] = React.useState<PrimerDetails[]>([]);
  const [connectionAttempt, setConnectionAttempt] = React.useState(0);
  const [requestStatus, setRequestStatus] = React.useState<RequestStatus>({ status: 'loading' });

  const retryGetPrimerDetails = () => { setPrimerDetails([]); setRequestStatus({ status: 'loading' }); setConnectionAttempt(prev => prev + 1); };

  const { getPrimerDetails } = usePrimerDetailsEndpoints();
  React.useEffect(() => {
    let active = true;
    setPrimerDetails([]);
    const fetchPrimerDetails = async () => {
      try {
        setRequestStatus({ status: 'loading' });
        const details1 = await Promise.all(primers.map(async primer => {
          try { return { primer, detail: await getPrimerDetails(primer.sequence) }; }
          catch (cause) { throw new Error(t('ui:inputErrors.primerDetailsFailed', { name: primer.name, id: primer.id, reason: error2String(cause) })); }
        }));
        const details2 = details1.map(({ primer, detail }) => ({ ...primer, ...detail, id: primer.id, name: primer.name, sequence: primer.sequence }));
        if (!active) return;
        setPrimerDetails(details2);
        setRequestStatus({ status: 'success' });
      } catch (error) {
        if (!active) return;
        setRequestStatus({ status: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    };
    fetchPrimerDetails();
    return () => { active = false; };
  }, [primers, connectionAttempt, getPrimerDetails]);

  return { primerDetails, retryGetPrimerDetails, requestStatus };
}
