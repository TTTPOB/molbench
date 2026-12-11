import React from 'react';
import { Alert, Box, Stack, Typography } from '@mui/material';
import { t, useTranslation } from '@molbench/i18n';
import type { MetadataLossNotice } from '@molbench/utils/metadataLosses';

const LOSS_CODES: readonly MetadataLossNotice['code'][] = [
  'MOLECULE_METADATA_LOSS', 'MOLECULE_PART_METADATA_LOSS', 'MOLECULE_ANNOTATION_OMITTED',
  'IMPORT_LOCATION_FUZZINESS_DROPPED', 'IMPORT_LOCATION_OMITTED', 'IMPORT_ANNOTATION_LOCATION_OMITTED',
];

type LossNotice = MetadataLossNotice & { message?: unknown; detail?: unknown };

/** Only structured loss reports use the compact presentation; other warnings keep their own text. */
export function isMetadataLossNotice<Notice>(notice: Notice): notice is Notice & LossNotice {
  return notice !== null && typeof notice === 'object' && 'code' in notice
    && LOSS_CODES.includes(notice.code as MetadataLossNotice['code'])
    && 'params' in notice && notice.params !== null && typeof notice.params === 'object';
}

/** A read-only disclosure for actual loss reports, not an acknowledgement or a dismissal. */
export default function MetadataLossSummary({ notices, renderContext }: {
  notices: readonly LossNotice[];
  renderContext?: (index: number) => React.ReactNode;
}) {
  useTranslation('collab');
  if (!notices.length) return null;
  return <Alert severity="warning" sx={{ minWidth: 0, '& .MuiAlert-message': { minWidth: 0, width: '100%' } }}>
    <Typography variant="body2">{t('collab:metadataNoticesUx.summary', { count: notices.length })}</Typography>
    <Box component="details" sx={{ mt: 0.5 }}>
      <Typography component="summary" variant="body2" sx={{ cursor: 'pointer' }}>{t('collab:metadataNoticesUx.details', { count: notices.length })}</Typography>
      <Typography variant="body2" sx={{ mt: 1 }}>{t('collab:metadataNoticesUx.review')}</Typography>
      <Box component="ul" aria-label={t('collab:metadataNoticesUx.reportList')} tabIndex={0}
        sx={{ my: 1, pl: 2.5, maxHeight: 'min(16rem, 40dvh)', overflow: 'auto', overflowWrap: 'anywhere' }}>
        {notices.map((notice, index) => <Box component="li" key={index} sx={{ mb: 1 }}>
          <Stack spacing={0.5}>
            <Typography variant="body2">{t('collab:metadataNoticesUx.items.' + notice.code, notice.params)}</Typography>
            {notice.message != null && <Typography variant="body2">{String(notice.message)}</Typography>}
            {notice.detail != null && <Typography variant="body2">{String(notice.detail)}</Typography>}
            {renderContext?.(index)}
          </Stack>
        </Box>)}
      </Box>
    </Box>
  </Alert>;
}
