import React from 'react';
import { useDocumentViewport } from '@molbench/ui/components/WorkbenchViewContext';
import { useTranslation } from '@molbench/i18n';
import AttentionDot from '@molbench/ui/components/AttentionDot';
import { Box, Divider, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import { isEqual } from 'lodash-es';
import CircleOutlined from '@mui/icons-material/CircleOutlined';
import AccountTreeOutlined from '@mui/icons-material/AccountTreeOutlined';
import HorizontalRule from '@mui/icons-material/HorizontalRule';
import { useSequenceAnalysis } from '@molbench/ui/editor/SequenceAnalysisContext';
import { DISPLAY_RAIL_WIDTH } from '@molbench/ui/config/sequenceViewPanels';
import { enzymeDisplayPresets } from '@molbench/utils/enzymeDisplayFilter';
import AnnotationVisibilityMenu from '../annotations/AnnotationVisibilityMenu.tsx';
import EditorLayerControls, { editorDisplayToggleSx } from '@molbench/ui/editor/controls/EditorLayerControls';
import MainAnalysisControls from '@molbench/ui/editor/controls/MainAnalysisControls';
import { useCurrentEditorSource } from './useCurrentEditorSource.ts';

import type { EnzymeDisplayFilter } from '@molbench/utils/enzymeDisplayFilter';
import type { ConfiguredDisplaySettings, DocumentViewState } from '@molbench/core/editor/viewTypes';
const presets: Readonly<Record<string, EnzymeDisplayFilter>> = enzymeDisplayPresets;

type ToolbarProps = { editorName?: string; disabled?: boolean; mapLayout?: 'linear' | 'circular' | null; filterControl?: React.ReactNode; displaySettings?: React.ReactNode };
type Layer = Parameters<React.ComponentProps<typeof EditorLayerControls>['onToggle']>[0];

const comparable = (value: EnzymeDisplayFilter) => ({ ...value, names: value.source === 'specified' ? [...value.names].map(name => name.toLowerCase()).sort() : [] });

export default function SequenceDisplayToolbar({ editorName = 'mainEditor', disabled = false, mapLayout, filterControl, displaySettings }: ToolbarProps) {
  const { t } = useTranslation('collab');
  const { getDocumentViewState } = useDocumentViewport();
  const source = useCurrentEditorSource();
  const analysis = useSequenceAnalysis();
  const sourceColoring = analysis.phase === 'ready' ? analysis.sourceColoring : null;
  const owner = getDocumentViewState();
  const subscribe = React.useCallback((listener: () => void) => owner?.subscribe(listener) ?? (() => {}), [owner]);
  const readDisplay = React.useCallback(() => owner?.read('display'), [owner]);
  const display = React.useSyncExternalStore(subscribe, readDisplay, readDisplay);
  const visibility = display?.annotationVisibility;
  const filter = display?.restrictionEnzymes?.enzymeDisplayFilter;
  const id = React.useId();
  const mapLabel = t(mapLayout === 'circular' ? 'sequenceDisplay.circularMapToggle' : 'sequenceDisplay.linearMapToggle');
  const topologyMismatch = !!source && !!mapLayout && (mapLayout === 'circular') !== !!source.molecule.circular;
  const mismatchLabel = t('sequenceDisplay.mapTopologyMismatch', { topology: t(source?.molecule.circular ? 'ove:circular' : 'ove:linear') });
  const preset = filter && Object.keys(enzymeDisplayPresets).find(key => isEqual(comparable(filter), comparable(presets[key])));
  const currentGroup = filter?.source === 'group' ? filter.groupName : preset ? t('ove:enzymeDisplay.' + preset) : t('sequenceDisplay.customFilter');
  const toggle = React.useCallback((view: DocumentViewState, currentVisibility: ConfiguredDisplaySettings['annotationVisibility'], layer: Layer) => {
    const names = layer === 'cutsites' ? ['cutsites', 'cutsitesInSequence'] : [layer];
    view.write('display', { annotationVisibility: Object.fromEntries(names.map(name => [name, !currentVisibility[layer]])) }, 'user');
  }, []);
  const renderAfterToggle = React.useCallback((layer: Layer) => <>
          {layer === 'features' && <AnnotationVisibilityMenu editorName={editorName} disabled={disabled} />}
          {layer === 'cutsites' && filterControl}
          {(layer === 'translations' || layer === 'orfs') && <MainAnalysisControls section={layer} compact disabled={disabled} />}
        </>, [editorName, disabled, filterControl]);
  const shortGroup = filter?.source === 'group' ? currentGroup : t('sequenceDisplay.railGroup.' + (preset ?? 'custom'));
  const renderDescription = React.useCallback((layer: Layer) => layer === 'cutsites' && (
    <Tooltip title={currentGroup} placement="right" describeChild slotProps={{ tooltip: { sx: { overflowWrap: 'anywhere' } } }}>
      <Typography component="output" aria-label={t('sequenceDisplay.currentGroup')} aria-description={currentGroup}
        tabIndex={0} sx={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: filter?.source === 'group' ? 2 : 3, overflow: 'hidden',
          width: '100%', whiteSpace: 'pre-line', overflowWrap: 'anywhere', textAlign: 'left',
          fontSize: 11, lineHeight: 1.3, fontWeight: 500, color: 'text.secondary' }}>
        {shortGroup}
      </Typography>
    </Tooltip>
  ), [t, currentGroup, shortGroup, filter?.source]);
  if (!owner || !display || !visibility || !filter) return null;
  const sourceColorLabel = t('sequenceDisplay.sourceColors');
  const sourceColorReason = sourceColoring?.status === 'ready' ? undefined
    : t('sequenceDisplay.sourceColorLegend.' + (sourceColoring?.status ?? 'missingRanges'));
  const sourceLegend = sourceColoring?.status === 'ready' && display.showSourceColors === true ? sourceColoring.legend : null;
  const sourceColorTooltip = <>
    {sourceColorLabel}
    {sourceColorReason && <><br />{sourceColorReason}</>}
    {sourceLegend && <Box component="ul" sx={{ listStyle: 'none', m: 0, mt: .5, p: 0, overflowWrap: 'anywhere' }}>
      {sourceLegend.map(entry => <Stack component="li" key={entry.kind === 'input' ? entry.index : entry.kind} direction="row" alignItems="center" spacing={.75}>
        {/* Source colours are tuned for the white canvas; a white chip shows them as painted there. */}
        <Box aria-hidden="true" sx={{ bgcolor: 'common.white', p: '3px 4px', borderRadius: '2px', flexShrink: 0, display: 'flex' }}>
          <Box sx={{ bgcolor: entry.color, width: 10, height: 8 }} />
        </Box>
        <span>{entry.kind === 'input' ? t(entry.name ? 'sequenceDisplay.sourceColorLegend.namedInput' : 'sequenceDisplay.sourceColorLegend.input', { index: entry.index + 1, name: entry.name }) : t('sequenceDisplay.sourceColorLegend.' + entry.kind)}</span>
      </Stack>)}
    </Box>}
  </>;
  return <Box component="aside" role="toolbar" aria-orientation="vertical" aria-label={t('sequenceDisplay.label')}
    onKeyDown={event => {
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]')];
      const index = items.indexOf(event.target as HTMLElement);
      if (index < 0) return;
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
      event.preventDefault();
      event.stopPropagation();
      items[next]?.focus();
    }}
    sx={{ flex: '0 0 ' + DISPLAY_RAIL_WIDTH + 'px', width: DISPLAY_RAIL_WIDTH, minHeight: 0,
      overflowY: 'auto', overflowX: 'hidden', scrollbarWidth: 'thin', overscrollBehaviorY: 'contain',
      borderRight: '1px solid', borderColor: 'divider', backgroundColor: 'background.default',
      '& button[aria-pressed]': { width: 34, height: 34 },
      '& :focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: '-2px' } }}>
    <Stack alignItems="flex-start" spacing={.5} sx={{ px: '4px', py: 1 }}>
      {mapLayout && <>
        <Stack role="group" aria-label={t('sequenceDisplay.mapShape')} alignItems="flex-start">
          <Tooltip title={<>{mapLabel}{topologyMismatch && <><br />{mismatchLabel}</>}</>} placement="right"><span>
            <IconButton data-testid="map-layout-toggle" aria-label={mapLabel} aria-pressed={mapLayout === 'circular'}
              aria-describedby={topologyMismatch ? id + '-topology-mismatch' : undefined} disabled={disabled}
              onClick={() => owner.write('mapLayout', mapLayout === 'circular' ? 'linear' : 'circular', 'user')}
              sx={editorDisplayToggleSx}>
              {mapLayout === 'circular' ? <CircleOutlined /> : <HorizontalRule />}
              {topologyMismatch && <AttentionDot label={mismatchLabel} descriptionId={id + '-topology-mismatch'} />}
            </IconButton>
          </span></Tooltip>
        </Stack>
        <Divider flexItem sx={{ my: .5 }} />
      </>}
      <EditorLayerControls visibility={visibility} disabled={disabled} onToggle={layer => toggle(owner, visibility, layer)}
        renderAfterToggle={renderAfterToggle} renderDescription={renderDescription} />
      <Box>
        <Tooltip title={sourceColorTooltip} placement="right" describeChild><span tabIndex={sourceColorReason && !disabled ? 0 : undefined}>
          <IconButton aria-label={sourceColorLabel} aria-description={sourceColorReason} aria-pressed={!!sourceLegend} disabled={disabled || !!sourceColorReason}
            onMouseDown={event => event.preventDefault()}
            onClick={() => owner.write('display', { showSourceColors: !sourceLegend }, 'user')} sx={editorDisplayToggleSx}>
            <AccountTreeOutlined />
          </IconButton>
        </span></Tooltip>
      </Box>
      <Divider flexItem sx={{ my: .5 }} />
      {displaySettings}
    </Stack>
  </Box>;
}
