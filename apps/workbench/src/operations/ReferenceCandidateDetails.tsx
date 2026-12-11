import React from 'react';
import { Alert, Box, Stack, Typography } from '@mui/material';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import type { Candidate } from '@molbench/core/document/controller';

export default function ReferenceCandidateDetails({ candidate, rootLabels }: {
  candidate: Extract<Candidate, { kind: 'project' }>; rootLabels: ReadonlyMap<string, string>;
}) {
  const { t } = useTranslation('collab');
  const { referenceObservation: observed, referenceWarning: warning, attachmentOverwrites: overwrites, affectedSteps = [] } = candidate;
  if (!observed) return <Typography variant="body2" sx={{ p: 1 }}>{t('projectReferences.keepsSnapshot')}</Typography>;
  const location = observed.location;
  const effect = observed.materialLayer === 'sequence' ? (affectedSteps.length ? 'sequence' : 'sequenceNoSteps')
    : observed.materialLayer === 'attachments' ? (affectedSteps.length ? 'attachmentsPending' : 'attachments') : undefined;
  return <Stack spacing={1} sx={{ p: 1, overflowWrap: 'anywhere' }}>
    {location && <Typography variant="body2">{[rootLabels.get(location.rootId) ?? location.rootLabel, location.path].filter(Boolean).join(' / ')}</Typography>}
    {effect && <Typography variant="body2" fontWeight={600}>{t('projectReferences.' + effect, { count: affectedSteps.length })}</Typography>}
    {affectedSteps.length > 0 && <Box>
      {!effect && <Typography variant="body2" fontWeight={600}>{t('projectReferences.affectedSteps')}</Typography>}
      <Box component="ul" sx={{ my: .5, pl: 2 }}>
        {affectedSteps.map(step => <Typography key={step.sourceId} component="li" variant="body2">{'#' + step.sourceId}{step.name ? ' · ' + step.name : ''}</Typography>)}
      </Box>
    </Box>}
    {observed.changeReason === 'target-replaced' && <Typography variant="body2">{t('projectReferences.targetReplaced', { before: observed.accepted.targetId, after: observed.observed?.targetId })}</Typography>}
    {overwrites && overwrites.entries.length > 0 && <Box>
      <Typography variant="body2" fontWeight={600}>{t(overwrites.attribution === 'unavailable' ? 'projectReferences.unattributed' : 'projectReferences.overwrites')}</Typography>
      <Box component="ul" sx={{ my: .5, pl: 2 }}>
        {overwrites.entries.map(({ field, id, name, change }) => {
          const fieldName = t('projectReferences.fields.' + field, { defaultValue: t('projectReferences.fields.extra') });
          const item = name || (id == null ? fieldName : t('projectReferences.unnamedItem', { field: fieldName, id }));
          return <Typography key={`${field}:${id ?? ''}`} component="li" variant="body2">{change === 'unattributed' ? item : t('projectReferences.localChange.' + change, { name: item })}</Typography>;
        })}
      </Box>
    </Box>}
    {warning && <Alert severity="warning" sx={{ whiteSpace: 'pre-line' }}>
      {t('business.REFERENCE_UPSTREAM_UNVERIFIED')}
      {warning.issue && '\n' + errorDisplayMessage({ ...warning.issue, details: { ...warning.issue.details, pathChain: warning.issue.pathChain } })}
    </Alert>}
  </Stack>;
}
