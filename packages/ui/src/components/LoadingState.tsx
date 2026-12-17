import React, { createContext, useContext, useEffect, useState } from 'react';
import type { MouseEventHandler } from 'react';

interface LoadingStateProps {
  label?: string;
  active?: boolean;
  children?: React.ReactNode;
  fullScreen?: boolean;
  variant?: 'embedded' | 'standalone' | 'inline';
  layout?: 'stacked' | 'inline' | 'text';
  align?: 'center' | 'start';
  error?: string;
  // Inline hosts keep their height unless they explicitly allow multiline errors.
  errorOverflow?: 'ellipsis' | 'wrap';
  details?: React.ReactNode;
  onRetry?: MouseEventHandler<HTMLButtonElement>;
  // Replaces the default slow-state sentence for work that does not need the page kept open.
  slowLabel?: string;
}
import { Box, Button, LinearProgress, Stack, Typography } from '@mui/material';
import { useTranslation } from '@molbench/i18n';

// A region with an owning busy overlay suppresses its children's duplicate indicators.
export const LoadingStateVisibleContext = createContext(true);

/** Avoid flashing progress on every keystroke when a derived view refreshes quickly. */
export function useDelayedProgress(pending: boolean) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!pending) { setVisible(false); return; }
    const timer = setTimeout(() => setVisible(true), 180);
    return () => clearTimeout(timer);
  }, [pending]);
  return pending && visible;
}

// Indeterminate work never claims a percentage or automatically retries a transaction.
export default function LoadingState({ label, active = true, children, fullScreen = false, variant = 'embedded', layout = 'stacked', align = 'center', error, errorOverflow, details, onRetry, slowLabel }: LoadingStateProps) {
  const visible = useContext(LoadingStateVisibleContext);
  const standalone = fullScreen || variant === 'standalone';
  const compact = layout === 'inline';
  const inline = variant === 'inline' || compact;
  const ellipsis = error ? (errorOverflow ?? (inline ? 'ellipsis' : 'wrap')) === 'ellipsis' : inline;
  const { t } = useTranslation('common');
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (error || !visible || !active) return undefined;
    let fired = false;
    const timer = setTimeout(() => { fired = true; setSlow(true); }, 10000);
    return () => { clearTimeout(timer); if (fired) setSlow(false); };
  }, [error, visible, active]);
  // A fast read-only refresh keeps its existing content, without mounting progress chrome.
  if (!error && (!active || children !== undefined && !slow)) return <>{children}</>;
  if (!visible) return null;
  const message = error || (inline && slow ? (label || t('loadingState.loading')) + ' · ' + (slowLabel ?? t('loadingState.slow')) : label || t('loadingState.loading'));
  if (layout === 'text') return <Typography component="span" variant="inherit" title={slow ? slowLabel ?? t('loadingState.slow') : undefined}>{message}</Typography>;
  return <Box sx={{ position: fullScreen ? 'fixed' : 'relative', inset: fullScreen ? 0 : undefined, minHeight: fullScreen ? '100dvh' : standalone ? 160 : undefined, height: fullScreen ? undefined : '100%', width: '100%', minWidth: 0, display: 'grid', placeItems: align === 'start' ? 'center start' : 'center', bgcolor: standalone ? 'background.default' : undefined, color: 'text.primary', p: standalone ? 3 : 0, boxSizing: 'border-box', overflow: standalone ? 'auto' : undefined }}>
    {fullScreen && <Box aria-hidden="true" sx={{ position: 'absolute', inset: 0, pointerEvents: 'none', display: 'grid', gridTemplateRows: '54px 1fr', opacity: .6 }}>
      <Box sx={{ borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }} />
      <Box sx={{ display: 'grid', gridTemplateColumns: 'min(22vw, 260px) 1fr' }}><Box sx={{ borderRight: '1px solid', borderColor: 'divider', bgcolor: 'background.paper', p: 2 }}>{[80, 60, 72].map(width => <Box key={width} sx={{ width: width + '%', height: 8, mb: 2, bgcolor: 'action.hover', borderRadius: 1 }} />)}</Box><Box /></Box>
    </Box>}
    <Stack direction={compact ? 'row' : undefined} spacing={compact ? 1 : 2} alignItems={compact && error ? 'flex-start' : 'center'} sx={{ position: 'relative', width: '100%', maxWidth: 360, minWidth: 0, textAlign: align === 'start' ? 'left' : 'center', boxSizing: 'border-box', p: standalone ? 3 : 0, bgcolor: standalone ? 'background.paper' : undefined, border: standalone ? '1px solid' : 0, borderColor: 'divider', borderRadius: standalone ? 2 : 0 }}>
      {fullScreen && <Typography component="h1" sx={{ fontSize: 28, fontWeight: 650, letterSpacing: '-.03em', m: 0 }}>{t('loadingState.product')}</Typography>}
      <Box role={error ? 'alert' : 'status'} aria-live="polite" sx={{ width: '100%', ...(compact && { flex: '1 1 0', minWidth: 0, textAlign: 'left' }) }}>
        <Typography variant={compact ? 'caption' : undefined} title={ellipsis ? message : undefined} sx={{ display: 'block', textAlign: compact ? 'left' : undefined, whiteSpace: ellipsis ? 'nowrap' : 'normal', overflowWrap: ellipsis ? undefined : 'anywhere', overflow: ellipsis ? 'hidden' : undefined, textOverflow: ellipsis ? 'ellipsis' : undefined }} color={error ? 'error.main' : 'text.secondary'}>{message}</Typography>
        {error && details}
        {!error && !slow && <LinearProgress aria-label={label || t('loadingState.loading')} variant="indeterminate" sx={{ mt: inline ? .5 : 2, height: 3, borderRadius: 2, // Keep indeterminate semantics without per-frame layout work on large editor documents.
          '& .MuiLinearProgress-bar': { animation: 'none', transform: 'none', left: 0, right: 'auto', width: '35%' }, '& .MuiLinearProgress-bar2Indeterminate': { display: 'none' } }} />}
        {slow && !error && !inline && <Typography sx={{ mt: 2 }} color="text.secondary" variant="body2">{slowLabel ?? t('loadingState.slow')}</Typography>}
      </Box>
      {(error || slow) && onRetry && <Button variant={compact ? 'text' : 'contained'} size={compact ? 'small' : undefined} sx={compact ? { flexShrink: 0 } : undefined} onClick={onRetry}>{t('loadingState.retry')}</Button>}
    </Stack>
  </Box>;
}
