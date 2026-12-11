import React from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import ContentCopy from '@mui/icons-material/ContentCopy';
import { useTranslation } from '@molbench/i18n';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';
import { supersededMaterialIds } from '@molbench/utils/projectMaterials';

function DataModelDisplayer() {
  const { t } = useTranslation('ui');
  const cloning = useSelector(({ cloning }: { cloning: ProjectSnapshotData & Pick<ValidatedProject, 'target' | 'replayRecipes'> & Partial<Pick<ValidatedProject, 'keepInputBaselines'>> }) => ({
    sources: cloning.sources, sequences: cloning.sequences, primers: cloning.primers,
    // These content fields determine the superseded flags in the displayed model.
    target: cloning.target, replayRecipes: cloning.replayRecipes, keepInputBaselines: cloning.keepInputBaselines,
  }), shallowEqual);
  const { sources, sequences, primers } = cloning;
  const superseded = supersededMaterialIds(cloning);
  const trimmedSequences = sequences.map((s) => {
    const seqOut = { ...s, superseded: superseded.has(s.id) };
    if (s.molecular_content) seqOut.molecular_content = { ...s.molecular_content, sequence: '[...]' };
    return seqOut;
  });
  const model = JSON.stringify({ sources: sources.map(source => ({ ...source, superseded: superseded.has(source.id) })), sequences: trimmedSequences, primers }, null, 4);
  // Feedback belongs to the text it was copied from, so a changed model shows none.
  const [copyResult, setCopyResult] = React.useState<{ text: string; ok: boolean } | null>(null);
  const copied = copyResult?.text === model ? copyResult : null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(model); setCopyResult({ text: model, ok: true }); }
    catch { setCopyResult({ text: model, ok: false }); }
  };

  // TODO: proper json syntax highlighting here
  return (
    <Box className="data-model-displayer">
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
        <Button size="small" startIcon={<ContentCopy />} onClick={copy}>{t('ui:sequenceText.copy')}</Button>
        {copied?.ok && <Typography role="status" variant="body2">{t('ui:sequenceText.copied')}</Typography>}
      </Stack>
      {copied && !copied.ok && <Alert severity="error" sx={{ mb: 1 }}>{t('ui:sequenceText.copyFailed')}</Alert>}
      <Box component="pre" sx={{ m: 0, whiteSpace: 'pre-wrap', overflow: 'auto', fontFamily: 'monospace', fontSize: 12, lineHeight: 1.5 }}>
        <code>{model}</code>
      </Box>
    </Box>
  );
}

export default React.memo(DataModelDisplayer);
