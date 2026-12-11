import { Skeleton, TableCell } from '@mui/material';
import React from 'react';
import { useTranslation } from '@molbench/i18n';
import { formatGcContent, formatMeltingTemperature } from '@molbench/utils/primerDetailsFormatting';

import type PrimerInfoIcon from './PrimerInfoIcon';
import type { usePCRDetails } from './usePCRDetails';

type Props = {
  primerDetails: React.ComponentProps<typeof PrimerInfoIcon>['primerDetails'];
  pcrDetails: ReturnType<typeof usePCRDetails>['pcrDetails'];
};

function PrimerDetailsTds({ primerDetails, pcrDetails }: Props) {
  const { t } = useTranslation('ui');
  // A primer can appear in multiple PCR reactions; display the first match
  // in the caller-provided order.
  const pcrDetail = pcrDetails.find(({ fwdPrimer, rvsPrimer }) => fwdPrimer.id === primerDetails.id || rvsPrimer.id === primerDetails.id);

  const loadingOrErrorComponent = <Skeleton variant="text" height={20} />;
  const details = 'melting_temperature_status' in primerDetails ? primerDetails : undefined;
  let meltingTemperature = details?.melting_temperature_status === 'unsupported' ? t('ui:unavailable') : formatMeltingTemperature(details?.melting_temperature);
  let gcContent = formatGcContent(details?.gc_content);
  let length: React.ReactNode = primerDetails.length;
  if (pcrDetail) {
    const pcrPrimerDetail = primerDetails.id === pcrDetail.fwdPrimer.id ? pcrDetail.fwdPrimer : pcrDetail.rvsPrimer;
    // Parenthesized values describe the complete physical primer; a PCR region that
    // already formats to the same value is shown once.
    const withFull = (pcrValue: number | string, fullValue: string) => { const shown = String(pcrValue); return shown === fullValue ? fullValue : `${shown} (${fullValue})`; };
    meltingTemperature = withFull(formatMeltingTemperature(pcrPrimerDetail.melting_temperature), String(meltingTemperature));
    gcContent = withFull(formatGcContent(pcrPrimerDetail.gc_content), String(gcContent));
    length = withFull(String(pcrPrimerDetail.length), String(length));
  }
  return (
    <>
      <TableCell sx={{ whiteSpace: 'nowrap' }}>{length}</TableCell>
      {details?.gc_content !== undefined ? (
        <>
          <TableCell sx={{ whiteSpace: 'nowrap' }}>{meltingTemperature}</TableCell>
          <TableCell sx={{ whiteSpace: 'nowrap' }}>{gcContent}</TableCell>
        </>
      ) : (
        <>
          <TableCell sx={{ whiteSpace: 'nowrap' }}>{loadingOrErrorComponent}</TableCell>
          <TableCell sx={{ whiteSpace: 'nowrap' }}>{loadingOrErrorComponent}</TableCell>
        </>
      )}
    </>
  );
}

export default PrimerDetailsTds;
