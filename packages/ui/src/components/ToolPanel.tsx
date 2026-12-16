import React, { useId } from 'react';
import { Box, IconButton, Paper, Tooltip, Typography } from '@mui/material';
import type { PaperProps } from '@mui/material';
import Close from '@mui/icons-material/Close';
import { useTranslation } from '@molbench/i18n';

type ToolPanelProps = Omit<PaperProps<'section'>, 'title' | 'children'> & {
  /** An outer label owns both the visible title and its close action when this ID is supplied. */
  titleProvidedBy?: string;
  title: React.ReactNode; onClose?: () => void; summary?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode; compact?: boolean | 'vertical';
};

// The shell owns the gutter; children provide controls without outer padding.
export default function ToolPanel({ title, titleProvidedBy, onClose, summary, actions, children, compact = false, sx = [], ...props }: ToolPanelProps) {
  const titleId = useId();
  const px = compact === true ? 1 : 2;
  const { t } = useTranslation('ui');
  return <Paper component="section" variant="outlined" aria-labelledby={titleProvidedBy || titleId} {...props}
    sx={[{ minWidth: 0, minHeight: 0, flex: 1, display: 'flex', flexDirection: 'column' }, ...(Array.isArray(sx) ? sx : [sx])]}>
    {!titleProvidedBy && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0, px, py: compact ? 0 : 1, borderBottom: 1, borderColor: 'divider' }}>
      <Typography id={titleId} component="h2" variant="subtitle1" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{title}</Typography>
      {onClose && <Tooltip title={t('ui:close')}><IconButton aria-label={t('ui:close')} onClick={onClose} color="inherit"><Close /></IconButton></Tooltip>}
    </Box>}
    {summary && <Box sx={{ flexShrink: 0, maxHeight: '35%', overflow: 'auto', px, py: 1, borderBottom: 1, borderColor: 'divider' }}>{summary}</Box>}
    <Box data-testid="tool-panel-body" sx={{ px, py: compact ? 0.5 : 2, minWidth: 0, minHeight: 0, flex: 1, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: compact ? 0.5 : 1.5 }}>{children}</Box>
    {actions && <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', gap: 1, flexShrink: 0, px, py: compact ? 0.5 : 1.25, borderTop: 1, borderColor: 'divider' }}>{actions}</Box>}
  </Paper>;
}
