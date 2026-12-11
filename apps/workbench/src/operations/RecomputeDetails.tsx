import React from 'react';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import { t, useTranslation, errorDisplayMessage } from '@molbench/i18n';
import type { Candidate } from '@molbench/core/document/controller';
import materialDisplayName from '@molbench/ui/hooks/materialDisplayName';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import ProductNavigation from './ProductNavigation.tsx';
import { sourceDisplayName } from '@molbench/ui/components/sources/sourceDisplayName';
import MetadataLossSummary, { isMetadataLossNotice } from '@molbench/ui/components/MetadataLossSummary';

type RecomputeCandidate = Partial<Pick<Candidate, 'project' | 'steps' | 'outputId' | 'warnings' | 'annotationOverwrites' | 'annotationRestorations' | 'droppedAttachmentRefs' | 'deletionImpact'>> & { id: string };

export default function RecomputeDetails({ candidate, committed, confirmedProducts, disabled, sequences, onOpen }: {
  candidate: RecomputeCandidate;
  committed: boolean;
  confirmedProducts?: readonly { id: number; name: string }[];
  disabled?: boolean;
  sequences: readonly { id: number | string; name?: unknown }[];
  onOpen: (id: number) => unknown;
}) {
  useTranslation('collab');
  const project = candidate.project;
  const steps = candidate.steps ?? [];
  const finalId = candidate.outputId;
  const name = (id: number) => {
    const sequence = project?.strategy.sequences.find(sequence => sequence.id === id);
    const currentName = sequences.find(sequence => sequence.id === id)?.name;
    return sequence && project ? materialDisplayName(id, recordMolecule(sequence), project) : typeof currentName === 'string' && currentName ? currentName : t('collab:candidate.stepNumber', { id });
  };
  const open = (id: number) => <Button size="small" variant="text" disabled={disabled} onClick={() => onOpen(id)}>{t('collab:recompute.openIn', { name: name(id) })}</Button>;
  const warnings = (candidate.warnings ?? []).filter(warning => warning != null)
    .map((warning): Record<string, unknown> => typeof warning === 'object' ? warning as Record<string, unknown> : { message: String(warning) });
  const metadata = warnings.filter(warning => isMetadataLossNotice(warning));
  const otherWarnings = warnings.filter(warning => !isMetadataLossNotice(warning) && !['recompute_annotation_overwrite', 'recompute_annotation_restore'].includes(String(warning.code)));
  const deletions = (candidate.deletionImpact?.changes ?? []).filter(change => change.what === 'sequence' && !change.retained);
  const hasLoss = Boolean(candidate.annotationOverwrites?.length || candidate.droppedAttachmentRefs?.length || deletions.length);
  const products = confirmedProducts ?? [...new Set([...steps.map(step => step.outputId), ...(typeof finalId === 'number' ? [finalId] : [])])].map(id => ({ id, name: name(id) }));
  return <Stack spacing={1.5} sx={{ overflowWrap: 'anywhere' }}>
    {!committed && <Typography variant="body2">{t(typeof finalId === 'number' ? 'collab:recompute.summaryTarget' : 'collab:recompute.summary', { count: steps.length, name: typeof finalId === 'number' ? name(finalId) : '' })}</Typography>}
    {committed && <ProductNavigation products={products} finalId={finalId} disabled={disabled} onOpen={onOpen} />}
    {!committed && hasLoss && <Alert severity="warning">
      <Typography variant="subtitle2">{t('collab:recompute.willLose')}</Typography>
      <Stack spacing={1} sx={{ mt: 0.5 }}>
        {candidate.annotationOverwrites?.map(entry => <Box key={'annotations-' + entry.sourceId}>
          <Typography variant="body2">{t('collab:recompute.overwrites', { name: name(entry.sourceId), count: entry.count, annotations: entry.names.map(annotation => annotation || t('collab:candidate.unnamedAnnotation')).join(t('collab:shared.listSeparator')) })}</Typography>
          {open(entry.sourceId)}
        </Box>)}
        {candidate.droppedAttachmentRefs?.map((ref, index) => <Box key={'attachment-' + index}>
          <Typography variant="body2">{t('collab:recompute.attachment', { name: name(ref.sourceId), file: ref.fileName || ref.attachmentId })}</Typography>
          {open(ref.sourceId)}
        </Box>)}
        {deletions.map((entry, index) => <Box key={'deleted-' + index}>
          <Typography variant="body2">{t('collab:recompute.deleted', { names: (entry.ids ?? []).map((id, index) => entry.names?.[index] || (typeof id === 'number' ? name(id) : String(id))).join(t('collab:shared.listSeparator')) || entry.names?.join(t('collab:shared.listSeparator')), count: entry.count })}</Typography>
          {entry.ids?.filter((id): id is number => typeof id === 'number').map(id => <React.Fragment key={id}>{open(id)}</React.Fragment>)}
        </Box>)}
      </Stack>
    </Alert>}
    <MetadataLossSummary notices={metadata} renderContext={index => {
      const outputId = metadata[index].outputId;
      return typeof outputId === 'number' ? <Box>{open(outputId)}</Box> : null;
    }} />
    {otherWarnings.map((warning, index) => <Alert severity="warning" key={index}>{errorDisplayMessage(warning)}{typeof warning.outputId === 'number' && open(warning.outputId)}</Alert>)}
    {!committed && <>
      <Box component="details">
        <Typography component="summary" variant="body2" sx={{ cursor: 'pointer' }}>{t('collab:recompute.steps', { count: steps.length })}</Typography>
        {steps.map(step => <Typography key={step.outputId} variant="body2">{t('collab:recompute.step', { name: name(step.outputId), method: sourceDisplayName(project?.strategy.sources.find(source => source.id === step.sourceId)?.type) })}</Typography>)}
        {candidate.annotationRestorations?.map(entry => <Typography key={entry.sourceId} variant="body2">{t('collab:recompute.restored', { name: name(entry.sourceId), annotations: entry.names.join(t('collab:shared.listSeparator')) })}</Typography>)}
      </Box>
    </>}
  </Stack>;
}
