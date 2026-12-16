import React, { useId, useRef } from 'react';
import { useTranslation } from '@molbench/i18n';
import { Box, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Tooltip } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import type { DialogProps, SxProps, Theme } from '@mui/material';

export type WorkbenchDialogCloseReason = 'backdropClick' | 'escapeKeyDown' | 'closeButtonClick';
export interface WorkbenchDialogProps extends Omit<DialogProps, 'open' | 'title' | 'onClose'> {
  open?: boolean;
  title: React.ReactNode;
  children?: React.ReactNode;
  titleOnly?: boolean;
  actions?: React.ReactNode;
  leadingAction?: React.ReactNode;
  trailingAction?: React.ReactNode;
  onClose?: (event: object, reason: WorkbenchDialogCloseReason) => void;
  contentSx?: SxProps<Theme>;
  closeDisabled?: boolean;
  hideCloseButton?: boolean;
  closeOnBackdrop?: boolean;
}

export default function WorkbenchDialog({
  open = true, title, onClose, children, actions, leadingAction, trailingAction, maxWidth = 'sm', fullWidth = true,
  titleOnly = false, contentSx, PaperProps = {}, closeDisabled = false, hideCloseButton = false, closeOnBackdrop = false,
  ...dialogProps
}: WorkbenchDialogProps) {
  const { t } = useTranslation('ui');
  const generatedTitleId = useId();
  const titleId = dialogProps['aria-labelledby'] || generatedTitleId;
  const backdropGesture = useRef({ down: false, up: false });
  const isBackdropTarget = (event: React.PointerEvent<HTMLDivElement>) => !(event.target instanceof Element && event.target.closest('[role="dialog"]'));
  const handleClose = (event: object, reason: WorkbenchDialogCloseReason) => {
    if (closeDisabled) return;
    // Opt-in details use exactly the X/Esc close callback. Both ends of the press
    // must be outside the paper; crossing its edge during a drag is not a click.
    if (reason === 'backdropClick' && (!closeOnBackdrop || !backdropGesture.current.down || !backdropGesture.current.up)) return;
    backdropGesture.current = { down: false, up: false };
    onClose?.(event, reason);
  };

  // With RTG 4 / React 18, the exit timer can fire without committing `exited`
  // or calling onExited, leaving an invisible modal that intercepts clicks.
  // Reproduced in the real description editor; see react-transition-group#817:
  // https://github.com/reactjs/react-transition-group/issues/817
  // Closing releases the modal immediately; only the entrance is animated.
  if (!open) return null;

  return <Dialog {...dialogProps} open={open} onClose={handleClose} maxWidth={maxWidth} fullWidth={fullWidth}
    aria-labelledby={titleId}
    onPointerDownCapture={event => {
      dialogProps.onPointerDownCapture?.(event);
      if (closeOnBackdrop) backdropGesture.current = { down: isBackdropTarget(event), up: false };
    }}
    onPointerUpCapture={event => {
      dialogProps.onPointerUpCapture?.(event);
      if (closeOnBackdrop) backdropGesture.current.up = isBackdropTarget(event);
    }}
    PaperProps={PaperProps}>
    <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0, borderBottom: titleOnly ? 0 : 1, borderColor: 'divider' }}>
      {leadingAction}
      <DialogTitle id={titleId} sx={{ flex: 1, minWidth: 0 }}>{title}</DialogTitle>
      {trailingAction}
      {!hideCloseButton && <Tooltip title={t('ui:dismiss_dialog')}><span><IconButton type="button" aria-label={t('ui:dismiss_dialog')} disabled={closeDisabled} onClick={event => handleClose(event, 'closeButtonClick')}
        size="small" color="inherit" sx={{ mr: 1, flexShrink: 0 }}><CloseIcon fontSize="small" /></IconButton></span></Tooltip>}
    </Box>
    {!titleOnly && <DialogContent sx={[{ p: 2, minHeight: 0 }, ...(Array.isArray(contentSx) ? contentSx : [contentSx])]}>{children}</DialogContent>}
    {actions && <DialogActions sx={{ flexShrink: 0 }}>{actions}</DialogActions>}
  </Dialog>;
}
