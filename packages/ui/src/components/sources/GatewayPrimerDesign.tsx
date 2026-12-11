import { useTaskParameter } from './sourceParameters';
import { sourceNumberFieldSx } from './sourceFieldStyles';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { fromDisplay, toDisplay, validateSpan } from '@molbench/protocol/coordinates';
import React from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import ButtonWithDisabledReason from '../form/ButtonWithDisabledReason';
import { useTemplateSelectionReason } from './useTemplateSelectionReason';
import LoadingState from '../LoadingState';
import { Alert, Button, InputAdornment, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useWorkbenchView } from '../WorkbenchViewContext';
import type { WorkbenchView } from '../WorkbenchViewContext';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { GatewaySitesResponse } from '@molbench/protocol/schema';
import { gatewayTaskTemplate, primerTaskCommand } from './primerTaskRequest';

type MaterialTemplate = ReturnType<typeof gatewayTaskTemplate>;
type Selection = ReturnType<WorkbenchView['getEditorSelection']>;
type SelectedLocation = NonNullable<NonNullable<Selection>['location']>;
type TaskState = { cloning: Pick<ProjectSnapshotData, 'sources' | 'sequences'> };
type SiteMatch = GatewaySitesResponse['sites'][number];

// Material display name prefers the molecule content over the Draft Source envelope.
function sequenceLabel(sequence: { id?: number; name?: unknown; molecular_content?: { name?: string } | null }) {
  const name = typeof sequence.name === 'string' && sequence.name !== '' ? sequence.name : sequence.molecular_content?.name;
  return `${sequence.id ?? '?'} - ${name || `DNA #${sequence.id ?? '?'}`}`;
}

function siteNumber(site: SiteMatch): number {
  return Number(site.name.replace('attP', ''));
}

function donorAttSites(sites: SiteMatch[]): SiteMatch[] {
  return sites.filter(site => /^attP[1-5]$/.test(site.name)).sort((left, right) => siteNumber(left) - siteNumber(right));
}

function serializeSiteLocation(location: SiteMatch['location']): string {
  return location.parts.map(part => `${part.span?.start ?? 0}-${part.span?.end ?? 0}:${part.strand ?? 1}`).join(',');
}

function InsertSelectionButton({ sequenceId, pending, onUse }: { sequenceId: number; pending: boolean; onUse(location: SelectedLocation): void }) {
  const { t } = useTranslation('ui');
  const { getEditorSelection } = useWorkbenchView();
  const reason = useTemplateSelectionReason(sequenceId, false);
  return <ButtonWithDisabledReason disabled={pending} disabledReason={reason} onClick={() => {
    const selection = getEditorSelection();
    if (selection && selection.sequenceId === sequenceId && selection.location?.parts.length) onUse(selection.location);
  }}>{t('ui:use_selection_in_template_diagram')}</ButtonWithDisabledReason>;
}

type AttSite = 'attB1' | 'attB2' | 'attB3' | 'attB4' | 'attB5';

interface Props {
  inputIds: readonly number[];
  greedy: boolean | undefined;
  reactionType: unknown;
}

export default function GatewayPrimerDesign({ inputIds, greedy }: Props) {
  const { t } = useTranslation('ui');
  const { designTaskPrimers, openTaskTemplate, findGatewaySites } = useWorkbenchView();
  const strategy = useSelector(({ cloning }: TaskState) => ({ sources: cloning.sources, sequences: cloning.sequences }), shallowEqual);
  const candidateMaterials = strategy.sequences.filter(sequence => sequence.type !== 'TemplateSequence');
  const insertIdFromInputs = inputIds.find(id => candidateMaterials.some(sequence => sequence.id === id)) ?? null;
  const [insertId, setInsertId] = useTaskParameter<number | null>('insertId', insertIdFromInputs);
  const donorIdFromInputs = inputIds.find(id => id !== insertId && candidateMaterials.some(sequence => sequence.id === id)) ?? null;
  const [donorId, setDonorId] = useTaskParameter<number | null>('donorId', donorIdFromInputs);
  const [tm, setTm] = useTaskParameter<number | string>('tm', 60);
  const [annealing, setAnnealing] = useTaskParameter<number | string>('annealing', 15);
  const [fillerBases, setFillerBases] = useTaskParameter('fillerBases', 'GGGG');
  const [spacerLeft, setSpacerLeft] = useTaskParameter('spacerLeft', '');
  const [spacerRight, setSpacerRight] = useTaskParameter('spacerRight', '');
  const [direction, setDirection] = useTaskParameter<1 | -1>('direction', 1);
  // Selected donor site is remembered by stable physical instance key, not by site name alone.
  const [leftSiteKey, setLeftSiteKey] = useTaskParameter<string>('leftSiteKey', '');
  const [rightSiteKey, setRightSiteKey] = useTaskParameter<string>('rightSiteKey', '');
  const [siteLookup, setSiteLookup] = React.useState<{ key: string; sites: SiteMatch[] | null; error: string } | null>(null);
  const [retryCount, setRetryCount] = React.useState(0);
  const [loadingSites, setLoadingSites] = React.useState(false);
  const [error, setError] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [roiInputs, setRoiInputs] = React.useState<{ start: number | string; end: number | string } | null>(null);
  const [selectedLocation, setSelectedLocation] = React.useState<SelectedLocation | null>(null);
  const insertTemplate = React.useMemo<{ result?: MaterialTemplate; error?: string }>(() => {
    if (insertId === null) return {};
    try { return { result: gatewayTaskTemplate({ sources: strategy.sources, sequences: strategy.sequences }, insertId) }; }
    catch (cause) { return { error: errorDisplayMessage(cause) }; }
  }, [insertId, strategy]);

  const currentRequestKey = donorId === null ? null : `${donorId}:${Boolean(greedy)}`;

  // Latest lookup token guards against out-of-order responses from stale donors.
  const lookupToken = React.useRef<symbol | null>(null);
  React.useEffect(() => {
    const token = Symbol();
    lookupToken.current = token;
    if (donorId === null || currentRequestKey === null) {
      setSiteLookup(null);
      setLoadingSites(false);
      return;
    }
    setLoadingSites(true);
    findGatewaySites({ sequenceId: donorId, greedy: !!greedy }).then(result => {
      if (lookupToken.current !== token) return;
      setSiteLookup({ key: currentRequestKey, sites: result.sites, error: '' });
    }).catch(cause => {
      if (lookupToken.current !== token) return;
      setSiteLookup({ key: currentRequestKey, sites: null, error: errorDisplayMessage(cause) });
    }).finally(() => {
      if (lookupToken.current === token) setLoadingSites(false);
    });
  }, [donorId, greedy, currentRequestKey, retryCount, findGatewaySites]);

  // A donor switch invalidates any previously chosen donor sites, while initial mount preserves restored draft values.
  const prevDonorIdRef = React.useRef(donorId);
  React.useEffect(() => {
    if (prevDonorIdRef.current === donorId) return;
    prevDonorIdRef.current = donorId;
    setLeftSiteKey('');
    setRightSiteKey('');
  }, [donorId, setLeftSiteKey, setRightSiteKey]);

  const hasCurrentResult = currentRequestKey !== null && siteLookup?.key === currentRequestKey;
  const sitesLoading = donorId !== null && (loadingSites || !hasCurrentResult);
  const sitesError = hasCurrentResult ? siteLookup.error : '';
  const sites = hasCurrentResult ? siteLookup.sites : null;

  const attSiteEntries = React.useMemo(() => {
    const sorted = sites ? donorAttSites(sites) : [];
    const seen = new Set<string>();
    const unique: { key: string; site: SiteMatch }[] = [];
    for (const site of sorted) {
      const key = `${site.name}:${serializeSiteLocation(site.location)}:${site.strand === -1 ? -1 : 1}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push({ key, site });
    }
    return unique;
  }, [sites]);
  const effectiveLeftEntry = attSiteEntries.find(entry => entry.key === leftSiteKey) ?? attSiteEntries[0] ?? null;
  const effectiveRightEntry = attSiteEntries.find(entry => entry.key === rightSiteKey) ?? attSiteEntries[1] ?? null;
  const effectiveLeftSite = effectiveLeftEntry?.site ?? null;
  const effectiveRightSite = effectiveRightEntry?.site ?? null;
  const sameSiteSelected = Boolean(effectiveLeftEntry && effectiveRightEntry && effectiveLeftEntry.key === effectiveRightEntry.key);

  const insertItem = insertTemplate.result;
  const roiDisplay = (item: MaterialTemplate) => {
    if (roiInputs) return roiInputs;
    const spans = selectedLocation?.parts.flatMap(part => part.span ? [part.span] : []) ?? [];
    const sourceSpans = spans.length ? spans : [item.span];
    const first = sourceSpans[0], last = sourceSpans.at(-1);
    if (!first || !last) return { start: 0, end: 0 };
    return { start: toDisplay(validateSpan(first, item), item).start, end: toDisplay(validateSpan(last, item), item).end };
  };
  const editRoi = (field: 'start' | 'end', value: string) => setRoiInputs(previous => ({ ...(previous ?? roiDisplay(insertItem as MaterialTemplate)), [field]: value }));
  const applyTemplateSelection = (location: SelectedLocation) => {
    setSelectedLocation(location);
    setRoiInputs(null);
  };
  const siteLabel = (site: SiteMatch) => {
    const span = site.location.parts[0]?.span;
    const strand = site.strand === -1 ? '-' : '+';
    return `${site.name} ${t('ui:gateway_site_label_range', { start: String(span ? span.start + 1 : 0), end: String(span ? span.end : 0) })} (${strand})`;
  };
  const attBNumber = (site: SiteMatch | null): AttSite | null => site === null ? null : site.name.replace('attP', 'attB') as AttSite;

  const generate = async () => {
    setError('');
    if (!insertItem || !effectiveLeftSite || !effectiveRightSite) {
      if (!insertItem) setError(t('ui:gateway_sequence_pending'));
      else setError(t('ui:gateway_primer_sites_required'));
      return;
    }
    if (sameSiteSelected) {
      setError(t('ui:gateway_distinct_sites_required'));
      return;
    }
    setPending(true);
    try {
      let template: MaterialTemplate & { strand: 1 | -1; location?: SelectedLocation };
      if (roiInputs) {
        template = {
          ...insertItem,
          strand: direction,
          location: undefined,
          span: validateSpan(fromDisplay({ start: Number(roiInputs.start), end: Number(roiInputs.end) }, insertItem), insertItem),
        };
      } else if (selectedLocation) {
        const singleSpan = selectedLocation.parts.length === 1 ? selectedLocation.parts[0]?.span : undefined;
        template = singleSpan
          ? { ...insertItem, strand: direction, location: undefined, span: validateSpan(singleSpan, insertItem) }
          : { ...insertItem, strand: direction, span: undefined, location: selectedLocation };
      } else {
        template = { ...insertItem, strand: direction };
      }
      await designTaskPrimers(primerTaskCommand({
        templates: [template], method: 'gateway_bp', tm, annealing,
        spacers: [spacerLeft, spacerRight],
        gateway: {
          left_site: attBNumber(effectiveLeftSite) as AttSite,
          right_site: attBNumber(effectiveRightSite) as AttSite,
          left_strand: effectiveLeftSite.strand === -1 ? -1 : 1,
          right_strand: effectiveRightSite.strand === -1 ? -1 : 1,
          filler_bases: fillerBases,
        },
      }));
    } catch (cause) { setError(errorDisplayMessage(cause)); }
    finally { setPending(false); }
  };
  return <details className="gateway-primer-design"><summary data-testid="gateway-primer-design-toggle">{t('ui:generate_gateway_bp_primers_optional')}</summary>
    <Stack spacing={1.5} useFlexGap sx={{ py: 1 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} useFlexGap>
        <TextField select size="small" sx={{ minWidth: 220 }} label={t('ui:gateway_insert_template')} value={insertId ?? ''} disabled={pending} onChange={event => { const next = event.target.value === '' ? null : Number(event.target.value); setInsertId(next); setRoiInputs(null); setSelectedLocation(null); }}>
          {candidateMaterials.map(sequence => <MenuItem key={sequence.id} value={sequence.id}>{sequenceLabel(sequence)}</MenuItem>)}
        </TextField>
        <TextField select size="small" sx={{ minWidth: 220 }} label={t('ui:gateway_donor_template')} value={donorId ?? ''} disabled={pending} onChange={event => setDonorId(event.target.value === '' ? null : Number(event.target.value))}>
          {candidateMaterials.map(sequence => <MenuItem key={sequence.id} value={sequence.id}>{sequenceLabel(sequence)}</MenuItem>)}
        </TextField>
      </Stack>
      {insertTemplate.error && <Alert severity="error">{insertTemplate.error}</Alert>}
      {insertId !== null && insertItem && <>
        <Button disabled={pending} onClick={() => { openTaskTemplate(insertId).catch(cause => setError(cause.message)); }}>{t('ui:view_template_and_select_roi')}</Button>
        <Stack direction="row" spacing={1} useFlexGap>
          <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:template_roi_start', { number: 1 })} value={roiDisplay(insertItem).start} disabled={pending} onChange={event => editRoi('start', event.target.value)} />
          <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:template_roi_end', { number: 1 })} value={roiDisplay(insertItem).end} disabled={pending} onChange={event => editRoi('end', event.target.value)} />
          <InsertSelectionButton sequenceId={insertId} pending={pending} onUse={applyTemplateSelection} />
        </Stack>
        <TextField select size="small" sx={{ minWidth: 220 }} label={t('ui:gateway_insert_direction')} value={direction} disabled={pending} onChange={event => setDirection(Number(event.target.value) as 1 | -1)}>
          <MenuItem value={1}>{t('ui:forward')}</MenuItem>
          <MenuItem value={-1}>{t('ui:reverse_complement')}</MenuItem>
        </TextField>
      </>}
      {sitesLoading && <LoadingState variant="inline" label={t('ui:gateway_finding_att_sites')} />}
      {!sitesLoading && sitesError && <Alert severity="error" action={<Button size="small" onClick={() => setRetryCount(count => count + 1)}>{t('ui:retry')}</Button>}>{sitesError}</Alert>}
      {!sitesLoading && !sitesError && donorId !== null && attSiteEntries.length < 2 && <Alert severity="info">{t('ui:gateway_insufficient_att_sites')}</Alert>}
      {!sitesLoading && !sitesError && donorId !== null && attSiteEntries.length >= 2 && <>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} useFlexGap>
          <TextField select size="small" sx={{ minWidth: 240 }} label={t('ui:gateway_left_donor_site')} value={effectiveLeftEntry?.key ?? ''} disabled={pending} onChange={event => setLeftSiteKey(event.target.value)}>
            {attSiteEntries.map(({ key, site }) => <MenuItem key={key} value={key}>{siteLabel(site)}</MenuItem>)}
          </TextField>
          <TextField select size="small" sx={{ minWidth: 240 }} label={t('ui:gateway_right_donor_site')} value={effectiveRightEntry?.key ?? ''} disabled={pending} onChange={event => setRightSiteKey(event.target.value)}>
            {attSiteEntries.map(({ key, site }) => <MenuItem key={key} value={key}>{siteLabel(site)}</MenuItem>)}
          </TextField>
        </Stack>
        {sameSiteSelected && <Alert severity="warning">{t('ui:gateway_distinct_sites_required')}</Alert>}
        {effectiveLeftSite && effectiveRightSite && <Typography variant="body2">
          {t('ui:gateway_attB_equivalent', { site: attBNumber(effectiveLeftSite) })} · {t('ui:gateway_attB_equivalent', { site: attBNumber(effectiveRightSite) })}
        </Typography>}
      </>}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} useFlexGap>
        <TextField size="small" sx={{ maxWidth: 140 }} label={t('ui:gateway_filler_bases')} value={fillerBases} disabled={pending} onChange={event => setFillerBases(event.target.value)} InputProps={{ endAdornment: <InputAdornment position="end">bp</InputAdornment> }} />
        <TextField size="small" sx={{ maxWidth: 120 }} label={t('ui:gateway_left_spacer')} value={spacerLeft} disabled={pending} onChange={event => setSpacerLeft(event.target.value)} InputProps={{ endAdornment: <InputAdornment position="end">bp</InputAdornment> }} />
        <TextField size="small" sx={{ maxWidth: 120 }} label={t('ui:gateway_right_spacer')} value={spacerRight} disabled={pending} onChange={event => setSpacerRight(event.target.value)} InputProps={{ endAdornment: <InputAdornment position="end">bp</InputAdornment> }} />
        <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:target_annealing_tm_c')} value={tm} disabled={pending} onChange={event => setTm(event.target.value)} />
        <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:minimum_generated_annealing_length_bp')} value={annealing} disabled={pending} onChange={event => setAnnealing(event.target.value)} />
      </Stack>
      <Button disabled={pending || sitesLoading || Boolean(sitesError) || !insertItem || attSiteEntries.length < 2 || sameSiteSelected} onClick={generate}>{pending ? t('ui:generating_candidates') : t('ui:generate_gateway_bp_primer_candidates')}</Button>
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  </details>;
}
