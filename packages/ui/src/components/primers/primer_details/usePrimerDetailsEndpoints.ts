import { useCallback } from 'react';
import useBackendRoute from '../../../hooks/useBackendRoute';
import useHttpClient from '../../../hooks/useHttpClient';
import { isEqual } from 'lodash-es';
import { useSelector } from 'react-redux';
import { validateAlgorithmResponse } from '@molbench/utils/error2String';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

export function usePrimerDetailsEndpoints() {
  const backendRoute = useBackendRoute();
  const httpClient = useHttpClient();
  const globalPrimerSettings = useSelector((state: { cloning: Pick<ProjectSnapshotData, 'globalPrimerSettings'> }) => state.cloning.globalPrimerSettings, isEqual);
  const url = backendRoute('primer_details');
  const heterodimerUrl = backendRoute('primer_heterodimer');
  // Each explicit check reaches the calculator. Stable callbacks keep the
  // consumers' effects independent of ordinary component rerenders.
  const getPrimerDetails = useCallback(async (sequence: string, sequence_scope = 'complete-primer') => {
    const response = await httpClient.post(url, { sequence, settings: globalPrimerSettings, sequence_scope });
    const data: unknown = response.data;
    return { ...validateAlgorithmResponse('PrimerDetailsResponse', data, { status: response.status, operation: 'primer_details' }), length: sequence.length };
  }, [url, httpClient, globalPrimerSettings]);
  const getHeterodimerDetails = useCallback(async (sequence1: string, sequence2: string) => {
    const response = await httpClient.post(heterodimerUrl, { sequence1, sequence2, settings: globalPrimerSettings });
    const data: unknown = response.data;
    return validateAlgorithmResponse('ThermodynamicResult', data, { status: response.status, operation: 'primer_heterodimer' });
  }, [heterodimerUrl, httpClient, globalPrimerSettings]);
  return { getPrimerDetails, getHeterodimerDetails, globalPrimerSettings };
}
