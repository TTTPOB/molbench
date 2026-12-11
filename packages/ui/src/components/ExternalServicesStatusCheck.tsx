import { useTranslation } from '@molbench/i18n';
import useLatestCallback from '../hooks/useLatestCallback.ts';
import { Alert, Button } from '@mui/material';
import LoadingState from './LoadingState';
import React from 'react';
import { useDispatch } from 'react-redux';
import useBackendRoute from '../hooks/useBackendRoute';
import useHttpClient from '../hooks/useHttpClient';
import { viewActions } from '../state/workbenchView.ts';
import { version } from '../index';
import { readCanonicalDto } from '@molbench/protocol/messageCodec';

const { updateAppInfo } = viewActions;

function ExternalServicesStatusCheck() {
  const { t } = useTranslation('ui');
  const [servicesDown, setServicesDown] = React.useState<Array<{ message: ReturnType<typeof t> }>>([]);
  const [connectAttempt, setConnectAttemp] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [successMessage, setSuccessMessage] = React.useState('');
  const dispatch = useDispatch();
  const backendRoute = useBackendRoute();
  const httpClient = useHttpClient();
  // Check at mount/retry, not on translation or parent rerenders.
  const checkStatus = useLatestCallback(() => {
    dispatch(updateAppInfo({ frontendVersion: version }));
    setLoading(true);
    const checkServices = async () => {
      const services = [
        {
          message: t('ui:backend_server_is_down'),
          url: backendRoute('version'),
          check: (resp: Awaited<ReturnType<typeof httpClient.get<unknown>>>) => {
            if (resp.status === 200) {
              const { backend_version: backendVersion, schema_version: schemaVersion } = readCanonicalDto('VersionResponse', resp.data);
              dispatch(updateAppInfo({ backendVersion, schemaVersion }));
              return true;
            }
            return false;
          },
        },
      ];
      const downServices: typeof services = [];
      await Promise.all(
        services.map(async (service) => {
          try {
            const resp = await httpClient.get<unknown>(service.url);
            if (!service.check(resp)) {
              downServices.push(service);
            }
          } catch (error) {
            downServices.push(service);
          }
        }),
      );
      setServicesDown(downServices);
      setLoading(false);
      if (connectAttempt > 0 && downServices.length === 0) {
        setSuccessMessage(t('ui:all_services_are_up_and_running'));
      }
    };
    checkServices();
  });
  React.useEffect(() => { checkStatus(); }, [connectAttempt, checkStatus]);
  // The initial health probe is background work; it must not displace a restored canvas.
  if (loading && connectAttempt > 0) return <LoadingState label={t('ui:loading')} />;
  if (successMessage) {
    return (
      <Alert severity="success" closeText={t('ui:close')} className="service-status-check-alert" onClose={() => setSuccessMessage('')}>
        {successMessage}
      </Alert>
    );
  }
  if (servicesDown.length > 0) {
    return (
      <Alert
        severity="error"
        className="service-status-check-alert"
        action={<Button color="primary" size="small" onClick={() => setConnectAttemp((prev) => prev + 1)}>{t('ui:re_check')}</Button>}
      >
        <div>
          {servicesDown.map((service) => (
            <div key={service.message}>{service.message}</div>
          ))}
        </div>
      </Alert>
    );
  }
  return null;
}

export default ExternalServicesStatusCheck;
