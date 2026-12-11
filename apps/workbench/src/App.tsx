import React, { useState, useEffect } from 'react';
import { useTranslation } from '@molbench/i18n';
import { ConfigProvider } from '@molbench/ui/providers/ConfigProvider';
import getHttpClient from '@molbench/utils/getHttpClient';
import { BRIDGE_HTTP_PATHS } from '@molbench/protocol';
import { validateBrowserConfig } from '@molbench/protocol/browserConfig';
import WorkbenchApp from './workspace/WorkbenchApp.tsx';
import WorkspaceGateway from './workspace/WorkspaceGateway.tsx';
import LoadingState from '@molbench/ui/components/LoadingState';
import { Alert, AlertTitle, Box, ThemeProvider, createTheme } from '@mui/material';
import { createWorkbenchTheme } from '@molbench/ui/theme/workbenchTheme';
const startupTheme = createWorkbenchTheme(createTheme(), 'en');

// Bootstrap is same-origin only; the bridge publishes the runtime policy.

function AppContent() {
  return (
    <div className="App">
      <WorkspaceGateway><WorkbenchApp /></WorkspaceGateway>
    </div>
  );
}

function App() {
  const [config, setConfig] = useState<ReturnType<typeof validateBrowserConfig> | null>(null);
  const { t } = useTranslation('common');
  const [message, setMessage] = useState('loadingConfig');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function loadConfig() {
      setMessage('loadingConfig');
      try {
        const { data } = await getHttpClient().get('/collab' + BRIDGE_HTTP_PATHS.config, { signal: controller.signal, timeout: 30000 });
        if (controller.signal.aborted) return;
        try { setConfig(validateBrowserConfig(data)); }
        catch { setMessage('invalidConfig'); }
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error('Failed to load config:', error);
        setMessage('failedConfig');
      }
    }

    loadConfig();
    return () => controller.abort();
  }, [attempt]);

  // Without a secure context the browser withholds crypto.randomUUID and the file system APIs the workbench needs.
  if (!window.isSecureContext) {
    return <ThemeProvider theme={startupTheme}>
      <Box sx={{ maxWidth: 640, mx: 'auto', mt: 8, px: 2 }}>
        <Alert severity="error">
          <AlertTitle>{t('insecureOrigin.title')}</AlertTitle>
          {t('insecureOrigin.body', { origin: window.location.origin })}
        </Alert>
      </Box>
    </ThemeProvider>;
  }

  if (config === null) {
    return <ThemeProvider theme={startupTheme}><LoadingState key={attempt} fullScreen label={t('loadingConfig')} error={message !== 'loadingConfig' ? t(message) : undefined} onRetry={() => setAttempt(value => value + 1)} /></ThemeProvider>;
  }

  return (
    <ConfigProvider config={config}>
      <ThemeProvider theme={startupTheme}><AppContent /></ThemeProvider>
    </ConfigProvider>
  );
}

export default App;
