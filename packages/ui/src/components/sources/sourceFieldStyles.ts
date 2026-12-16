import type { SxProps, Theme } from '@mui/material';

export const sourceNumberFieldSx = {
  width: '10rem', maxWidth: '100%', alignSelf: 'flex-start',
  '& input': { textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  '& .MuiInputLabel-root': { whiteSpace: 'normal' },
} satisfies SxProps<Theme>;

// Leave the same unit slot before the native stepper in paired numeric fields.
export const sourceCountFieldSx = {
  ...sourceNumberFieldSx,
  '& .MuiInputBase-input': { paddingRight: 'calc(var(--unit-slot, 1.5rem) + 0.5rem)' },
  '& .MuiInputAdornment-root': { position: 'absolute', right: '0.5rem', pointerEvents: 'none' },
  '@supports selector(input::-webkit-inner-spin-button)': {
    '& .MuiInputBase-input': { paddingRight: '0.5rem' },
    '& input::-webkit-inner-spin-button': { marginLeft: 'var(--unit-slot, 1.5rem)' },
    '& .MuiInputAdornment-root': { right: '1.6rem' },
  },
} satisfies SxProps<Theme>;

export const sourceLengthFieldSx = {
  ...sourceCountFieldSx,
  width: '100%', flexFlow: 'row wrap', alignItems: 'center', columnGap: 1,
  '& .MuiInputLabel-root': { width: '100%', whiteSpace: 'normal' },
  '& .MuiInputBase-root': { width: '10rem', maxWidth: '100%', paddingRight: 0 },
  '& .MuiFormHelperText-root': { flex: '1 1 9rem', margin: 0, whiteSpace: 'pre-line' },
} satisfies SxProps<Theme>;

export const sourceSequenceFieldSx = {
  minWidth: 0,
  '& textarea': { fontFamily: 'monospace', textAlign: 'left', overflowWrap: 'anywhere' },
} satisfies SxProps<Theme>;
