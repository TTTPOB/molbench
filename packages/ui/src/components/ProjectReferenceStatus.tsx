import React from 'react';
import { Box, Tooltip } from '@mui/material';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import type { ReferenceObservation } from '@molbench/core/document/index';

function status(observation: ReferenceObservation | undefined) {
  const issues = [observation?.issue, observation?.chainIssue];
  for (const [code, key] of [['REFERENCE_CYCLE', 'cycle'], ['REFERENCE_DEPTH_LIMIT', 'depth']] as const) {
    const issue = issues.find(value => value?.code === code);
    if (issue) return { key, color: 'error.main', issue };
  }
  const invalid = issues.find(value => value?.status === 'invalid');
  if (invalid) return { key: 'invalid', color: 'error.main', issue: invalid };
  if (observation?.relocationCandidates?.length) return { key: 'chooseLocation', color: 'warning.dark', issue: observation.issue };
  for (const [key, color] of [['missing', 'error.main'], ['inaccessible', 'warning.dark']] as const) {
    const issue = issues.find(value => value?.status === key);
    if (issue) return { key, color, issue };
  }
  if (!observation) return { key: 'unchecked', color: 'text.disabled' };
  if (observation.direct === 'changed' || observation.chain === 'changed') return { key: 'changed', color: 'warning.dark' };
  return { key: 'current', color: 'success.main' };
}

export default function ProjectReferenceStatus({ observation, showLabel = false }: { observation?: ReferenceObservation; showLabel?: boolean }) {
  const { t } = useTranslation('collab');
  const { key, color, issue } = status(observation);
  const label = t('projectReferences.' + key);
  const reason = issue ? errorDisplayMessage({ ...issue, details: { ...issue.details, pathChain: issue.pathChain } })
    : observation?.chain === 'changed' && observation.direct !== 'changed' ? t('business.REFERENCE_UPSTREAM_UNVERIFIED') : '';
  const updated = observation?.locationUpdated ? t('projectReferences.locationUpdated') : '';
  return <Tooltip describeChild title={<Box sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{[label, updated, reason].filter(Boolean).join('\n')}</Box>}>
    <Box component="span" role="img" tabIndex={0} aria-label={label} sx={{ display: 'inline-flex', alignItems: 'center', gap: .75, flex: '0 0 auto', typography: 'body2' }}>
      <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: color }} />
      {showLabel && label}
    </Box>
  </Tooltip>;
}
