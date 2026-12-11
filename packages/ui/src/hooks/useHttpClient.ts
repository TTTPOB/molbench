import React from 'react';
import getHttpClient from '@molbench/utils/getHttpClient';
import { useConfig } from './useConfig';

export default function useHttpClient() {
  const { externalRequestsEnabled, allowedExternalUrlPrefixes, httpAdapter } = useConfig();
  return React.useMemo(() => getHttpClient({ externalRequestsEnabled, allowedExternalUrlPrefixes, adapter: httpAdapter }), [externalRequestsEnabled, allowedExternalUrlPrefixes, httpAdapter]);
}
