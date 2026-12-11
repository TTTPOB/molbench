import React, { useEffect, useRef, useState } from 'react';
import { Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Checkbox, FormControlLabel, IconButton, Popover, Slider, Stack, TextField, Tooltip, Typography } from '@mui/material';
import Close from '@mui/icons-material/Close';
import ExpandMore from '@mui/icons-material/ExpandMore';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import type { Annotation } from '@molbench/protocol/schema';
import type { RowDisplay } from '@molbench/core/editor/types';
import { useWorkbenchView } from '../../components/WorkbenchViewContext';
import { useSequenceAnalysis } from '../SequenceAnalysisContext';
import type { MapDisplay } from '../maps/oveDrawingAdapter';
import { MAIN_CHAR_WIDTH } from '../row/mainRowMetrics';
import { annotationPropertyId } from '../properties/annotationPropertyData';
import AnalysisDisplayControls from './AnalysisDisplayControls';
import AnnotationVisibilityChoices from './AnnotationVisibilityChoices';

/** The shared frame and document port own settings and facts; only popup state lives here. */
export default function MainVisibilityControls({ readOnly }: { readOnly: boolean }) {
  const { t } = useTranslation();
  const frame = useSequenceAnalysis(), view = useWorkbenchView(), owner = view.getDocumentViewState();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const origin = useRef<HTMLElement | null>(null);
  const captureFocus = () => { origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; };
  useEffect(() => {
    if (anchor) return;
    const previous = origin.current; origin.current = null;
    if (previous?.isConnected) previous.focus({ preventScroll: true });
  }, [anchor]);
  const label = t('editorControls:displaySettings');
  if (frame.phase !== 'ready' || !owner) return <Tooltip title={label}><span><IconButton disabled aria-label={label}><SettingsOutlined /></IconButton></span></Tooltip>;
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
  const persistentChoices = (entries: readonly Annotation[], name: string) => <AnnotationVisibilityChoices entries={entries} context={context}
    hiddenIds={entries.filter(annotation => annotation.molbench_hidden === true).map(annotationPropertyId)} disabled={readOnly || busy}
    label={t('editorControls:hideIndividually', { kind: name })} onChange={hidden => {
      const changes = entries.filter(annotation => hidden.includes(annotationPropertyId(annotation)) !== (annotation.molbench_hidden === true));
      if (!changes.length) return;
      setBusy(true); setError('');
      void (async () => {
        try {
          for (const next of [true, false]) {
            const ids = changes.filter(annotation => hidden.includes(annotationPropertyId(annotation)) === next).flatMap(annotation => annotation.id == null ? [] : [annotation.id]);
            if (ids.length) await view.setAnnotationsHidden(ids, next);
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
      onMouseDown={event => event.preventDefault()} sx={{ width: 36, height: 36, borderRadius: 1 }}
      onClick={event => { if (event.detail === 0 || !origin.current) captureFocus(); setAnchor(event.currentTarget); }}><SettingsOutlined /></IconButton></Tooltip>
    <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)} disableRestoreFocus anchorOrigin={{ vertical: 'top', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'left' }}>
      <Box role="dialog" aria-label={label} sx={{ p: 1, width: 430, maxWidth: 'calc(100vw - 32px)', maxHeight: '75vh', overflow: 'auto' }}>
        <Stack direction="row" alignItems="center"><Typography component="h2" variant="subtitle1" sx={{ flex: 1 }}>{label}</Typography>
          <IconButton aria-label={t('ove:hideVisibilityOptions')} onClick={() => setAnchor(null)}><Close /></IconButton></Stack>
        {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}
        <AnalysisDisplayControls sections={['aminoAcids', 'featureFilters', 'primerFilters', 'sequenceDisplay']} primaryLayerToggles={false} initiallyExpanded={[]} isProtein={frame.source.molecule.isProtein === true} display={rowDisplay} frames={frame.frames} orfSettings={frame.orfSettings} features={analysis.content.features} primers={analysis.content.primers} context={context}
          onDisplayChange={changeDisplay} individualControls={(kind, entries) => persistentChoices(entries, t(kind === 'feature' ? 'editorControls:feature' : 'editorControls:primer'))}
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
          {persistentChoices(analysis.content.parts, t('editorControls:part'))}
        </Stack>)}
        {section(t('ove:sequence'), <Stack spacing={1}>
          <Typography variant="body2" id="main-sequence-spacing-label">{t('ove:spacingInSequenceMap')}</Typography>
          <Slider data-testid="main-sequence-spacing" aria-labelledby="main-sequence-spacing-label" min={8} max={16} step={.5} value={typeof display.charWidth === 'number' ? display.charWidth : MAIN_CHAR_WIDTH}
            onChange={(_, value) => { if (typeof value === 'number') owner.write('display', { charWidth: value }, 'user'); }} valueLabelDisplay="auto" />
        </Stack>)}
        {section(t('ove:labels'), <Stack spacing={1}>
          <Stack direction="row"><Button onClick={() => changeLabels({ features: true, parts: true, primers: true, cutsites: true })}>{t('ove:showAll')}</Button>
            <Button onClick={() => changeLabels({ features: false, parts: false, primers: false, cutsites: false })}>{t('ove:hideAll')}</Button></Stack>
          {labelKeys.map(key => <FormControlLabel key={key} label={t('ove:' + (key === 'cutsites' ? 'cutSites' : key))}
            control={<Checkbox checked={labels?.[key] !== false} onChange={(_, visible) => changeLabels({ [key]: visible })} />} />)}
          <TextField select size="small" label={t('ove:labelLineIntensity')} value={display.labelLineIntensity ?? ''} SelectProps={{ native: true }}
            onChange={event => owner.write('display', { labelLineIntensity: Number(event.target.value) }, 'user')}>
            <option value="" disabled>{t('editorControls:automatic')}</option><option value={.1}>{t('editorControls:low')}</option><option value={.4}>{t('editorControls:medium')}</option><option value={.9}>{t('editorControls:high')}</option>
          </TextField>
          <TextField select size="small" label={t('ove:circularLabelSize')} value={display.labelSize ?? ''} SelectProps={{ native: true }}
            onChange={event => owner.write('display', { labelSize: Number(event.target.value) }, 'user')}>
            <option value="" disabled>{t('editorControls:automatic')}</option>{[3, 4, 6, 8, 10, 12, 16].map((value, index) => <option key={value} value={value}>{[33, 50, 75, 100, 125, 150, 200][index]}%</option>)}
          </TextField>
        </Stack>)}
      </Box>
    </Popover>
  </>;
}
