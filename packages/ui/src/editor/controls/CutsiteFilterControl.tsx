import React, { useEffect, useRef, useState } from 'react';
import { Box, Button, IconButton, Popover, Stack, Tooltip, Typography } from '@mui/material';
import Close from '@mui/icons-material/Close';
import FilterAltOutlined from '@mui/icons-material/FilterAltOutlined';
import { useTranslation } from '@molbench/i18n';
import EnzymeFilter, { type EnzymeFilterProps } from './EnzymeFilter';
import EnzymeCatalogManager from '../EnzymeCatalogManager';
import { editorDisplayOptionsSx } from './EditorLayerControls';
import EnzymeSiteInfo, { type EnzymeSiteInfoProps } from '../properties/EnzymeSiteInfo';
import type { CutsitePropertiesProps } from '../properties/CutsiteProperties';

type Props = Omit<EnzymeFilterProps, 'onManage' | 'onInfo'>
  & Pick<CutsitePropertiesProps, 'requestDecision' | 'onSelectSite' | 'selectedSiteId' | 'onOpenDigest'>
  & Pick<EnzymeSiteInfoProps, 'sites' | 'coordinateContext'>
  & { onRequest: () => void; compact?: boolean; sequenceDisplayOptions?: React.ReactNode };

/** Main supplies the shared cut-site facts and existing filter transaction. */
export default function CutsiteFilterControl({ compact = false, sequenceDisplayOptions, onRequest, requestDecision, onSelectSite, selectedSiteId, onOpenDigest, sites, coordinateContext, ...filterProps }: Props) {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [managing, setManaging] = useState(false), [info, setInfo] = useState<string | null>(null);
  const origin = useRef<HTMLElement | null>(null);
  const captureFocus = () => { origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; };
  const close = () => setAnchor(null);
  useEffect(() => {
    if (anchor || managing || info !== null) return;
    const previous = origin.current;
    origin.current = null;
    // The modal releases its trap in this closing interaction, before its exit animation finishes.
    if (previous?.isConnected) previous.focus({ preventScroll: true });
  }, [anchor, managing, info]);
  const { catalog, phase, error, retry, countsByName, visibleNames, groups } = filterProps;
  const copyRecognition = (sequence: string) => navigator.clipboard.writeText(sequence);
  const showLabel = t('ove:showOptions', { type: t('ove:cutSite') });
  const hideLabel = t('ove:hideOptions', { type: t('ove:cutSite') });
  return <>
    <Tooltip title={showLabel} placement={compact ? 'right' : 'bottom'}><IconButton aria-label={showLabel} aria-haspopup="dialog" aria-expanded={!!anchor}
      size="small" sx={compact ? editorDisplayOptionsSx : undefined}
      onMouseDown={event => event.preventDefault()} onPointerDownCapture={captureFocus} onClick={event => {
        if (event.detail === 0 || !origin.current) captureFocus();
        onRequest(); setAnchor(event.currentTarget);
      }}><FilterAltOutlined fontSize={compact ? 'small' : 'medium'} /></IconButton></Tooltip>
    <Popover data-testid="main-enzyme-filter" open={!!anchor} anchorEl={anchor} onClose={close} disableRestoreFocus
      anchorOrigin={compact ? { vertical: 'top', horizontal: 'right' } : { vertical: 'bottom', horizontal: 'left' }}>
      <Box role="dialog" aria-label={t('ove:filterCutSitesLabel')} sx={{ p: 2, width: 440, maxWidth: 'calc(100vw - 32px)', maxHeight: '70vh', overflowY: 'auto' }}>
        <Stack direction="row" alignItems="center" sx={{ mb: 1 }}>
          <Typography component="h2" variant="subtitle1" sx={{ flexGrow: 1 }}>{t('ove:filterCutSitesLabel')}</Typography>
          <Tooltip title={hideLabel}><IconButton aria-label={hideLabel} onClick={close}><Close /></IconButton></Tooltip>
        </Stack>
        {sequenceDisplayOptions}
        <EnzymeFilter {...filterProps} onManage={() => { close(); setManaging(true); }} onInfo={name => { close(); setInfo(name); }} />
        <Button onClick={() => { close(); onOpenDigest(); }}>{t('ove:virtualDigest')}</Button>
      </Box>
    </Popover>
    {managing && <EnzymeCatalogManager open onClose={() => setManaging(false)} catalog={catalog} phase={phase} error={error} retry={retry}
      countsByName={countsByName} currentNames={visibleNames} onInfo={setInfo} onCopyRecognition={copyRecognition} requestDecision={requestDecision} />}
    {info !== null && <EnzymeSiteInfo open onClose={() => setInfo(null)} name={info} catalog={catalog} phase={phase} error={error} retry={retry}
      sites={sites} coordinateContext={coordinateContext} groups={groups} selectedSiteId={selectedSiteId ?? undefined} onSelectSite={onSelectSite} onCopyRecognition={copyRecognition} />}
  </>;
}
