import { useTranslation } from '@molbench/i18n';
import React from 'react';
import RetryAlert from './RetryAlert';
import LoadingState from '../LoadingState';
type RequestStatus = { status: string | null; message?: string };
type RequestStatusProps = React.PropsWithChildren<{
  requestStatus: RequestStatus;
  retry: () => void;
}>;

function RequestStatusWrapper({ children, requestStatus, retry }: RequestStatusProps) {
  const { t } = useTranslation('ui');
  if (requestStatus.status === 'success') {
    return children;
  }
  if (requestStatus.status === 'loading') {
    return <LoadingState label={t('ui:loading')} />;
  }
  if (requestStatus.status === 'error') {
    return <RetryAlert onRetry={retry} sx={{ margin: 'auto', width: '80%', my: 2 }}>{requestStatus.message}</RetryAlert>;
  }
  return null;
}

export default RequestStatusWrapper;
