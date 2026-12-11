import type { ReactNode } from 'react';
import { Box, IconButton, Stack, Tooltip } from '@mui/material';
import Redo from '@mui/icons-material/Redo';
import Undo from '@mui/icons-material/Undo';
import { useTranslation } from '@molbench/i18n';

export interface EditorToolbarProps {
  tabs?: ReactNode;
  commands?: ReactNode;
  controls: ReactNode;
  history?: { onUndo: () => unknown; onRedo: () => unknown; canUndo: boolean; canRedo: boolean };
}

/** Presentation only: panes, command handlers and history capabilities belong to the Main host. */
export default function EditorToolbar({ tabs, commands, controls, history }: EditorToolbarProps) {
  const { t } = useTranslation();
  return <Box role="toolbar" aria-label={t('collab:sequenceTools.label')} data-testid="native-editor-toolbar"
    sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: .5, minWidth: 0, px: .5, py: 0, bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider' }}>
    {tabs}
    {commands}
    {history && <Stack direction="row" spacing={.25}>
      <Tooltip title={t('ove:undo')}><span><IconButton size="small" aria-label={t('ove:undo')} disabled={!history.canUndo}
        onMouseDown={event => event.preventDefault()} onClick={history.onUndo}><Undo fontSize="small" /></IconButton></span></Tooltip>
      <Tooltip title={t('ove:redo')}><span><IconButton size="small" aria-label={t('ove:redo')} disabled={!history.canRedo}
        onMouseDown={event => event.preventDefault()} onClick={history.onRedo}><Redo fontSize="small" /></IconButton></span></Tooltip>
    </Stack>}
    <Stack data-testid="native-editor-toolbar-controls" direction="row" alignItems="center" spacing={.5} sx={{ ml: 'auto', flexShrink: 0 }}>{controls}</Stack>
  </Box>;
}
