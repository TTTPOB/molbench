import { t, useTranslation, errorDisplayMessage } from '@molbench/i18n';
import { businessErrorData } from '@molbench/protocol/errors';
import React from 'react';
import { LocalFilePicker } from '@molbench/ui/components';
import LoadingState from '@molbench/ui/components/LoadingState';
import useLatestCallback from '@molbench/ui/hooks/useLatestCallback';
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { moleculeRecord } from '@molbench/utils/sequenceRecord';
import { metadataLossNotices } from '@molbench/utils/metadataLosses';
import ToolPanel from '@molbench/ui/components/ToolPanel';
import MetadataLossSummary from '@molbench/ui/components/MetadataLossSummary';
import { DirectoryBranch } from '@molbench/ui/components/DirectoryFileTree.tsx';
import { BrowserFileContext } from '@molbench/ui/components/BrowserFileContext.tsx';
import { readMaterialFile, readMaterialHandle } from '../files/readMaterialFile.ts';

import type { Molecule } from '@molbench/protocol/schema';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';

type FileRead = Awaited<ReturnType<typeof readMaterialFile>>;
type HandleRead = Awaited<ReturnType<typeof readMaterialHandle>>;
type PendingRead = HandleRead & { targetId: number | undefined };
type StagedPair = { source: FileRead['sources'][number]; sequence: ReturnType<typeof moleculeRecord<FileRead['sequences'][number]>> };
type StageMetadata = { warnings: ReturnType<typeof metadataLossNotices>; fileName: File['name']; recordIndex: number; recordCount: number; warning?: FileRead['warning'] };
type ReplacementDisplay = Pick<StageMetadata, 'fileName' | 'recordIndex'> & Partial<Pick<StageMetadata, 'warnings' | 'warning'>>;
type PanelProps = { titleProvidedBy?: string; onCloseDisabledChange?: (disabled: boolean) => void; sequences: readonly { id: ValidatedProject['strategy']['sequences'][number]['id']; name?: Molecule['name'] }[]; targetId?: number; onTargetChange: (id: number) => void; replacements: Readonly<Record<string, ReplacementDisplay>>; directory?: FileSystemDirectoryHandle | null; reloadSource?: { handle: Parameters<typeof readMaterialHandle>[0] } | null; reloadRequest?: { handle: Parameters<typeof readMaterialHandle>[0] } | null; onStage: (targetId: PendingRead['targetId'], pair: StagedPair, metadata: StageMetadata) => unknown; onRemove: (id: number) => unknown; onPreview: () => unknown; onClose?: React.ComponentProps<typeof ToolPanel>['onClose']; busy?: boolean };

// Selected files stay separate from the original project until the result is exported.
export default function ReplaceMaterialsPanel({ titleProvidedBy, onCloseDisabledChange, sequences, targetId, onTargetChange, replacements, directory,
  reloadSource, reloadRequest, onStage, onRemove, onPreview, onClose, busy = false }: PanelProps) {
  useTranslation('collab');
  const [pending, setPending] = React.useState<PendingRead | null>(null);
  const [reading, setReading] = React.useState(false);
  const [error, setError] = React.useState<string | ReturnType<typeof businessErrorData>>('');
  const [refresh, setRefresh] = React.useState(0);
  const { excludedDirectoryNames } = React.useContext(BrowserFileContext);
  const disabled = busy || reading;
  React.useEffect(() => { onCloseDisabledChange?.(disabled); }, [disabled, onCloseDisabledChange]);
  const hasTarget = sequences.some(sequence => sequence.id === targetId);
  const stage = (input: PendingRead, index: number) => {
    onStage(input.targetId, { source: input.result.sources[index], sequence: moleculeRecord(input.result.sequences[index], { id: input.result.sources[index].id }) }, {
      warnings: metadataLossNotices(input.result.metadataLosses),
      fileName: input.file.name, recordIndex: index, recordCount: input.result.sequences.length,
      ...(input.result.warning ? { warning: input.result.warning } : {}),
    });
    setPending(null);
  };
  const read = useLatestCallback(async (getInput: () => Promise<HandleRead>) => {
    setError(''); setPending(null); setReading(true);
    const selectedId = targetId;
    try {
      const input = { ...await getInput(), targetId: selectedId };
      if (input.result.sequences.length === 1) stage(input, 0);
      else setPending(input);
    } catch (cause) { if (!(cause && typeof cause === 'object' && 'name' in cause && cause.name === 'AbortError')) setError(businessErrorData(cause)); }
    finally { setReading(false); }
  });
  React.useEffect(() => {
    if (reloadRequest) read(() => readMaterialHandle(reloadRequest.handle));
  }, [reloadRequest, read]);
  const preview = async () => {
    setError('');
    try { await onPreview(); } catch (cause) { setError(businessErrorData(cause)); }
  };
  return <ToolPanel titleProvidedBy={titleProvidedBy} title={t('collab:replaceMaterials.label')} onClose={disabled ? undefined : onClose} aria-label={t('collab:replaceMaterials.label')}
    actions={<Button variant="contained" disabled={disabled || !Object.keys(replacements).length || !!pending} onClick={preview}>{t('collab:replaceMaterials.preview')}</Button>}>
    <Typography variant="body2" sx={{ mb: 1 }}>{t('collab:replaceMaterials.description')}</Typography>
    <TextField select fullWidth size="small" label={t('collab:replaceMaterials.target')} value={hasTarget ? targetId : ''} disabled={disabled} onChange={event => { setPending(null); onTargetChange(Number(event.target.value)); }}>
      {sequences.map(sequence => <MenuItem key={sequence.id} value={sequence.id}>{sequence.name} #{sequence.id}</MenuItem>)}
    </TextField>
    <Stack direction="row" gap={1} flexWrap="wrap" sx={{ my: 1 }}>
      <LocalFilePicker label={t('collab:replaceMaterials.chooseExternal')} disabled={disabled || !hasTarget} accept=".gb,.gbk,.genbank,.fa,.fas,.fasta,.fna,.dna"
        inputProps={{ 'aria-label': t('collab:replaceMaterials.externalFile') }} onFiles={files => read(async () => ({ file: files[0], result: await readMaterialFile(files[0]) }))} />
      {reloadSource && <Button variant="text" size="small" disabled={disabled || !hasTarget} onClick={() => read(() => readMaterialHandle(reloadSource.handle))}>{t('collab:replaceMaterials.reread')}</Button>}
    </Stack>
    {!directory && <Typography variant="body2">{t('collab:replaceMaterials.noFolder')}</Typography>}
    {directory && <><Stack direction="row" alignItems="center" justifyContent="space-between"><Typography variant="subtitle2">{directory.name}</Typography><Button variant="text" size="small" disabled={disabled} onClick={() => setRefresh(value => value + 1)}>{t('collab:replaceMaterials.refresh')}</Button></Stack><DirectoryBranch directory={directory} excludedDirectoryNames={excludedDirectoryNames} refresh={refresh} disabled={disabled || !hasTarget} isFileSupported={(name: string) => /\.(gb|gbk|genbank|fa|fas|fasta|fna|dna)$/i.test(name)} actionLabel={t('collab:replaceMaterials.readReplacement')} onOpenFile={(handle: Parameters<typeof readMaterialHandle>[0]) => read(() => readMaterialHandle(handle))} /></>}
    {reading && <LoadingState label={t('collab:replaceMaterials.reading')} />}
    {pending && <section aria-label={t('collab:replaceMaterials.selectRecord')}>
      <Typography variant="body2">{t('collab:replaceMaterials.recordCount', { v1: pending.file.name, v2: pending.result.sequences.length, v3: pending.targetId })}</Typography>
      {pending.result.sequences.map((sequence, index) => {
        const data = sequence;
        return <Button key={index} size="small" fullWidth disabled={disabled} sx={{ justifyContent: 'flex-start' }} onClick={() => stage(pending, index)}>{t('collab:replaceMaterials.record', { v1: index + 1, v2: data.name || t('collab:replaceMaterials.unnamed'), v3: data.sequence.length })}</Button>;
      })}
      {pending.result.warning && <Alert severity="warning">{pending.result.warning}</Alert>}
      <MetadataLossSummary notices={metadataLossNotices(pending.result.metadataLosses)} />
    </section>}
    {!!Object.keys(replacements).length && <section aria-label={t('collab:replaceMaterials.staged')} style={{ marginTop: 12 }}>
      <Typography variant="subtitle2">{t('collab:replaceMaterials.stagedCount', { v1: Object.keys(replacements).length })}</Typography>
      {Object.entries(replacements).map(([id, entry]) => <Stack key={id} spacing={1} sx={{ mt: 1 }}>
        <Stack direction="row" alignItems="baseline" gap={1} flexWrap="wrap">
          <Typography variant="body2" sx={{ flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' }}>{t('collab:replaceMaterials.replacement', { v1: id, v2: sequences.find(sequence => sequence.id === Number(id))?.name, v3: entry.fileName, v4: entry.recordIndex + 1 })}</Typography>
          <Button color="error" variant="text" size="small" disabled={disabled} onClick={() => onRemove(Number(id))}>{t('collab:replaceMaterials.remove', { v1: id })}</Button>
        </Stack>
        {entry.warning && <Alert severity="warning">{entry.warning}</Alert>}
        <MetadataLossSummary notices={entry.warnings ?? []} />
      </Stack>)}
    </section>}
    {error && <Alert severity="error" sx={{ my: 1 }}>{errorDisplayMessage(error)}</Alert>}
  </ToolPanel>;
}
