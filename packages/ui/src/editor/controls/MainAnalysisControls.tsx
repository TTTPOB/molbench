import React, { useEffect, useRef, useState } from 'react';
import { IconButton, Popover, Tooltip } from '@mui/material';
import ChevronRight from '@mui/icons-material/ChevronRight';
import Tune from '@mui/icons-material/Tune';
import { useTranslation } from '@molbench/i18n';
import type { RowDisplay } from '@molbench/core/editor/types';
import type { OrfSettings } from '@molbench/core/editor/orfs';
import { useDocumentViewport } from '../../components/WorkbenchViewContext';
import { useSequenceAnalysis } from '../SequenceAnalysisContext';
import AnalysisDisplayControls from './AnalysisDisplayControls';
import { editorDisplayOptionsSx } from './EditorLayerControls';

/** Bind only translation/ORF settings to the existing Main owner; the frame exposes the settings actually analyzed. */
export default function MainAnalysisControls({ section, compact = false, disabled = false }: { section: 'translations' | 'orfs'; compact?: boolean; disabled?: boolean }) {
  const frame = useSequenceAnalysis(), owner = useDocumentViewport().getDocumentViewState();
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const label = t(section === 'translations' ? 'editorControls:translations' : 'editorControls:orfs');
  const triggerLabel = compact ? t('ove:showOptions', { type: label }) : label;
  const origin = useRef<HTMLElement | null>(null);
  const captureFocus = () => { origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; };
  useEffect(() => {
    if (anchor) return;
    const previous = origin.current; origin.current = null;
    if (previous?.isConnected) previous.focus({ preventScroll: true });
  }, [anchor]);
  if (frame.phase !== 'ready' || !owner) return null;
  const changeDisplay = (patch: Partial<RowDisplay>) => {
    const { aminoAcidColor, ...visibility } = patch;
    owner.write('display', { annotationVisibility: visibility, ...(aminoAcidColor === undefined ? {} : { aaColorType: aminoAcidColor }) }, 'user');
  };
  const changeOrfs = (patch: Partial<OrfSettings>) => owner.write('display', {
    ...(patch.minimumSize === undefined ? {} : { minimumOrfSize: patch.minimumSize }),
    ...(patch.additionalStartCodons === undefined ? {} : { useAdditionalOrfStartCodons: patch.additionalStartCodons }),
  }, 'user');
  return <><Tooltip title={triggerLabel} placement={compact ? 'right' : 'bottom'}><span><IconButton aria-label={triggerLabel} disabled={disabled} aria-haspopup="dialog" aria-expanded={!!anchor}
      onPointerDownCapture={captureFocus} onMouseDown={event => event.preventDefault()} sx={compact ? editorDisplayOptionsSx : undefined}
      onClick={event => { if (event.detail === 0 || !origin.current) captureFocus(); setAnchor(event.currentTarget); }}>
      {compact ? <ChevronRight fontSize="small" /> : <Tune fontSize="small" />}</IconButton></span></Tooltip>
    <Popover anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)} disableRestoreFocus
      anchorOrigin={compact ? { vertical: 'top', horizontal: 'right' } : undefined} slotProps={{ paper: { role: 'dialog', 'aria-label': label, sx: { p: 1, width: 360, maxWidth: '85vw', maxHeight: '70vh', overflow: 'auto' } } }}>
    <AnalysisDisplayControls sections={[section]} initiallyExpanded={[section]} layer={section} primaryLayerToggles={false} display={frame.rowDisplay} frames={frame.frames} orfSettings={frame.orfSettings}
    onDisplayChange={changeDisplay} onFramesChange={frames => owner.write('display', { frameTranslations: Object.fromEntries([1, 2, 3, -1, -2, -3].map(frame => [frame, frames.includes(frame)])) }, 'user')}
    onOrfSettingsChange={changeOrfs} /></Popover></>;
}
