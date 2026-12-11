import type { SxProps, Theme } from '@mui/material';

export const sourceNumberFieldSx = {
  width: '10rem', maxWidth: '100%', alignSelf: 'flex-start',
  '& input': { textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  '& .MuiInputLabel-root': { whiteSpace: 'normal' },
} satisfies SxProps<Theme>;

export const sourceSequenceFieldSx = {
  minWidth: 0,
  '& textarea': { fontFamily: 'monospace', textAlign: 'left', overflowWrap: 'anywhere' },
} satisfies SxProps<Theme>;
