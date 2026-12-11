import { t } from '@molbench/i18n';
import error2String from '@molbench/utils/error2String';
import React from 'react';
import { isEqual } from 'lodash-es';
import { useSelector } from 'react-redux';
import { getPrimerBindingInfoFromSource } from '@molbench/core/document/projectGraph';
import { usePrimerDetailsEndpoints } from './usePrimerDetailsEndpoints';

import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type RequestStatusWrapper from '../../form/RequestStatusWrapper';

type BindingInfo = ReturnType<typeof getPrimerBindingInfoFromSource>;
type Endpoints = ReturnType<typeof usePrimerDetailsEndpoints>;
type PrimerDetails = Awaited<ReturnType<Endpoints['getPrimerDetails']>> & Pick<NonNullable<BindingInfo['fwdPrimer']>, 'id' | 'name' | 'sequence'>;
type PCRDetail = Pick<BindingInfo, 'sourceId' | 'sourceType'> & {
  fwdPrimer: PrimerDetails;
  rvsPrimer: PrimerDetails;
  heterodimer: Awaited<ReturnType<Endpoints['getHeterodimerDetails']>>;
};
type RequestStatus = React.ComponentProps<typeof RequestStatusWrapper>['requestStatus'];
type PCRState = { cloning: Pick<ProjectSnapshotData, 'primers'> };

export function usePCRDetails(sources: readonly Parameters<typeof getPrimerBindingInfoFromSource>[1][]) {
  const [pcrDetails, setPcrDetails] = React.useState<PCRDetail[]>([]);
  const [requestStatus, setRequestStatus] = React.useState<RequestStatus>({ status: 'loading', message: '' });
  const [connectionAttempt, setConnectionAttempt] = React.useState(0);
  const retryGetPCRDetails = () => { setPcrDetails([]); setRequestStatus({ status: 'loading' }); setConnectionAttempt(prev => prev + 1); };

  const { getPrimerDetails, getHeterodimerDetails } = usePrimerDetailsEndpoints();
  const bindingInfos = useSelector((state: PCRState) => {
    const { primers } = state.cloning;

    return sources.map((source) => {
      const bindingInfo = getPrimerBindingInfoFromSource(primers, source);
      if (bindingInfo.fwdPrimer === null || bindingInfo.rvsPrimer === null) {
        throw new Error('usePCRDetails expects completed PCR or oligo hybridization sources');
      }
      return bindingInfo;
    });
  }, isEqual);

  React.useEffect(() => {
    let active = true;
    setPcrDetails([]);
    const fetchPrimerDetails = async (bindingInfo: (typeof bindingInfos)[number]) => {
      const forward = await getPrimerDetails(bindingInfo.fwdPrimer.sequence.slice(-bindingInfo.fwdLength), 'annealing-region');
      const fwdPrimer = { ...bindingInfo.fwdPrimer, ...forward, id: bindingInfo.fwdPrimer.id, name: bindingInfo.fwdPrimer.name, sequence: bindingInfo.fwdPrimer.sequence };
      const reverse = await getPrimerDetails(bindingInfo.rvsPrimer.sequence.slice(-bindingInfo.rvsLength), 'annealing-region');
      const rvsPrimer = { ...bindingInfo.rvsPrimer, ...reverse, id: bindingInfo.rvsPrimer.id, name: bindingInfo.rvsPrimer.name, sequence: bindingInfo.rvsPrimer.sequence };
      const heterodimer = await getHeterodimerDetails(bindingInfo.fwdPrimer.sequence, bindingInfo.rvsPrimer.sequence);
      return { sourceId: bindingInfo.sourceId, sourceType: bindingInfo.sourceType, fwdPrimer, rvsPrimer, heterodimer };
    };
    const getAllDetails = async () => {
      setRequestStatus({ status: 'loading', message: t('ui:loading') });
      try {
        const details = await Promise.all(bindingInfos.map(async bindingInfo => {
          try { return await fetchPrimerDetails(bindingInfo); }
          catch (cause) { throw new Error(t('ui:inputErrors.pcrDetailsFailed', { id: bindingInfo.sourceId, forward: bindingInfo.fwdPrimer.name, reverse: bindingInfo.rvsPrimer.name, reason: error2String(cause) })); }
        }));
        if (!active) return;
        setPcrDetails(details);
        setRequestStatus({ status: 'success', message: '' });
      } catch (error) {
        if (!active) return;
        setRequestStatus({ status: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    };
    getAllDetails();
    return () => { active = false; };
  }, [bindingInfos, connectionAttempt, getPrimerDetails, getHeterodimerDetails]);

  return { pcrDetails, retryGetPCRDetails, requestStatus };
}
