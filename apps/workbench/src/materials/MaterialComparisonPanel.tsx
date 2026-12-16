import { t, useTranslation } from '@molbench/i18n';
import { analysisInputKey } from '@molbench/utils/annotatedSequence';
import { businessErrorData } from '@molbench/protocol/errors';
import { errorDisplayMessage } from '@molbench/i18n';
import React from 'react';
import { fromDisplay, toDisplay, validateSpan } from '@molbench/protocol/coordinates';
import useLatestCallback from '@molbench/ui/hooks/useLatestCallback';
import { Alert, Box, Button, FormControl, InputLabel, MenuItem, Select, Stack, TextField, Typography, useMediaQuery } from '@mui/material';
import useBackendRoute from '@molbench/ui/hooks/useBackendRoute';
import useHttpClient from '@molbench/ui/hooks/useHttpClient';
import { compareMaterials, compareMaterialCds, comparisonCdsOptions, comparisonLocation, comparisonAaWindow } from '@molbench/core/materialComparison';
import ToolPanel from '@molbench/ui/components/ToolPanel';
import MaterialComparisonViewer from './MaterialComparisonViewer.tsx';

const kindNames = (): Record<string, string> => ({ dna: t('collab:documentSessions.independentDna'), material: t('collab:shared.readOnlyMaterial'), node: t('collab:materialComparison.source.node'), version: t('collab:materialComparison.source.version'), draft: t('collab:materialComparison.source.draft'), parent: t('collab:materialComparison.source.parent') });
const differenceNames = (): Record<string, string> => ({ insertion: t('collab:materialComparison.difference.insertion'), deletion: t('collab:materialComparison.difference.deletion'), substitution: t('collab:materialComparison.difference.substitution'), ambiguous: t('collab:materialComparison.difference.ambiguous') });
type Comparison = Awaited<ReturnType<typeof compareMaterials>>;
type CdsComparison = Awaited<ReturnType<typeof compareMaterialCds>>;
type Source = Parameters<typeof comparisonCdsOptions>[0] & { key: string; kind?: string };
type Side = Parameters<typeof comparisonLocation>[1];
type Group = Comparison['differenceGroups'][number];
type Props = { titleProvidedBy?: string; sources?: Source[]; sourcePrefixes?: ReadonlyMap<string, string>; initialLeftKey?: string; initialRightKey?: string;
  onBackToSearch?: () => void;
  onLocate?: (location: NonNullable<ReturnType<typeof comparisonLocation>>) => unknown;
  onClose?: () => void; };
const rangeLabel = (location: Group['leftLocation'] | undefined, data: Source['sequenceData']) => location?.parts.length ? location.parts.map(part => { const display = toDisplay(part.span ?? part.boundary, { length: data.sequence.length, circular: !!data.circular }); return part.boundary ? String(display.position) : `${display.start}–${display.end}`; }).join(', ') : location === null ? t('collab:materialComparison.mappingUnknown') : t('collab:materialComparison.baseGap');
const sourceRangeLabel = (source: Comparison['left']) => {
  const range = toDisplay(source.span, { length: source.sequenceData.sequence.length, circular: !!source.sequenceData.circular });
  return `${range.start}–${range.end}`;
};
const mappingLabel = (mappings: Comparison['leftMappings'], source: Comparison['left']) => mappings.length === 1
  ? t('collab:materialComparison.mapping', { v1: source.strand * mappings[0].strand === 1 ? t('collab:materialComparison.forwardOriginal') : t('collab:materialComparison.reverseOriginal'), v2: mappings[0].rotation })
  : mappings.length ? t('collab:materialComparison.multipleMappings', { v1: mappings.length }) : t('collab:materialComparison.fullMappingUnknown');

/** Owns ephemeral comparison only. The host owns navigation and draft gates. */
export default function MaterialComparisonPanel({ titleProvidedBy, sources = [], sourcePrefixes, initialLeftKey, initialRightKey, onBackToSearch, onLocate, onClose }: Props) {
  useTranslation('collab');
  const backendRoute = useBackendRoute(), httpClient = useHttpClient();
  const [leftKey, setLeftKey] = React.useState(initialLeftKey ?? '');
  const [rightKey, setRightKey] = React.useState(initialRightKey ?? '');
  const [ranges, setRanges] = React.useState({ left: { mode: 'full', start: '', end: '' }, right: { mode: 'full', start: '', end: '' } });
  const [strands, setStrands] = React.useState({ left: 1, right: 1 });
  const [result, setResult] = React.useState<Comparison | null>(null), [cdsResult, setCdsResult] = React.useState<CdsComparison | null>(null);
  const [leftCds, setLeftCds] = React.useState(''), [rightCds, setRightCds] = React.useState('');
  const [pending, setPending] = React.useState(false), [error, setError] = React.useState<ReturnType<typeof businessErrorData> | string>('');
  const [selectedColumn, setSelectedColumn] = React.useState<number | null>(null), [selectedGroup, setSelectedGroup] = React.useState<Group | null>(null);
  const [selectedComparison, setSelectedComparison] = React.useState<Comparison | CdsComparison | null>(null);
  const generation = React.useRef(0);
  const resultHeading = React.useRef<HTMLHeadingElement>(null);
  const cdsResultHeading = React.useRef<HTMLHeadingElement>(null);
  // Reveal each newly completed comparison once, not on unrelated renders or user scrolling.
  React.useLayoutEffect(() => {
    if (result) resultHeading.current?.scrollIntoView?.({ block: 'start', inline: 'nearest' });
  }, [result]);
  React.useLayoutEffect(() => {
    if (cdsResult) cdsResultHeading.current?.scrollIntoView?.({ block: 'start', inline: 'nearest' });
  }, [cdsResult]);
  const sourceBasis = analysisInputKey(sources);
  const left = sources.find(s => s.key === leftKey), right = sources.find(s => s.key === rightKey);
  const leftOptions = left ? comparisonCdsOptions(left) : [], rightOptions = right ? comparisonCdsOptions(right) : [];
  // Source content/selection changes invalidate work, not an equivalent sources array identity.
  const resetComparison = useLatestCallback(() => {
    generation.current++;
    setResult(null); setCdsResult(null); setSelectedGroup(null); setSelectedColumn(null); setPending(false); setError('');
    if (!sources.some(s => s.key === leftKey)) setLeftKey('');
    if (!sources.some(s => s.key === rightKey)) setRightKey('');
    const requestGeneration = generation;
    return () => { requestGeneration.current++; };
  });
  React.useEffect(() => resetComparison(), [sourceBasis, leftKey, rightKey, ranges, strands, resetComparison]);
  React.useEffect(() => { setCdsResult(null); setLeftCds(''); setRightCds(''); }, [sourceBasis, leftKey, rightKey]);
  const align: Parameters<typeof compareMaterials>[0]['align'] = async request => (await httpClient.post<Awaited<ReturnType<Parameters<typeof compareMaterials>[0]['align']>>>(backendRoute('align_sanger'), request)).data;
  const input = (side: Side) => {
    const source = side === 'left' ? left : right, range = ranges[side];
    if (!source) throw new Error(t('collab:materialComparison.selectMaterials'));
    const context = { length: source.sequenceData.sequence.length, circular: !!source.sequenceData.circular };
    const value = { ...source, strand: strands[side] };
    if (range.mode === 'full') delete value.span;
    else value.span = validateSpan(fromDisplay({ start: Number(range.start), end: Number(range.end) }, context), context);
    return value;
  };
  const run = async (cds = false) => {
    const token = ++generation.current;
    setPending(true); setError(''); setSelectedGroup(null); setSelectedColumn(null);
    if (cds) setCdsResult(null); else { setResult(null); setCdsResult(null); }
    try {
      if (cds) {
        const a = leftOptions.find(o => o.key === leftCds), b = rightOptions.find(o => o.key === rightCds);
        if (!left || !right || !a || !b) throw new Error(t('collab:materialComparison.selectMaterials'));
        const comparison = await compareMaterialCds({ left, right, leftFeature: a.feature, rightFeature: b.feature, align });
        if (generation.current === token) setCdsResult(comparison);
      } else {
        const comparison = await compareMaterials({ left: input('left'), right: input('right'), align });
        if (generation.current === token) setResult(comparison);
      }
    } catch (e) { if (generation.current === token) setError(businessErrorData(e)); }
    finally { if (generation.current === token) setPending(false); }
  };
  const navigate = async (comparison: Comparison, side: Side, group: Group) => {
    const location = comparisonLocation(comparison, side, group);
    if (!location || !onLocate) return;
    try { await onLocate(location); }
    catch (e) { setError(businessErrorData(e)); }
  };
  const chooseGroup = (group: Group, comparison: Comparison) => { setSelectedColumn(group.span.start); setSelectedGroup(group); setSelectedComparison(comparison); };
  const sourceControls = (side: Side, key: string, setKey: React.Dispatch<React.SetStateAction<string>>) => <Box sx={{ minWidth: 0, display: 'grid', gridRow: 'span 3', gridTemplateRows: 'subgrid', rowGap: 0 }}>
    <FormControl fullWidth size="small"><InputLabel id={`${side}-comparison-label`}>{side === 'left' ? t('collab:materialComparison.leftMaterial') : t('collab:materialComparison.rightMaterial')}</InputLabel>
      <Select displayEmpty renderValue={key ? undefined : () => t('collab:materialComparison.select')} autoFocus={side === 'left' && !key} sx={{ '& .MuiSelect-select': { whiteSpace: 'normal', overflowWrap: 'anywhere', height: 'auto' } }}
        labelId={`${side}-comparison-label`} label={side === 'left' ? t('collab:materialComparison.leftMaterial') : t('collab:materialComparison.rightMaterial')} value={key} onChange={e => setKey(e.target.value)} disabled={pending}>
        {sources.map(s => <MenuItem key={s.key} value={s.key} sx={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{sourcePrefixes?.get(s.key)}{s.label || s.sequenceData.name || s.key} · {kindNames()[s.kind || ''] || s.kind || 'DNA'} ({s.sequenceData.sequence.length}&nbsp;bp)</MenuItem>)}
      </Select></FormControl>
    <Stack direction="row" flexWrap="wrap" gap={0.5} sx={{ mt: 1 }}>
      <TextField select size="small" label={t('collab:materialComparison.range', { v1: side === 'left' ? t('collab:materialComparison.left') : t('collab:materialComparison.right') })} value={ranges[side].mode} disabled={pending} onChange={e => setRanges(r => ({ ...r, [side]: { ...r[side], mode: e.target.value } }))} sx={{ flex: '1 1 120px', minWidth: 0, '& .MuiSelect-select': { whiteSpace: 'normal', overflowWrap: 'anywhere', height: 'auto' } }}>
        <MenuItem value="full">{t('collab:materialComparison.fullDna')}</MenuItem><MenuItem value="range">{t('collab:materialComparison.specifiedRange')}</MenuItem></TextField>
      <TextField select size="small" label={t('collab:materialComparison.direction', { v1: side === 'left' ? t('collab:materialComparison.left') : t('collab:materialComparison.right') })} value={strands[side]} disabled={pending} onChange={e => setStrands(s => ({ ...s, [side]: Number(e.target.value) }))} sx={{ flex: '1 1 120px', minWidth: 0, '& .MuiSelect-select': { whiteSpace: 'normal', overflowWrap: 'anywhere', height: 'auto' } }}>
        <MenuItem value={1}>{t('collab:shared.forward5to3')}</MenuItem><MenuItem value={-1}>{t('collab:shared.reverseComplement5to3')}</MenuItem></TextField>
    </Stack>
    {ranges[side].mode === 'range' && <Stack direction="row" gap={0.5} sx={{ mt: 1 }}>{(['start', 'end'] satisfies ('start' | 'end')[]).map(field => <TextField key={field} size="small" type="number" label={t('collab:materialComparison.coordinate', { v1: side === 'left' ? t('collab:materialComparison.left') : t('collab:materialComparison.right'), v2: field === 'start' ? t('collab:materialComparison.start') : t('collab:materialComparison.end') })} value={ranges[side][field]} disabled={pending}
      onChange={e => setRanges(r => ({ ...r, [side]: { ...r[side], [field]: e.target.value } }))} />)}</Stack>}
  </Box>;
  const differenceList = (comparison: Comparison) => <Box sx={{ maxHeight: 190, overflow: 'auto', mt: 1 }}>
    {comparison.differenceGroups.length === 0 ? <Alert severity="info">{t('collab:materialComparison.noDifferences', { v1: comparison.equivalent ? t('collab:materialComparison.equivalentRotation') : '' })}</Alert>
      : comparison.differenceGroups.map(group => <Box key={group.span.start} sx={{ borderBottom: 1, borderColor: 'divider', py: 0.5 }}>
        <Button size="small" onClick={() => chooseGroup(group, comparison)}>{t('collab:materialComparison.columns', { v1: toDisplay(group.span, { length: comparison.alignment[0].length, circular: false }).start, v2: toDisplay(group.span, { length: comparison.alignment[0].length, circular: false }).end, v3: differenceNames()[group.kind] })}</Button>
        <Typography variant="body2">{t('collab:materialComparison.originalCoordinates', { v1: rangeLabel(group.leftLocation, comparison.left.sequenceData), v2: rangeLabel(group.rightLocation, comparison.right.sequenceData) })}</Typography>
        <Stack direction="row" gap={0.5}>{(['left', 'right'] satisfies Side[]).map(side => <Button key={side} size="small" disabled={!onLocate || !comparisonLocation(comparison, side, group)} onClick={() => navigate(comparison, side, group)}>{t('collab:materialComparison.locate', { v1: side === 'left' ? t('collab:shared.left') : t('collab:shared.right') })}</Button>)}</Stack>
        {selectedGroup === group && <Box component="pre" sx={{ m: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12 }}>{t('collab:materialComparison.bases', { v1: group.leftBases, v2: '\n', v3: group.rightBases })}</Box>}
      </Box>)}
  </Box>;
  const bottomDrawer = useMediaQuery('(max-width: 900px)');
  const actions = <>
      {onBackToSearch && <Button onClick={onBackToSearch} sx={{ mr: 'auto' }}>{t('collab:materialComparison.backToSearch')}</Button>}
      <Button variant="contained" disabled={pending || !left || !right} onClick={() => run(false)}>{pending ? t('collab:materialComparison.aligning') : t('collab:materialComparison.compare')}</Button>
    </>;
  return <ToolPanel titleProvidedBy={titleProvidedBy} title={t('collab:shared.materialComparison')} onClose={onClose} aria-label={t('collab:materialComparison.label')}
    compact="vertical" actions={!bottomDrawer && actions}>
    <Stack gap={1.5} sx={{ minWidth: 0 }}>
      <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 212px), 1fr))' }}>
        {sourceControls('left', leftKey, setLeftKey)}{sourceControls('right', rightKey, setRightKey)}
      </Box>
      {bottomDrawer && <Stack direction="row" justifyContent="flex-end" gap={1} flexWrap="wrap">{actions}</Stack>}
      <Typography variant="body2" color="text.secondary">{t('collab:materialComparison.alignmentHint')}</Typography>
      {error && <Alert severity="error">{errorDisplayMessage(error)}</Alert>}
      {result && <>
        <Typography ref={resultHeading} component="h3" variant="subtitle2" role="status">{t('collab:materialComparison.resultTitle')}</Typography>
        <Typography variant="body2">{(['left', 'right'] satisfies Side[]).map(side => <React.Fragment key={side}>{side === 'right' && <br />}{t('collab:collabPanels.projectionSummary', { side: t('collab:materialComparison.' + side + 'Prefix'), name: result[side].projected.name, scope: t(result[side].positions.length === result[side].sequenceData.sequence.length ? 'collab:inspection.fullScope' : 'collab:inspection.localScope'), range: sourceRangeLabel(result[side]), mapping: mappingLabel(result[`${side}Mappings`], result[side]) })}</React.Fragment>)}</Typography>
        {(result.mappingStatus.left !== 'unique' || result.mappingStatus.right !== 'unique') && <Alert severity="warning">{t('collab:materialComparison.ambiguousMapping')}</Alert>}
        <MaterialComparisonViewer result={result} selectedColumn={selectedComparison === result ? selectedColumn : null} />
        {differenceList(result)}
        <details><summary>{t('collab:materialComparison.limits')}</summary>{[0, 1, 2, 3].map(index => <Typography key={index} variant="body2">{t(`collab:inspection.limits.${index}`)}</Typography>)}</details>
      </>}
      {left && right && <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1 }}>
        <Typography component="h4" variant="subtitle2">{t('collab:materialComparison.cdsTitle')}</Typography>
        <Typography variant="body2">{t('collab:materialComparison.cdsHint')}</Typography>
        <Stack direction="column" gap={1} sx={{ my: 1 }}>{([['left', leftCds, setLeftCds, leftOptions], ['right', rightCds, setRightCds, rightOptions]] satisfies [Side, string, React.Dispatch<React.SetStateAction<string>>, ReturnType<typeof comparisonCdsOptions>][]).map(([side, key, setter, options]) => <TextField key={side} select fullWidth size="small" label={t('collab:materialComparison.correspondingCds', { v1: side === 'left' ? t('collab:materialComparison.left') : t('collab:materialComparison.right') })} value={key} disabled={pending} onChange={e => { setter(e.target.value); setCdsResult(null); }}>
          <MenuItem value="">{t('collab:materialComparison.select')}</MenuItem>{options.map(option => <MenuItem key={option.key} value={option.key}>{option.label}</MenuItem>)}
        </TextField>)}</Stack>
        {(!leftOptions.length || !rightOptions.length) && <Typography variant="body2" color="text.secondary">{t('collab:materialComparison.missingCds')}</Typography>}
        <Button disabled={pending || !leftCds || !rightCds} onClick={() => run(true)}>{t('collab:materialComparison.compareCds')}</Button>
        {cdsResult && <>
          <Typography ref={cdsResultHeading} component="h5" variant="subtitle2" role="status">{t('collab:materialComparison.cdsResultTitle')}</Typography>
          <Typography variant="body2">{t('collab:materialComparison.cdsSummary', { v1: cdsResult.before.translationTable, v2: cdsResult.before.codonStart, v3: cdsResult.after.translationTable, v4: cdsResult.after.codonStart, v5: 'lengthDelta' in cdsResult ? cdsResult.lengthDelta : '?' })}</Typography>
          <Alert severity={cdsResult.localPhase.status === 'local-shift' ? 'warning' : 'info'}>{t('collab:collabPanels.phaseSummary', { status: cdsResult.localPhase.status === 'not-assessed' ? t('collab:materialComparison.phaseNotAssessed') : cdsResult.localPhase.status === 'local-shift' ? t('collab:materialComparison.phaseShifted') : t('collab:materialComparison.phasePreserved'), explanation: cdsResult.localPhase.explanation })}</Alert>
          {cdsResult.localPhase.intervals.map(interval => <Typography key={interval.startColumn} variant="body2">{t('collab:materialComparison.shiftStart', { v1: interval.startColumn + 1, v2: interval.restored && 'beforeRestoreOffset' in interval ? t('collab:materialComparison.phaseRestored', { v1: interval.endColumn, v2: interval.beforeRestoreOffset, v3: interval.afterRestoreOffset }) : t('collab:materialComparison.phaseUnrestored') })}</Typography>)}
          <Typography variant="body2">{t('collab:materialComparison.internalStops', { v1: JSON.stringify(cdsResult.before.internalStopPositions), v2: JSON.stringify(cdsResult.after.internalStopPositions) })}</Typography>
          <Typography variant="body2">{t('collab:materialComparison.aaHint')}</Typography>
          {selectedComparison === cdsResult && selectedGroup && (['left', 'right'] satisfies Side[]).map(side => { const local = comparisonAaWindow(cdsResult, side, selectedGroup); return local && <Typography key={side} variant="body2">{t('collab:materialComparison.nearbyAa', { v1: side === 'left' ? t('collab:materialComparison.left') : t('collab:materialComparison.right'), v2: local.startAa, v3: local.endAa, v4: local.aminoAcids })}</Typography>; })}
          <Box component="pre" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 170, overflow: 'auto', fontSize: 12 }}>{t('collab:materialComparison.aminoAcids', { v1: cdsResult.before.translation ?? t('collab:materialComparison.notAssessed'), v2: '\n', v3: cdsResult.after.translation ?? t('collab:materialComparison.notAssessed') })}</Box>
          {'alignment' in cdsResult && cdsResult.alignment && <><MaterialComparisonViewer result={cdsResult} selectedColumn={selectedComparison === cdsResult ? selectedColumn : null} />{differenceList(cdsResult)}</>}
        </>}
      </Box>}
    </Stack>
  </ToolPanel>;
}
