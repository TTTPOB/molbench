import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { BrowserConfig } from '@molbench/protocol/browserConfig';
import type { HttpClientAdapter } from '@molbench/utils/getHttpClient';

// Runtime hosts can inject a service base without changing the browser wire contract.
// A host with no algorithm service behind it can also answer its calls in the page.
export type ProviderConfig = Omit<BrowserConfig, 'algorithmApiBasePath'> & { algorithmApiBasePath: string; httpAdapter?: HttpClientAdapter };
const ConfigContext = createContext<{ config: ProviderConfig } | null>(null);

export function ConfigProvider({ config, children }: { config: ProviderConfig; children: ReactNode }) {
  if (!config) {
    throw new Error('ConfigProvider requires a config prop');
  }
  const value = useMemo(() => ({ config }), [config]);
  return <ConfigContext.Provider value={value}>{children}</ConfigContext.Provider>;
}

export function useConfig(): ProviderConfig {
  const context = useContext(ConfigContext);
  if (context === null) {
    throw new Error('useConfig must be used within a ConfigProvider');
  }
  return context.config;
}

export default ConfigProvider;
