import React from 'react';
import { Alert, Box, Button, ButtonBase, Checkbox, FormControlLabel, MenuItem, Stack, Tab, TableBody, TableCell, TableHead, TableRow, TableSortLabel, Tabs, TextField, Tooltip, Typography } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { errorDisplayMessage } from '@molbench/i18n/runtime';
import type { Span } from '@molbench/protocol/schema';
import { toDisplay, type CoordinateContext } from '@molbench/protocol/coordinates';
import type { DigestEndpoint, DigestFragment, RestrictionDigestResult } from '@molbench/core/restrictionDigest';
import { gelBandOffset, type GelLadder } from '@molbench/utils/gelLadders';
import DataTable from '../components/DataTable';

export interface VirtualDigestProps {
  analysis: RestrictionDigestResult; context: CoordinateContext; enzymeFilter: React.ReactNode;
  partial: boolean; onPartialChange: (value: boolean) => void; selectedSpan?: Span | null;
  onSelectFragment: (fragment: DigestFragment) => void;
  onFragmentContextMenu?: (fragment: DigestFragment, event: React.MouseEvent) => void;
  ladders: readonly GelLadder[]; selectedLadder: string; onLadderChange: (value: string) => void;
  customLadder: boolean; onAddLadder: () => void; onDeleteLadder: () => void;
  onCopyGel: (element: HTMLElement) => Promise<void>;
}
/** Pure tool presentation: one canonical analysis, controlled preferences and explicit actions. */
export default function VirtualDigest(props: VirtualDigestProps) {
  const { t } = useTranslation('ove');
  const { analysis, context, ladders, selectedSpan } = props;
  const [tab, setTab] = React.useState('gel');
  const [hovered, setHovered] = React.useState<string | null>(null);
  const [sort, setSort] = React.useState<{ key: 'start' | 'length'; descending: boolean }>({ key: 'start', descending: false });
  const [copy, setCopy] = React.useState<{ pending: boolean; error?: unknown; done?: boolean }>({ pending: false });
  const gel = React.useRef<HTMLDivElement>(null);
  const ladder = ladders.find(value => value.value === props.selectedLadder) ?? ladders[0];
  const geometry = React.useMemo(() => {
    const markings = [...(ladder?.markings ?? [])].sort((a, b) => a - b);
    const upper = Math.max(2, ...markings);
    const raw = (size: number) => gelBandOffset(420, size, upper);
    const values = [...markings, ...analysis.fragments.map(fragment => fragment.length)];
    const bottomPadding = Math.max(0, 12 - Math.min(12, ...values.map(raw)));
    const band = (size: number) => raw(size) + bottomPadding;
    let previous = -Infinity;
    const labels = markings.map(size => {
      const bottom = Math.max(band(size), previous + 24); previous = bottom;
      return { size, bottom, band: band(size) };
    });
    const sizes = [...new Set(analysis.fragments.map(fragment => fragment.length))].sort((a, b) => a - b);
    previous = -Infinity;
    const fragments = sizes.flatMap((size, index) => {
      const center = band(size) + 1;
      // Disjoint midpoint cells preserve the real migration position, even for subpixel gaps.
      const lower = index ? (center + band(sizes[index - 1]) + 1) / 2 : center - 6;
      const upper = index + 1 < sizes.length ? (center + band(sizes[index + 1]) + 1) / 2 : center + 6;
      const bottom = Math.max(center - 6, lower), top = Math.min(center + 6, upper);
      const peers = analysis.fragments.filter(fragment => fragment.length === size);
      return peers.map((fragment, peer) => {
        const labelBottom = Math.max(center, previous + 24); previous = labelBottom;
        // Co-migrating fragments share a band, but each retains a pointer cell and a callout.
        return { fragment, center, bottom, top, left: 218 + 74 * peer / peers.length, width: 74 / peers.length, labelBottom };
      });
    });
    // Extend the canvas, never the logarithmic migration scale, to fit collision-free callouts.
    const height = Math.max(420 + bottomPadding, 55 + Math.max(0, ...values.map(band), ...labels.map(label => label.bottom), ...fragments.map(value => value.labelBottom)));
    return { height, band, labels, fragments };
  }, [ladder, analysis.fragments]);
  const { height } = geometry;
  const selected = (fragment: DigestFragment) => selectedSpan?.start === fragment.span.start && selectedSpan?.end === fragment.span.end;
  const cutter = (endpoint: DigestEndpoint) => endpoint.cleavages.length
    ? [...new Set(endpoint.cleavages.map(cut => cut.site.enzyme.name ?? t('ui:virtualDigest.unnamedEnzyme')))].join(', ')
    : t('ui:virtualDigest.' + (endpoint.kind === 'start' ? 'start' : 'end'));
  const overhang = (endpoint: DigestEndpoint) => !endpoint.cleavages.length ? t('ui:virtualDigest.naturalEnd') : [...new Set(endpoint.cleavages.map(({ site, upstream }) => {
    const top = upstream ? site.upstreamTop : site.top, bottom = upstream ? site.upstreamBottom : site.bottom;
    const key = !top || !bottom ? 'unknown' : top.position === bottom.position ? 'blunt'
      : (upstream ? site.upstreamTopBeforeBottom : site.topBeforeBottom) ? 'fivePrime' : 'threePrime';
    return t('enzymeDisplay.' + key);
  }))].join(', ');
  const label = (fragment: DigestFragment) => t('ui:virtualDigest.fragment', { left: cutter(fragment.left), right: cutter(fragment.right), length: fragment.length });
  const copyGel = async () => {
    if (!gel.current) return;
    setCopy({ pending: true });
    try { await props.onCopyGel(gel.current); setCopy({ pending: false, done: true }); }
    catch (error) { setCopy({ pending: false, error }); }
  };
  const rows = [...analysis.fragments].sort((a, b) => ((sort.key === 'length' ? a.length - b.length : a.span.start - b.span.start) * (sort.descending ? -1 : 1)));
  return <Stack spacing={1.5} sx={{ p: 1.5, flex: 1, minWidth: 0, minHeight: 0, overflow: 'auto' }}>
    {props.enzymeFilter}
    <FormControlLabel control={<Checkbox checked={props.partial} disabled={analysis.partialDisabled} onChange={event => props.onPartialChange(event.target.checked)} />} label={t('showPartialDigests')} />
    {!analysis.disabledReason && analysis.cutCount === 0 && <Alert severity="info">{t('ui:virtualDigest.noCuts')}</Alert>}
    {analysis.disabledReason && <Alert severity="warning">{analysis.disabledReason === 'unknownCuts' ? t('unknownCutsCannotDigest', { names: analysis.unavailableEnzymes.join(', ') }) : t('digestTooManyCuts', { max: analysis.limits.cuts })}</Alert>}
    {!analysis.disabledReason && analysis.partialDisabled && <Typography variant="body2">{t('partialDigestDisabled', { max: analysis.limits.partial })}</Typography>}
    <Tabs value={tab} onChange={(_, value: string) => setTab(value)}><Tab value="gel" label={t('virtualDigest')} /><Tab value="table" label={t('digestInfo')} /></Tabs>
    {tab === 'gel' ? <>
      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
        <TextField select size="small" label={t('ladder')} SelectProps={{ inputProps: { 'aria-label': t('ladder') } }} value={ladder?.value ?? ''} sx={{ minWidth: 260 }} onChange={event => props.onLadderChange(event.target.value)}>{ladders.map(value => <MenuItem key={value.value} value={value.value}>{value.label}</MenuItem>)}</TextField>
        <Button onClick={props.onAddLadder}>{t('addLadder')}</Button>
        {props.customLadder && <Button color="error" onClick={props.onDeleteLadder}>{t('ui:virtualDigest.deleteLadder')}</Button>}
        <Button data-testid="copy-digest-gel" disabled={copy.pending} onClick={copyGel}>{t('ui:virtualDigest.copyGel')}</Button>
        {copy.done && <Typography role="status">{t('imageCopiedToClipboard')}</Typography>}
      </Stack>
      {copy.error != null && <Alert severity="error">{errorDisplayMessage(copy.error)}</Alert>}
      <Box ref={gel} role="group" aria-label={t('virtualDigest')} sx={{ height, flexShrink: 0, width: 460, minWidth: 460, position: 'relative', background: '#000', color: '#fff', display: 'flex', overflow: 'hidden' }}>
        <Typography sx={{ position: 'absolute', top: 8, left: 102, color: 'inherit' }}>{t('ladderLabel')}</Typography>
        <Typography sx={{ position: 'absolute', top: 8, left: 218, color: 'inherit' }}>{t('laneNumber', { number: 1 })}</Typography>
        <svg width="102" height={height} style={{ position: 'absolute', left: 0, top: 0 }} aria-hidden="true">{geometry.labels.map((label, index) => <path key={index} d={'M 96 ' + (height - label.bottom) + ' L 100 ' + (height - label.band)} fill="none" stroke="#888" />)}</svg>
        {geometry.labels.map((label, index) => <React.Fragment key={index}>
          <Typography sx={{ position: 'absolute', bottom: label.bottom - 10, left: 6, width: 88, lineHeight: '20px', fontSize: 16, textAlign: 'right', color: 'inherit' }}>{t('ui:virtualDigest.bp', { length: label.size })}</Typography>
          <Box sx={{ position: 'absolute', bottom: label.band, left: 102, height: 2, width: 74, background: '#fff' }} />
        </React.Fragment>)}
        <svg width="460" height={height} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }} aria-hidden="true">
          {geometry.fragments.map(({ fragment, center, labelBottom, left, width }) => <path key={fragment.id} d={'M ' + (left + width / 2) + ' ' + (height - center) + ' L 310 ' + (height - center) + ' L 328 ' + (height - labelBottom)} fill="none" stroke={hovered === fragment.id || selected(fragment) ? '#fff' : '#666'} />)}
        </svg>
        {geometry.fragments.map(({ fragment, center, bottom, top, left, width, labelBottom }) => {
          const active = hovered === fragment.id || selected(fragment);
          const action = {
            'aria-label': label(fragment), 'aria-pressed': selected(fragment),
            onClick: () => props.onSelectFragment(fragment), onMouseEnter: () => setHovered(fragment.id), onMouseLeave: () => setHovered(null),
            onContextMenu: (event: React.MouseEvent) => { props.onSelectFragment(fragment); props.onFragmentContextMenu?.(fragment, event); },
          };
          return <React.Fragment key={fragment.id}>
            <ButtonBase {...action} tabIndex={-1} data-testid={'digest-band-' + fragment.id} sx={{ position: 'absolute', left, width, height: top - bottom, bottom, overflow: 'hidden' }}>
              <Box sx={{ position: 'absolute', bottom: center - bottom - 1, left: 0, width: '100%', height: active ? 3 : 2, background: '#fff' }} />
            </ButtonBase>
            <Tooltip title={label(fragment)} placement="right"><ButtonBase {...action} data-testid={'digest-label-' + fragment.id}
              sx={{ position: 'absolute', left: 330, width: 122, height: 24, bottom: labelBottom - 12, justifyContent: 'flex-start', fontSize: 16, lineHeight: '20px', color: 'inherit', '&.Mui-focusVisible, &[aria-pressed=true]': { outline: '2px solid', outlineColor: 'primary.main' } }}>
              {t('ui:virtualDigest.bp', { length: fragment.length })}
            </ButtonBase></Tooltip>
          </React.Fragment>;
        })}
      </Box>
    </> : <DataTable aria-label={t('digestInfo')}><TableHead><TableRow>{['start', 'end', 'length', 'leftCutter', 'leftOverhang', 'rightCutter', 'rightOverhang'].map(key => <TableCell key={key}>{key === 'start' || key === 'length' ? <TableSortLabel active={sort.key === key} direction={sort.descending ? 'desc' : 'asc'} onClick={() => setSort({ key, descending: sort.key === key && !sort.descending })}>{t(key)}</TableSortLabel> : t(key)}</TableCell>)}</TableRow></TableHead><TableBody>
      {rows.map(fragment => { const range = toDisplay(fragment.span, context); return <TableRow key={fragment.id} hover selected={selected(fragment)} tabIndex={0} aria-selected={selected(fragment)} onClick={() => props.onSelectFragment(fragment)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); props.onSelectFragment(fragment); } }} onContextMenu={event => { props.onSelectFragment(fragment); props.onFragmentContextMenu?.(fragment, event); }} sx={{ cursor: 'pointer' }}><TableCell>{range.start}</TableCell><TableCell>{range.end}</TableCell><TableCell>{fragment.length}</TableCell><TableCell>{cutter(fragment.left)}</TableCell><TableCell>{overhang(fragment.left)}</TableCell><TableCell>{cutter(fragment.right)}</TableCell><TableCell>{overhang(fragment.right)}</TableCell></TableRow>; })}
      {!rows.length && <TableRow><TableCell colSpan={7}>{t('ui:virtualDigest.noFragments')}</TableCell></TableRow>}
    </TableBody></DataTable>}
  </Stack>;
}
