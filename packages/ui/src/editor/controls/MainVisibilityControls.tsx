import React, { useEffect, useRef, useState } from 'react';
import { Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Checkbox, FormControlLabel, IconButton, Popover, Stack, TextField, Tooltip, Typography } from '@mui/material';
import Close from '@mui/icons-material/Close';
import ExpandMore from '@mui/icons-material/ExpandMore';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import type { Annotation } from '@molbench/protocol/schema';
import type { RowDisplay } from '@molbench/core/editor/types';
import { useDocumentViewport, useEditorChanges } from '../../components/WorkbenchViewContext';
import { useSequenceAnalysis } from '../SequenceAnalysisContext';
import type { MapDisplay } from '../maps/mapAnalysis';
import { CharacterSpacing, LabelIntensity, LabelSize } from './DisplayFields';
import { annotationPropertyId } from '../properties/annotationPropertyData';
import AnalysisDisplayControls from './AnalysisDisplayControls';
import AnnotationVisibilityChoices from './AnnotationVisibilityChoices';

const settingsTriggerSx = { width: 34, height: 34, borderRadius: 1, color: 'text.secondary',
  '&[aria-expanded="true"]': { color: 'primary.main', bgcolor: 'action.selected' } } as const;

/** The shared frame and document port own settings and facts; only popup state lives here. */
export default function MainVisibilityControls({ readOnly }: { readOnly: boolean }) {
  const { t } = useTranslation();
  const frame = useSequenceAnalysis(), owner = useDocumentViewport().getDocumentViewState();
  const { setAnnotationsHidden } = useEditorChanges();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const origin = useRef<HTMLElement | null>(null);
  const captureFocus = () => { origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; };
  useEffect(() => {
    if (anchor) return;
    const previous = origin.current; origin.current = null;
    if (previous?.isConnected) previous.focus({ preventScroll: true });
  }, [anchor]);
  const label = t('editorControls:displaySettings');
  if (frame.phase !== 'ready' || !owner) return <Tooltip title={label} placement="right"><span><IconButton disabled aria-label={label} sx={settingsTriggerSx}><SettingsOutlined /></IconButton></span></Tooltip>;
  const { rowDisplay, analysis } = frame;
  const display: MapDisplay = frame.display;
  const context = { length: analysis.content.sequence.length, circular: analysis.content.circular };
  const changeDisplay = (patch: Partial<RowDisplay>) => {
    const { aminoAcidColor, sequenceCase, sequenceColors, featureTypesToHide, featureLengthsToHide, primerLengthsToHide, partLengthsToHide, annotationLabelVisibility, ...layers } = patch;
    owner.write('display', {
      annotationVisibility: { ...layers, ...(sequenceColors === undefined ? {} : { dnaColors: sequenceColors }), ...(featureTypesToHide === undefined ? {} : { featureTypesToHide }) },
      ...(aminoAcidColor === undefined ? {} : { aaColorType: aminoAcidColor }),
      ...(sequenceCase === undefined ? {} : { uppercaseSequenceMapFont: sequenceCase === 'upper' ? 'uppercase' : sequenceCase === 'lower' ? 'lowercase' : 'noPreference' }),
      ...(featureLengthsToHide === undefined ? {} : { featureLengthsToHide }), ...(primerLengthsToHide === undefined ? {} : { primerLengthsToHide }),
      ...(partLengthsToHide === undefined ? {} : { partLengthsToHide }), ...(annotationLabelVisibility === undefined ? {} : { annotationLabelVisibility }),
    }, 'user');
  };
  const persistentChoices = (collection: 'features' | 'primers' | 'parts', entries: readonly Annotation[], name: string) => <AnnotationVisibilityChoices entries={entries} context={context}
    hiddenIds={entries.filter(annotation => annotation.molbench_hidden === true).map(annotationPropertyId)} disabled={readOnly || busy || !setAnnotationsHidden}
    label={t('editorControls:hideIndividually', { kind: name })} onChange={hidden => {
      const changes = entries.filter(annotation => hidden.includes(annotationPropertyId(annotation)) !== (annotation.molbench_hidden === true));
      if (!changes.length) return;
      setBusy(true); setError('');
      void (async () => {
        try {
          for (const next of [true, false]) {
            const ids = changes.filter(annotation => hidden.includes(annotationPropertyId(annotation)) === next).flatMap(annotation => annotation.id == null ? [] : [annotation.id]);
            if (ids.length) await setAnnotationsHidden?.(frame.source, ids.map(id => ({ collection, id })), next);
          }
        } catch (cause) { setError(errorDisplayMessage(cause)); }
        finally { setBusy(false); }
      })();
    }} />;
  const section = (name: string, children: React.ReactNode) => <Accordion disableGutters sx={{ boxShadow: 'none', '&:before': { display: 'none' } }}>
    <AccordionSummary expandIcon={<ExpandMore />}><Typography variant="subtitle2">{name}</Typography></AccordionSummary>
    <AccordionDetails>{children}</AccordionDetails>
  </Accordion>;
  const partsFilter = rowDisplay.partLengthsToHide ?? { enabled: false, min: 0, max: context.length };
  const labels = rowDisplay.annotationLabelVisibility;
  const labelKeys: readonly (keyof NonNullable<RowDisplay['annotationLabelVisibility']>)[] = ['features', 'parts', 'primers', 'cutsites'];
  const changeLabels = (patch: NonNullable<RowDisplay['annotationLabelVisibility']>) => owner.write('display', { annotationLabelVisibility: { ...labels, ...patch } }, 'user');
  return <>
    <Tooltip title={label} placement="right"><IconButton aria-label={label} aria-haspopup="dialog" aria-expanded={!!anchor} onPointerDownCapture={captureFocus}
      onMouseDown={event => event.preventDefault()} sx={settingsTriggerSx}
      onClick={event => { if (event.detail === 0 || !origin.current) captureFocus(); setAnchor(event.currentTarget); }}><SettingsOutlined /></IconButton></Tooltip>
    <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)} disableRestoreFocus anchorOrigin={{ vertical: 'top', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'left' }}>
      <Box role="dialog" aria-label={label} sx={{ p: 1, width: 430, maxWidth: 'calc(100vw - 32px)', maxHeight: '75vh', overflow: 'auto' }}>
        <Stack direction="row" alignItems="center"><Typography component="h2" variant="subtitle1" sx={{ flex: 1 }}>{label}</Typography>
          <IconButton aria-label={t('ove:hideVisibilityOptions')} onClick={() => setAnchor(null)}><Close /></IconButton></Stack>
        {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}
        <AnalysisDisplayControls sections={['aminoAcids', 'featureFilters', 'primerFilters', 'sequenceDisplay']} primaryLayerToggles={false} initiallyExpanded={[]} isProtein={frame.source.molecule.isProtein === true} display={rowDisplay} frames={frame.frames} orfSettings={frame.orfSettings} features={analysis.content.features} primers={analysis.content.primers} context={context}
          onDisplayChange={changeDisplay} individualControls={(kind, entries) => persistentChoices(kind === 'feature' ? 'features' : 'primers', entries, t(kind === 'feature' ? 'editorControls:feature' : 'editorControls:primer'))}
          onFramesChange={frames => owner.write('display', { frameTranslations: Object.fromEntries([1, 2, 3, -1, -2, -3].map(value => [value, frames.includes(value)])) }, 'user')}
          onOrfSettingsChange={patch => owner.write('display', { ...(patch.minimumSize === undefined ? {} : { minimumOrfSize: patch.minimumSize }), ...(patch.additionalStartCodons === undefined ? {} : { useAdditionalOrfStartCodons: patch.additionalStartCodons }) }, 'user')} />
        {section(t('ove:parts'), <Stack spacing={1}>
          <FormControlLabel label={t('ove:parts')} control={<Checkbox checked={rowDisplay.parts === true} onChange={(_, parts) => changeDisplay({ parts })} />} />
          <FormControlLabel label={t('ove:filterByLength')} control={<Checkbox checked={partsFilter.enabled} onChange={(_, enabled) => changeDisplay({ partLengthsToHide: { ...partsFilter, enabled } })} />} />
          <Stack direction="row" spacing={1}>
            <TextField size="small" type="number" label={t('editorControls:minimumLength', { kind: t('editorControls:part') })} value={partsFilter.min} inputProps={{ min: 0, step: 1 }}
              onChange={event => { const min = Number(event.target.value); if (Number.isInteger(min) && min >= 0) changeDisplay({ partLengthsToHide: { enabled: true, min, max: Math.max(min, partsFilter.max) } }); }} />
            <TextField size="small" type="number" label={t('editorControls:maximumLength', { kind: t('editorControls:part') })} value={partsFilter.max} inputProps={{ min: 0, step: 1 }}
              onChange={event => { const max = Number(event.target.value); if (Number.isInteger(max) && max >= 0) changeDisplay({ partLengthsToHide: { enabled: true, min: Math.min(max, partsFilter.min), max } }); }} />
          </Stack>
          {persistentChoices('parts', analysis.content.parts, t('editorControls:part'))}
        </Stack>)}
        {section(t('ove:sequence'), <Stack spacing={1}>
          <CharacterSpacing value={typeof display.charWidth === 'number' ? display.charWidth : undefined} onChange={charWidth => owner.write('display', { charWidth }, 'user')} />
        </Stack>)}
        {section(t('ove:labels'), <Stack spacing={1}>
          <Stack direction="row"><Button onClick={() => changeLabels({ features: true, parts: true, primers: true, cutsites: true })}>{t('ove:showAll')}</Button>
            <Button onClick={() => changeLabels({ features: false, parts: false, primers: false, cutsites: false })}>{t('ove:hideAll')}</Button></Stack>
          {labelKeys.map(key => <FormControlLabel key={key} label={t('ove:' + (key === 'cutsites' ? 'cutSites' : key))}
            control={<Checkbox checked={labels?.[key] !== false} onChange={(_, visible) => changeLabels({ [key]: visible })} />} />)}
          <LabelIntensity value={display.labelLineIntensity} onChange={labelLineIntensity => owner.write('display', { labelLineIntensity }, 'user')} />
          <LabelSize value={display.labelSize} onChange={labelSize => owner.write('display', { labelSize }, 'user')} />
        </Stack>)}
      </Box>
    </Popover>
  </>;
}
