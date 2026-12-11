import React from 'react';
import { Box } from '@mui/material';

/** One attention marker for toolbar and sidebar actions; the owner supplies its meaning. */
export default function AttentionDot({ label, descriptionId }: { label: string; descriptionId?: string }) {
  return <Box component="span" role="img" aria-label={label}
    sx={{ position: 'absolute', top: 1, right: 1, width: 8, height: 8, boxSizing: 'content-box', border: '2px solid', borderColor: 'background.default', borderRadius: '50%', bgcolor: 'error.main' }}>
    {descriptionId && <span id={descriptionId} hidden>{label}</span>}
  </Box>;
}
