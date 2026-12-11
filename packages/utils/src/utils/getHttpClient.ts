import { t } from '@molbench/i18n/runtime';
import axios from 'axios';
import type { AxiosAdapter } from 'axios';
import type { BrowserConfig } from '@molbench/protocol/browserConfig';

/** An in-page transport for a host that answers the algorithm API without a network service. */
export type HttpClientAdapter = AxiosAdapter;

export default function getHttpClient({ externalRequestsEnabled = false, allowedExternalUrlPrefixes = [], adapter }: Partial<Pick<BrowserConfig, 'externalRequestsEnabled' | 'allowedExternalUrlPrefixes'>> & { adapter?: HttpClientAdapter } = {}) {
  const client = axios.create(adapter ? { adapter } : undefined);
  client.interceptors.request.use(config => {
    const url = new URL(String(config.url), config.baseURL || window.location.origin);
    const sameOrigin = url.origin === window.location.origin;
    if (!sameOrigin && (!externalRequestsEnabled || !allowedExternalUrlPrefixes.some(prefix => url.href.startsWith(prefix)))) {
      return Promise.reject(Object.assign(new Error(t('ui:inputErrors.urlBlocked', { url: url.href })), { code: 'REQUEST_URL_BLOCKED', params: { url: url.href } }));
    }
    return config;
  }, error => Promise.reject(error));
  return client;
}
