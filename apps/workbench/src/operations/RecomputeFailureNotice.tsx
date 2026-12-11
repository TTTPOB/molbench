import React from 'react';
import { Alert, AlertTitle, Button, Typography } from '@mui/material';
import { t, useTranslation } from '@molbench/i18n';
import { errorDisplayMessage } from '@molbench/i18n';
import materialDisplayName from '@molbench/ui/hooks/materialDisplayName';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { isReplayFailureDetails } from '@molbench/core/replayProject';
import type { prepareRecompute } from '@molbench/core/replayProject';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';

type Failure = Extract<Awaited<ReturnType<typeof prepareRecompute>>, { error: unknown }>;
type NoticeResult = Partial<Pick<Failure, 'error'>> & { status?: Awaited<ReturnType<typeof prepareRecompute>>['status']; kind?: string; failedSourceId?: number };
export interface RecomputeFailureNoticeProps {
  result?: NoticeResult | null;
  project?: Pick<ValidatedProject, 'strategy' | 'materialFiles'> | null;
  onOpenStep: (id: number) => void;
  onClose: () => void;
  disabled?: boolean;
}

const identityReasons: Record<string, string> = {
  CUT_SITE_CHANGED: 'collab:scheme.recomputeCutSiteChanged',
  FRAGMENT_SPLIT_BY_NEW_CUT: 'collab:scheme.recomputeFragmentSplit',
  PRIMER_BINDING_CHANGED: 'collab:scheme.recomputePrimerBindingChanged',
  INPUT_ALIGNMENT_AMBIGUOUS: 'collab:scheme.recomputeInputAlignmentAmbiguous',
  INPUT_COORDINATES_UNAVAILABLE: 'collab:scheme.recomputeInputCoordinatesUnavailable',
  MULTIPLE_POSITIONAL_PRODUCTS: 'collab:scheme.recomputeMultiplePositionalProducts',
  NO_POSITIONAL_PRODUCT: 'collab:scheme.recomputeNoPositionalProduct',
  NO_STRUCTURAL_PRODUCT: 'collab:scheme.recomputeNoStructuralProduct',
  MULTIPLE_MATCHING_PRODUCTS: 'collab:scheme.recomputeMultiplePositionalProducts',
};

export default function RecomputeFailureNotice({ result, project, onOpenStep, onClose, disabled = false }: RecomputeFailureNoticeProps) {
  useTranslation('collab');
  if (result?.kind !== 'recompute' || result.status !== 'failed') return null;
  const id = result.failedSourceId;
  const source = project?.strategy.sources.find(source => source.id === id);
  const sequence = project?.strategy.sequences.find(sequence => sequence.id === id);
  const data = !sequence || sequence.type === 'TemplateSequence' ? {} : recordMolecule(sequence);
  const name = project && source ? materialDisplayName(source.id, data, project) : null;
  const details = result.error?.details;
  const facts = isReplayFailureDetails(details) ? details : undefined;
  const candidates = facts?.candidates;
  const reasonKey = facts?.reason ? identityReasons[facts.reason] : undefined;
  return <Alert severity="error" onClose={onClose}>
    <AlertTitle>{name ? t('collab:scheme.recomputeFailedStep', { id, name }) : t('collab:scheme.recomputeFailedTitle')}</AlertTitle>
    {reasonKey && <Typography variant="body2">{t(reasonKey)}</Typography>}
    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{errorDisplayMessage(result.error)}</Typography>
    {candidates && candidates.length > 0 && <Typography variant="body2">{t('collab:scheme.recomputeCandidateLengths', { lengths: candidates.map(candidate => candidate.length).join(', ') })}</Typography>}
    <Typography variant="body2">{t('collab:scheme.recomputeRecovery')}</Typography>
    {source && <Button size="small" variant="text" color="primary" disabled={disabled} onClick={() => onOpenStep(source.id)}>{t('collab:scheme.recomputeOpenStep')}</Button>}
  </Alert>;
}
