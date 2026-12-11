import React from 'react';
import { Alert, Box, Button, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import EnzymeViewer from "../../components/form/EnzymeViewer";
import type { CatalogModel } from '@molbench/utils/enzymeCatalog';
import { toDisplay } from '@molbench/protocol/coordinates';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import type { Boundary } from '@molbench/protocol/schema';
import type { CanonicalCutsite } from '@molbench/core/editor/cutsites';
import LoadingState from '../../components/LoadingState';
import WorkbenchDialog from '../../components/dialogs/WorkbenchDialog';

export interface EnzymeSiteInfoProps {
  open: boolean; onClose: () => void; name: string; catalog: CatalogModel;
  phase: 'loading' | 'ready' | 'error'; error?: string; retry: () => void;
  sites: readonly CanonicalCutsite[]; coordinateContext: CoordinateContext; groups: Record<string, readonly string[]>;
  selectedSiteId?: string;
  onSelectSite: (site: CanonicalCutsite, boundary: Boundary | null) => void;
  onCopyRecognition: (sequence: string) => void | Promise<void>;
}

// Analysis and navigation stay with the owner; boundaries are already inter-base coordinates.
export default function EnzymeSiteInfo({ open, onClose, name, catalog, phase, error, retry, sites, coordinateContext, groups, selectedSiteId, onSelectSite, onCopyRecognition }: EnzymeSiteInfoProps) {
  const { t } = useTranslation('ove');
  const [copyError, setCopyError] = React.useState('');
  const enzyme = catalog.byName[name.toLowerCase()];
  const matchingSites = sites.filter(site => site.enzyme.name?.toLowerCase() === name.toLowerCase());
  const rows = matchingSites.flatMap(site => {
    const pairs = [{ key: 'downstream', top: site.top, bottom: site.bottom }, { key: 'upstream', top: site.upstreamTop, bottom: site.upstreamBottom }].flatMap(pair => pair.top != null && pair.bottom != null ? [{ ...pair, site }] : []);
    return pairs.length ? pairs : [{ key: 'recognition', top: null, bottom: null, site }];
  }).sort((a, b) => (a.top?.position ?? a.site.recognition.parts[0]?.span?.start ?? 0) - (b.top?.position ?? b.site.recognition.parts[0]?.span?.start ?? 0));
  const recognitionText = (site: CanonicalCutsite) => site.recognition.parts.map(part => {
    if (!part.span) return t('cutBoundary', { position: part.boundary.position });
    const display = toDisplay(part.span, coordinateContext);
    return t('recognitionInterval', { start: display.start, end: display.end });
  }).join('; ');
  const copy = async () => {
    if (!enzyme) return;
    setCopyError('');
    try { await onCopyRecognition(enzyme.site); }
    catch (caught) { setCopyError(caught instanceof Error ? caught.message : String(caught)); }
  };
  return <WorkbenchDialog open={open} onClose={onClose} title={t('enzymePrefix') + ' ' + (enzyme?.name ?? name)} maxWidth="md" leadingAction={undefined} contentSx={undefined} actions={<Button onClick={onClose}>{t('ui:close')}</Button>}>
    {phase === 'loading' ? <LoadingState label={t('loadingEnzymes')} /> : phase === 'error' ? <LoadingState error={error || t('catalogUnavailable')} onRetry={retry} /> : !enzyme ? <Alert severity="warning">{t('enzymeNotRecorded')}</Alert> : <Box sx={{ display: 'grid', gap: 1, minWidth: 0 }}>
      <p>{enzyme.site} · {t(enzyme.cutKnown ? 'cutCount' : 'recognitionCount', { count: matchingSites.length })}{!enzyme.cutKnown && ' · ' + t('cutUnknown')}</p>
      <Box sx={{ overflowX: 'auto' }}><EnzymeViewer enzyme={enzyme} /></Box>
      <Button onClick={() => void copy()}>{t('copyRecognitionSite')}</Button>
      {copyError && <Alert severity="error">{copyError}</Alert>}
      {enzyme.isType2S && <small>{t('enzymeDisplay.iisHelp')}</small>}
      <p>{Object.entries(groups).filter(([, names]) => names.some(value => value.toLowerCase() === name.toLowerCase())).map(([group]) => group).join(', ')}</p>
      <Box sx={{ maxHeight: 300, overflow: 'auto' }}><Table size="small" aria-label={t('enzymeDisplay.siteDetails')}><TableHead><TableRow><TableCell>{t('topSnip')}</TableCell><TableCell>{t('position')}</TableCell><TableCell>{t('strand')}</TableCell></TableRow></TableHead><TableBody>
        {rows.map(row => <TableRow key={row.site.annotation.id + ':' + row.key} selected={selectedSiteId === row.site.annotation.id} onClick={() => onSelectSite(row.site, row.top)} sx={{ cursor: 'pointer' }}>
          <TableCell><Button onClick={event => { event.stopPropagation(); onSelectSite(row.site, row.top); }}>{row.top?.position ?? t('cutUnknown')}</Button></TableCell>
          <TableCell>{row.top != null && row.bottom != null ? row.top.position === row.bottom.position ? String(row.top.position) : Math.min(row.top.position, row.bottom.position) + ' - ' + Math.max(row.top.position, row.bottom.position) : recognitionText(row.site)}</TableCell>
          <TableCell>{enzyme.forwardRegex === enzyme.reverseRegex ? t('palindromic') : String(row.site.recognition.parts[0]?.strand ?? '')}</TableCell>
        </TableRow>)}
      </TableBody></Table></Box>
    </Box>}
  </WorkbenchDialog>;
}
