import React from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { t, useTranslation } from '@molbench/i18n';

export default function ProductNavigation({ products, finalId, disabled, onOpen }: {
  products: readonly { id: number; name: string }[];
  finalId?: number | null;
  disabled?: boolean;
  onOpen: (id: number) => unknown;
}) {
  useTranslation('collab');
  const final = products.find(product => product.id === finalId);
  const others = products.filter(product => product !== final);
  const open = (product: { id: number; name: string }) =>
    <Button key={product.id} size="small" disabled={disabled} onClick={() => onOpen(product.id)}>{t('collab:workbenchShell.openProduct', { v1: product.name })}</Button>;
  // Without an identifiable final product there is no hierarchy to show, so every product stays directly reachable.
  if (!final) return <Stack spacing={1}>{products.map(open)}</Stack>;
  return <Stack spacing={1}>
    <Button variant="contained" disabled={disabled} onClick={() => onOpen(final.id)}>{t('collab:recompute.openFinal', { name: final.name })}</Button>
    {others.length > 0 && <Box component="details">
      <Typography component="summary" variant="body2" sx={{ cursor: 'pointer' }}>{t('collab:recompute.intermediates', { count: others.length })}</Typography>
      <Stack alignItems="flex-start">{others.map(open)}</Stack>
    </Box>}
  </Stack>;
}
