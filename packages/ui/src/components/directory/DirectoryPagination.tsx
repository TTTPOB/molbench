import React, { useEffect, useRef } from 'react';
import { Button, Stack, Typography } from '@mui/material';
import { useTranslation } from '@molbench/i18n';

interface Props {
  page: number;
  total: number;
  disabled?: boolean;
  changePage: (direction: -1 | 1, focus: boolean) => void;
  isDragging?: () => boolean;
}

export function DirectoryPagination({ page, total, disabled, changePage, isDragging }: Props) {
  const { t } = useTranslation('ui');
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const stop = () => { clearTimeout(timer.current); timer.current = undefined; };
  useEffect(() => stop, [page]);
  return <Stack alignItems="center">
    <Typography variant="caption" role="status">{t('localFilePicker.pageStatus', { page: page + 1, total })}</Typography>
    <Stack direction="row">
      {([-1, 1] as const).map(direction => <Button key={direction} size="small" disabled={disabled || page + direction < 0 || page + direction >= total}
        onClick={() => changePage(direction, true)}
        onDragOver={() => {
          if (!isDragging?.() || timer.current !== undefined) return;
          timer.current = setTimeout(() => { timer.current = undefined; if (isDragging()) changePage(direction, false); }, 650);
        }} onDragLeave={stop}>
        {t(direction === -1 ? 'previous' : 'next')}
      </Button>)}
    </Stack>
  </Stack>;
}
