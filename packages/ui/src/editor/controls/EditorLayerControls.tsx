import React, { Fragment, type ReactNode } from 'react';
import { alpha, Divider, IconButton, Stack, SvgIcon, Tooltip } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import { useTranslation } from '@molbench/i18n';

export const editorLayers = ['cutsites', 'features', 'primers', 'translations', 'orfs', 'sequence', 'reverseSequence'] as const;
export type EditorLayer = typeof editorLayers[number];
export interface EditorLayerControlsProps {
  visibility: Readonly<Partial<Record<EditorLayer, boolean>>>;
  onToggle: (layer: EditorLayer) => void;
  disabled?: boolean;
  orientation?: 'vertical' | 'horizontal';
  renderAfterToggle?: (layer: EditorLayer) => ReactNode;
  renderDescription?: (layer: EditorLayer) => ReactNode;
}
const drawings: Record<EditorLayer, ReactNode> = {
  cutsites: <><text x="5" y="10" fontSize="8" fill="currentColor" stroke="none">RE</text><path d="M5 13v6h14v-6M12 13v-2" /></>,
  features: <path d="M3 6h12l6 6-6 6H3z" />,
  primers: <><path d="M4 6h14m-4-3 4 3-4 3M20 12H6m4-3-4 3 4 3M4 18h14m-4-3 4 3-4 3" /></>,
  translations: <><text x="3" y="12" fontSize="11" fill="currentColor" stroke="none">aa</text><path d="M4 17h16m-4-3 4 3-4 3" /></>,
  orfs: <><path d="M3 6h18M3 12h18M3 18h18" /><path d="M8 4h8v4H8zM5 10h8v4H5zM11 16h8v4h-8z" fill="currentColor" stroke="none" /></>,
  sequence: <><text x="3" y="13" fontSize="12" fill="currentColor" stroke="none">AC</text><path d="M3 18h18M6 16v4m6-4v4m6-4v4" /></>,
  reverseSequence: <><path d="M3 7h18m-4-3 4 3-4 3M21 17H3m4-3-4 3 4 3" /><path d="M7 11v2m5-2v2m5-2v2" /></>,
};

/** Shared selected paint keeps display toggles distinct from neutral hover feedback. */
export const editorDisplayToggleSx = (theme: Theme) => {
  const selectedBackground = alpha(theme.palette.primary.main, .18);
  return {
    width: 36, height: 36, borderRadius: 1, color: 'text.secondary',
    '&:hover': { backgroundColor: 'action.hover' },
    '&[aria-pressed="true"]': {
      color: 'primary.main', backgroundColor: selectedBackground,
      '&:hover': { backgroundColor: selectedBackground },
      '&:disabled': { color: 'action.disabled' },
    },
  };
};

export const editorDisplayOptionsSx = {
  width: 24, height: 34, borderRadius: 1, color: 'text.secondary',
  '&[aria-expanded="true"]': { color: 'primary.main', bgcolor: 'action.selected' },
} as const;

export function EditorLayerIcon({ layer }: { layer: EditorLayer }) {
  return <SvgIcon viewBox="0 0 24 24" sx={{ fontSize: 25, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }}>{drawings[layer]}</SvgIcon>;
}

/** Shared paint controls have no editor store, preference writer or analysis ownership. */
export default function EditorLayerControls({ visibility, onToggle, disabled = false, orientation = 'vertical', renderAfterToggle, renderDescription }: EditorLayerControlsProps) {
  const { t } = useTranslation('collab');
  return <Stack direction={orientation === 'vertical' ? 'column' : 'row'} alignItems={orientation === 'vertical' ? 'stretch' : 'center'} spacing={.5} sx={{ width: orientation === 'vertical' ? '100%' : undefined }}>
    {editorLayers.map((layer, index) => <Fragment key={layer}>
      {index === 5 && <Divider flexItem orientation={orientation === 'vertical' ? 'horizontal' : 'vertical'} sx={{ mx: orientation === 'vertical' ? 0 : .5, my: .5 }} />}
      <Stack direction="row" alignItems="center" sx={{ columnGap: '1px' }}>
        <Tooltip title={t('sequenceDisplay.' + layer)} placement={orientation === 'vertical' ? 'right' : 'bottom'}><span><IconButton aria-label={t('sequenceDisplay.' + layer)} aria-pressed={!!visibility[layer]} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => onToggle(layer)} sx={editorDisplayToggleSx}>
          <EditorLayerIcon layer={layer} />
        </IconButton></span></Tooltip>
        {renderAfterToggle?.(layer)}
      </Stack>
      {renderDescription?.(layer)}
    </Fragment>)}
  </Stack>;
}
