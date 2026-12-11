import { alpha, createTheme } from '@mui/material';
import type { Theme, ThemeOptions } from '@mui/material';
import type { CSSObject } from '@mui/material/styles';
import { zhCN, enUS } from '@mui/material/locale';

export const floatingPaper = ({ theme }: { theme: Theme }) => ({
  border: '1px solid', borderColor: theme.palette.divider,
  boxShadow: '0 2px 6px ' + alpha(theme.palette.text.primary, 0.12),
});

// Native pane tabs retain the workbench density even in standalone view hosts.
export const workbenchTabStyles = ({ theme }: { theme: Theme }): CSSObject => ({ minHeight: 34, minWidth: 'max-content', maxWidth: 'none', padding: theme.spacing(0.75, 1.25), fontSize: 13, textTransform: 'none', whiteSpace: 'nowrap', flexShrink: 0 });

// Theme context also reaches MUI portals; no DOM ancestry is required.
export function createWorkbenchTheme(inheritedTheme: ThemeOptions, language: string | undefined) {
  return createTheme(inheritedTheme, {
    palette: {
      primary: { main: '#1769AA' }, secondary: { main: '#1769AA' },
      warning: { main: '#9A6700' }, text: { primary: '#1F2933', secondary: '#64748B' },
      background: { default: '#F3F5F7', paper: '#FFFFFF' }, divider: '#D8DEE5',
    },
    typography: { subtitle1: { fontSize: 14, fontWeight: 600 }, body1: { fontSize: 14 }, body2: { fontSize: 13 }, button: { fontSize: 13, textTransform: 'none' } },
    components: {
      MuiAlert: { styleOverrides: { root: { alignItems: 'center' } } },
      // Hover hints sit beside other controls: close when the pointer leaves and never catch clicks (AGENT-TOOLTIP-HOVER-001).
      MuiTooltip: { defaultProps: { disableInteractive: true }, styleOverrides: { tooltip: { fontSize: 12 } } },
      MuiMenu: { styleOverrides: { paper: floatingPaper } },
      MuiPopover: { styleOverrides: {
        // Keep the exit animation without leaving an invisible pointer-blocking modal.
        root: ({ ownerState }) => ({ pointerEvents: ownerState.open ? undefined : 'none' }),
        paper: floatingPaper,
      } },
      MuiAutocomplete: { styleOverrides: { paper: floatingPaper } },
      MuiPopper: { styleOverrides: { root: ({ theme }) => ({ '& .MuiPaper-root': floatingPaper({ theme }) }) } },
      MuiPaper: { styleOverrides: { root: ({ theme }) => ({ boxShadow: 'none', backgroundImage: 'none', borderColor: theme.palette.divider }) } },
      MuiDialog: { styleOverrides: { paper: ({ theme }) => ({ border: '1px solid', borderColor: theme.palette.divider, borderRadius: theme.shape.borderRadius }) } },
      MuiDialogTitle: { styleOverrides: { root: ({ theme }) => ({ ...theme.typography.subtitle1, padding: theme.spacing(1.25, 2), textAlign: 'left', overflowWrap: 'anywhere' }) } },
      MuiDialogContent: { styleOverrides: { root: ({ theme }) => ({ padding: theme.spacing(2), minHeight: 0 }) } },
      MuiDialogActions: { styleOverrides: { root: ({ theme }) => ({ padding: theme.spacing(1.25, 2), borderTop: '1px solid', borderColor: theme.palette.divider, gap: theme.spacing(1), justifyContent: 'flex-end' }) } },
      MuiFormHelperText: { styleOverrides: { root: ({ theme }) => ({ position: 'static', margin: theme.spacing(0.5, 0, 0), fontSize: 12, lineHeight: '18px', overflowWrap: 'anywhere' }) } },
      MuiTableContainer: { styleOverrides: { root: { maxWidth: '100%', overflowX: 'auto' } } },
      MuiTabs: { styleOverrides: { root: { minHeight: 34, padding: 0 } } },

      MuiButton: { defaultProps: { size: 'small', variant: 'text', color: 'primary', disableElevation: true }, styleOverrides: { root: { minHeight: 30, minWidth: 0, textTransform: 'none', padding: '4px 10px', lineHeight: '20px' } } },
      MuiIconButton: { defaultProps: { size: 'small', color: 'inherit' }, styleOverrides: { root: { padding: 6, '& .MuiSvgIcon-root': { fontSize: 20 } } } },
      MuiTable: { defaultProps: { size: 'small' } },
      MuiChip: { defaultProps: { size: 'small' }, styleOverrides: { root: { height: 24, fontSize: 12 } } },
      MuiAccordionSummary: { styleOverrides: {
        root: { minHeight: 36, padding: '0 12px', '&.Mui-expanded': { minHeight: 36 } },
        content: { margin: '4px 0', '&.Mui-expanded': { margin: '4px 0' } },
      } },
      MuiTableCell: { styleOverrides: { root: { fontSize: 14, lineHeight: '20px', padding: '6px 10px' } } },
      MuiTextField: { defaultProps: { size: 'small' } },
      MuiFormControl: { defaultProps: { size: 'small' }, styleOverrides: { root: { minWidth: 0 } } },
      MuiCheckbox: { defaultProps: { size: 'small' } },
      MuiInputBase: { styleOverrides: { root: { fontSize: 14 } } },
      // Keep MUI's label association and state colors, but place labels in normal flow.
      MuiInputLabel: { styleOverrides: { outlined: {
        position: 'relative', transform: 'none', maxWidth: '100%', pointerEvents: 'auto',
        fontSize: 12, lineHeight: '16px', marginBottom: 4,
        transition: 'none',
        '&.MuiInputLabel-shrink': { transform: 'none', maxWidth: '100%' },
      } } },
      MuiOutlinedInput: { defaultProps: { notched: false }, styleOverrides: {
        root: { minHeight: 36, '&.MuiInputBase-multiline': { padding: '8px 12px' } },
        input: { padding: '8px 12px', '&.MuiInputBase-inputMultiline': { padding: 0 } },
        notchedOutline: { top: 0, '& legend': { display: 'none' } },
      } },
      MuiInputAdornment: { styleOverrides: { root: { fontSize: 13, '& .MuiTypography-root': { fontSize: 'inherit' } } } },
      MuiFormControlLabel: { styleOverrides: { label: { fontSize: 13 } } },
      MuiMenuItem: { styleOverrides: { root: { fontSize: 14 } } },
      MuiTab: { styleOverrides: { root: workbenchTabStyles } },
    },
  } satisfies ThemeOptions, language === 'zh' ? zhCN : enUS);
}

// Keep native code blocks readable inside the workbench and its portals.
export const workbenchGlobalStyles = (theme: Theme) => ({
  code: {
    display: 'inline', fontFamily: 'monospace', padding: theme.spacing(0, 0.25), border: 0,
    backgroundColor: theme.palette.background.default, borderRadius: theme.shape.borderRadius,
  },
  pre: {
    margin: 0, padding: theme.spacing(1.5), border: '1px solid', borderColor: theme.palette.divider,
    borderRadius: theme.shape.borderRadius, backgroundColor: theme.palette.background.default,
    color: theme.palette.text.primary, boxShadow: 'none', fontSize: 12, lineHeight: 1.5,
    textAlign: 'left', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', overflow: 'auto', maxWidth: '100%',
  },
  'pre code': { padding: 0, border: 0, background: 'transparent' },
});
