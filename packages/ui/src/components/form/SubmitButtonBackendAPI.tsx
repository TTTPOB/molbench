import { Alert, Button } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import LoadingState from '../LoadingState';
import React from 'react';
import type { ButtonProps } from '@mui/material';
import type RequestStatusWrapper from './RequestStatusWrapper';
import { useWorkbenchView } from '../WorkbenchViewContext';

type Props = ButtonProps & { requestStatus: Partial<React.ComponentProps<typeof RequestStatusWrapper>['requestStatus']> };
function SubmitButtonBackendAPI({ requestStatus, children, ...other }: Props) {
  const { t } = useTranslation('ui');
  const { getHasDraft } = useWorkbenchView();
  const hasDraft = getHasDraft();
  return (
    <>
      <Button fullWidth className="submit-backend-api" type="submit" variant="contained" {...other} disabled={other.disabled || hasDraft}>
        {children}
      </Button>
      {requestStatus.status === 'loading' && <LoadingState label={t('ui:loading')} />}
      {requestStatus.status === 'error' && (<Alert sx={{ mt: 1 }} severity="error">{requestStatus.message}</Alert>)}
    </>
  );
}

export default SubmitButtonBackendAPI;
