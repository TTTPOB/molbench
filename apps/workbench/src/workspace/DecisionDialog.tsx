import WorkbenchDialog from '@molbench/ui/components/dialogs/WorkbenchDialog';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, DialogContentText, MenuItem, TextField, Typography } from '@mui/material';

import { DirectoryBranch } from '@molbench/ui/components/DirectoryFileTree.tsx';
import { useConfig } from '@molbench/ui/hooks/useConfig';
import type { WorkbenchDecision } from '@molbench/ui/components/WorkbenchViewContext';

// Presentation only: callers own consent, saves, cancellation and business errors.
export function useDecisionDialog() {
  const [decision, setDecision] = useState<WorkbenchDecision | null>(null);
  const resolve = useRef<((value: unknown) => void) | null>(null);
  const finish = useCallback((value: unknown) => {
    const pending = resolve.current;
    resolve.current = null; setDecision(null); pending?.(value);
  }, []);
  const requestDecision = useCallback((next: WorkbenchDecision) => new Promise<unknown>((done, reject) => {
    // Never replace an unresolved decision with another caller's question.
    if (resolve.current) { done('cancel'); return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const complete = (value: unknown) => Promise.resolve(value).then(
      result => { clearTimeout(timer); done(result); },
      error => { clearTimeout(timer); reject(error); },
    );
    resolve.current = complete; setDecision(next);
    if (next.timeoutMs) timer = setTimeout(() => {
      if (resolve.current === complete) finish('timeout');
      // A native picker cannot be dismissed programmatically; ignore its late result.
      done('timeout');
    }, next.timeoutMs);
  }), [finish]);
  useEffect(() => () => { resolve.current?.('cancel'); resolve.current = null; }, []);
  return { requestDecision, decisionDialog: <DecisionDialog decision={decision} onDecision={finish} /> };
}

// The decision dialog can render outside the file-access provider, so it reads the same configured exclusions directly.
function DestinationTree(props: Omit<React.ComponentProps<typeof DirectoryBranch>, 'excludedDirectoryNames'>) {
  const { excludedDirectoryNames } = useConfig();
  return <DirectoryBranch {...props} excludedDirectoryNames={excludedDirectoryNames} />;
}

export default function DecisionDialog({ decision, onDecision }: { decision: WorkbenchDecision | null; onDecision(value: unknown): void }) {
  const [input, setInput] = useState('');
  const [rootIndex, setRootIndex] = useState(0);
  const [directory, setDirectory] = useState<FileSystemDirectoryHandle>();
  const [folderPath, setFolderPath] = useState('');
  useEffect(() => {
    const initial = decision?.destination?.initial;
    setInput(decision?.input?.defaultValue ?? ''); setRootIndex(initial?.rootIndex ?? 0);
    setDirectory(initial?.directory ?? decision?.destination?.roots[0]?.handle); setFolderPath(initial?.path ?? '');
  }, [decision]);
  const answer = () => ({ input: input.trim(), ...(decision?.destination ? { directory } : {}) });
  const error = decision?.input?.validate?.(input);
  return <WorkbenchDialog open={!!decision} onClose={() => onDecision('cancel')} hideCloseButton closeOnBackdrop fullWidth={false}
    titleOnly={!decision?.message && !decision?.input && !decision?.destination} title={decision?.title} aria-describedby={decision?.message ? 'workbench-decision-message' : undefined} actions={<>{decision?.options.map(({ value, label, destructive, primary, onChoose }) => <Button key={value}
      variant={primary ? 'contained' : 'text'} color={destructive ? 'error' : 'primary'}
      autoFocus={value === 'cancel' && !decision.input} disabled={!!decision.input && value !== 'cancel' && !onChoose && (!input.trim() || !!error)} onClick={() => onDecision(onChoose ? onChoose(input.trim()) : decision.input && value !== 'cancel' ? answer() : value)}>{label}</Button>)}</>}>
    {decision?.message && <DialogContentText id="workbench-decision-message" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{decision.message}</DialogContentText>}
    {decision?.destination && directory && <>
      <TextField select fullWidth label={decision.destination.label} value={rootIndex} onChange={event => {
        const index = Number(event.target.value); setRootIndex(index); setDirectory(decision.destination?.roots[index]?.handle); setFolderPath('');
      }}>{decision.destination.roots.map((root, index) => <MenuItem key={index} value={index}>{root.label}</MenuItem>)}</TextField>
      <Button onClick={() => { setDirectory(decision.destination?.roots[rootIndex]?.handle); setFolderPath(''); }}>{decision.destination.roots[rootIndex].label}</Button>
      <Typography variant="body2" sx={{ my: 1 }}>{decision.destination.roots[rootIndex]?.label}{folderPath ? '/' + folderPath : ''}</Typography>
      <DestinationTree directory={decision.destination.roots[rootIndex].handle} selectedDirectory={directory}
        reveal={decision.destination.initial?.rootIndex === rootIndex ? { path: decision.destination.initial.path + '/', sequence: 0 } : undefined}
        onSelectDirectory={(handle, path) => { setDirectory(handle); setFolderPath(path); }} onOpenFile={() => {}} isFileSupported={() => false} hideUnsupported />
    </>}
    {decision?.input && <TextField autoFocus fullWidth label={decision.input.label} value={input} onChange={event => setInput(event.target.value)} error={!!error} helperText={error} onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      if (event.key === 'Enter' && input.trim() && !error) { event.preventDefault(); onDecision(answer()); }
    }} />}
  </WorkbenchDialog>;
}
