import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { Alert, Button } from '@mui/material';
import type { AlertProps, ButtonProps } from '@mui/material';

type RetryAlertProps = AlertProps & { onRetry: NonNullable<ButtonProps['onClick']> };

function RetryAlert({ onRetry, children, ...props }: RetryAlertProps) {
  const { t } = useTranslation('ui');
  return (
    <Alert
      severity="error"
      action={(
        <Button color="primary" size="small" onClick={onRetry}>{t('ui:retry')}</Button>
      )}
      {...props}
    >
      {children}
    </Alert>
  );
}

export default RetryAlert;
