import { t } from '@molbench/i18n/runtime';
import type { Span } from '@molbench/protocol/schema';
import type { AnnotationVisibility } from '@molbench/core/editor/viewTypes';
import type { Metrics, SourceColorRun } from '@molbench/core/editor/types';
import { getOrfColor } from '@molbench/core/editor/orfFrameToColorMap';
import { layoutAnnotations, layoutAnnotationTrack, internalLabelFontSize, type DrawProps, type PaintAnnotation, type AnnotationTrackLayout, type Label } from './annotationLayout.ts';
import type { AnnotationType } from './annotationTypes.ts';
import { layoutAxis } from './axisLayout.ts';
import { layoutLabels } from './Labels/labelLayout.ts';
import { normalizeAngle } from './normalizeAngle.ts';
import { fitRing, letterInset } from './ringGeometry.ts';
import { centerNameMidWidth, CENTER_NAME_LINE_HEIGHT, CENTER_NAME_MAX_FONT_SIZE, CENTER_NAME_MAX_LINES, fitCenterName } from './centerNameFit.ts';

type Collection = `${AnnotationType}s`;
type SequenceDrawing = {
  readonly sequence: string;
  readonly name?: string;
  readonly isProtein?: boolean;
  readonly size?: number;
  readonly noSequence?: boolean;
} & { readonly [K in Collection]?: readonly PaintAnnotation[] };

/** Only sizes and drawing facts enter layout. The host owns controls and all live overlays. */
export interface CircularLayoutInput {
  readonly sequenceData: SequenceDrawing;
  readonly language?: string;
  readonly width: number;
  readonly height: number;
  readonly zoomLevel: number;
  readonly rotationRadians: number;
  readonly font: Pick<Metrics, 'fontFamily' | 'textWidth'>;
  readonly annotationVisibility?: AnnotationVisibility;
  readonly annotationLabelVisibility?: Readonly<Record<string, boolean>>;
  readonly compactLabelList?: { height: number; cameraArea: { width: number; height: number } };
  readonly overviewLabels?: boolean;
  readonly labelSize?: number;
  readonly labelLineIntensity?: number;
  readonly showCicularViewInternalLabels?: boolean;
  readonly hideName?: boolean;
  readonly fitToContent?: boolean;
  readonly sourceColors?: readonly SourceColorRun[];
}

const BASE_RADIUS = 70;

function visibleArc(width: number, zoom: number, rotationRadians: number, sequenceLength: number) {
  const percentOfCircle = Math.min(width, 800) / (800 * zoom);
  const range: Span = { start: 0, end: sequenceLength };
  if (zoom <= 1 || !sequenceLength) return { percentOfCircle, radius: BASE_RADIUS, range };
  const halfAngle = Math.PI * percentOfCircle / 2;
  const radius = Math.max(BASE_RADIUS, width / Math.sin(halfAngle) / 2);
  const rotation = 2 * Math.PI - rotationRadians;
  // Include the base under each viewport edge, even when both fall in the same base.
  const base = (angle: number) => Math.floor(normalizeAngle(angle) / Math.PI / 2 * sequenceLength);
  const start = base(rotation - halfAngle);
  const end = base(rotation + halfAngle) + 1;
  return { percentOfCircle, radius, range: { start, end: end > start ? end : end + sequenceLength } };
}

/** Both spans are at most one turn. Test the adjacent copies without splitting the glyph. */
function onArc(annotation: PaintAnnotation, arc: Span, length: number) {
  if (!length) return false;
  if (annotation.boundary) {
    const point = annotation.boundary.position % length;
    return (point >= arc.start ? point : point + length) <= arc.end;
  }
  const { start, end } = annotation.span;
  return (start < arc.end && arc.start < end) || end > arc.start + length || start + length < arc.end;
}

function visibleLetters(sequence: string, arc: Span, colors: readonly SourceColorRun[] | undefined) {
  const letters: PaintAnnotation[] = [];
  if (!sequence.length) return letters;
  for (let position = arc.start; position < arc.end; position++) {
    const base = position % sequence.length;
    letters.push({ span: { start: base, end: base + 1 }, letter: sequence[base],
      sourceColor: colors?.find(run => run.start <= base && base < run.end)?.color });
  }
  return letters;
}

type TrackOptions = Pick<DrawProps, 'getColor' | 'maxLevels' | 'reverseAnnotations' | 'annotationHeight' |
  'spaceBetweenAnnotations' | 'noHeight' | 'detailRows' | 'showLabels' | 'annotationProps' | 'noTitle' | 'noHover' |
  'useCenter' | 'addHeight' | 'allOnSameLevel'>;

function assignTracks(input: CircularLayoutInput, initialRadius: number, arc: Span, sequenceLength: number) {
  const { annotationVisibility: visible = {}, annotationLabelVisibility: labels = {}, rotationRadians, sequenceData } = input;
  const { sequence, isProtein } = sequenceData;
  const arcLength = arc.end - arc.start;
  const showSeq = visible.sequence && arcLength < 140 && (input.zoomLevel > 1 || sequenceLength < 50);
  const showSeqText = arcLength < 80;
  const detailRows = showSeq && showSeqText ? (visible.reverseSequence ? 2 : 1) : undefined;
  const tracks: { props: DrawProps; layout: NonNullable<ReturnType<typeof layoutAnnotations>>; zIndex: number; outside: boolean }[] = [];
  let extent = initialRadius;
  let outside = false, innerPrimers = false, outerPrimers = false;

  function add(annotationType: DrawProps['annotationType'],
    spaceBefore: number, spaceAfter: number, options: Partial<TrackOptions> = {}, zIndex = 20) {
    const collection = annotationType === 'dnaSequences' ? annotationType : `${annotationType}s` as const;
    if (collection === 'dnaSequences' ? !showSeq : !visible[collection]) return;
    const annotations = collection === 'dnaSequences' ? visibleLetters(sequence, arc, input.sourceColors)
      : sequenceData[collection]?.filter(annotation => onArc(annotation, arc, sequenceLength));
    if (!annotations?.length) return;
    const props: DrawProps = {
      rotationRadians, sequenceLength, isProtein, showCicularViewInternalLabels: input.showCicularViewInternalLabels,
      overviewLabels: input.overviewLabels, reverseAnnotations: true, showLabels: labels[collection] !== false,
      annotationHeight: 15, spaceBetweenAnnotations: 2, ...options,
      annotationType, annotations, radius: extent + spaceBefore,
    };
    const layout = layoutAnnotations(props);
    if (!layout) return;
    if (collection === 'primers') {
      innerPrimers = layout.positioned.some(a => !a.forward);
      outerPrimers = layout.positioned.some(a => a.forward);
    }
    tracks.push({ props, layout, zIndex, outside });
    extent += spaceBefore + layout.height + spaceAfter;
  }

  // Assign lanes once. Everything beyond the backbone shares the same pixel inset.
  add('feature', 0, 5);
  const axisRadius = extent;
  outside = true;
  if (visible.axis) extent += 5;
  add('cutsite', 0, 0, { detailRows }, detailRows ? 25 : 10);
  add('dnaSequences', letterInset, visible.reverseSequence ? 20 : 5, {
    noTitle: true, noHover: true, showLabels: false, useCenter: true, addHeight: true, allOnSameLevel: true,
    annotationProps: { showReverseSequence: visible.reverseSequence, showDnaColors: visible.dnaColors, showSeqText },
  }, 0);
  const selectionRadius = extent;
  extent += 10;
  add('orf', 10, 0, { showLabels: false, getColor: annotation => {
    if (annotation.frame === undefined) throw new Error('An ORF glyph requires its reading frame.');
    return getOrfColor({ frame: annotation.frame });
  } });
  add('primer', 10, 5, { maxLevels: 2, reverseAnnotations: false, annotationHeight: 8,
    spaceBetweenAnnotations: 0, noHeight: true });
  add('part', 10, 5);
  add('lineageAnnotation', 10, 5);
  add('assemblyPiece', 10, 5);
  add('warning', 10, 5);
  return { tracks, selectionRadius, radius: extent, axisRadius, axis: !!visible.axis,
    numbers: !!visible.axisNumbers, innerPrimers, outerPrimers };
}

function primerRadii(inner: number, outer: number, unit: number, scale: number) {
  const forward = new Map<number, number>(), reverse = new Map<number, number>();
  return (annotation: PaintAnnotation, lane: number) => {
    const lanes = annotation.forward ? forward : reverse;
    const index = lanes.get(lane) ?? lanes.size;
    lanes.set(lane, index);
    const offset = 1.25 / scale + (1.5 + index * 6) * unit;
    return annotation.forward ? outer + offset : inner - offset;
  };
}

export type CircularLayout = ReturnType<typeof layoutCircularMap>;

/** Compute the final frame and visible glyphs without constructing a component tree. */
export function layoutCircularMap(input: CircularLayoutInput) {
  const { sequenceData, rotationRadians, font, compactLabelList, overviewLabels, sourceColors } = input;
  const { isProtein } = sequenceData;
  const sequenceLength = sequenceData.noSequence ? sequenceData.size : sequenceData.sequence.length;
  if (typeof sequenceLength !== 'number') throw new Error('A sequence-free map requires its size');
  const width = Math.max(1, input.width), height = Math.max(1, input.height);
  const zoomed = input.zoomLevel > 1;
  const { percentOfCircle, radius, range } = visibleArc(width, Math.max(1, input.zoomLevel), rotationRadians, sequenceLength);
  const innerRadius = radius - 10;
  const dimensions = assignTracks(input, radius, range, sequenceLength);
  const viewport = { width, height, zoomed, fitToContent: !!input.fitToContent, overviewLabels, compactLabelList };
  const measure = (text: string, size: number) => font.textWidth(text, font.fontFamily, size);
  const paper = input.fitToContent && !overviewLabels && !zoomed;
  const arcOptions = (props: DrawProps, scale: number) => paper && internalLabelFontSize * scale < 9
    ? { ...props, showCicularViewInternalLabels: false } : props;
  const initialScale = fitRing(viewport, dimensions, 'none').scale;
  // The feature stack stays inside every pixel lane. Retain it when labels move to the strip.
  const inside = dimensions.tracks.filter(track => !track.outside).map(track => {
    const props = arcOptions(track.props, initialScale);
    return { ...track, props, result: layoutAnnotationTrack(props, track.layout, measure) };
  });
  const outside = dimensions.tracks.filter(track => track.outside);
  const fit = (mode: 'inline' | 'compact' | 'none') => {
    const frame = fitRing(viewport, dimensions, mode);
    const { inset, unit, scale } = frame;
    const inner = dimensions.axisRadius + inset;
    const axis = layoutAxis({ radius: inner, isProtein, rotationRadians, sequenceLength, rangeToShow: range,
      sourceColors, showNumbers: dimensions.numbers, screenScale: scale, unit, innerClearance: frame.clearance });
    const tracks: { zIndex: number; layout: AnnotationTrackLayout }[] = [];
    const candidates: Label[] = [];
    function add(zIndex: number, layout: AnnotationTrackLayout | null) {
      if (!layout) return;
      tracks.push({ zIndex, layout });
      if (mode === 'inline') candidates.push(...Object.values(layout.labels));
    }
    for (const track of inside) {
      const props = arcOptions(track.props, scale);
      add(track.zIndex, props.showCicularViewInternalLabels === track.props.showCicularViewInternalLabels
        ? track.result : layoutAnnotationTrack(props, track.layout, measure));
    }
    for (const track of outside) {
      const options = { ...track.props, radius: track.props.radius + inset };
      if (options.annotationType === 'primer') {
        options.annotationProps = { ...options.annotationProps, unit };
        options.getAnnotationRadius = primerRadii(inner, axis.outerRadius, unit, scale);
      }
      add(track.zIndex, layoutAnnotationTrack(arcOptions(options, scale), track.layout, measure));
    }
    return { frame, tracks, candidates, axis: dimensions.axis ? axis : undefined,
      axisRadius: (inner + axis.outerRadius) / 2, selectionRadius: dimensions.selectionRadius + inset };
  };

  const mayHaveLabels = inside.some(({ result }) => result && Object.keys(result.labels).length)
    || outside.some(track => track.props.showLabels);
  let drawing = fit(mayHaveLabels ? 'inline' : 'none');
  const labels = drawing.candidates.length ? layoutLabels({ labels: drawing.candidates, measure, paper, language: input.language,
    radius: dimensions.radius + drawing.frame.inset, rotationRadians, scale: drawing.frame.scale,
    labelPadding: drawing.frame.labelPadding, overviewLabels, isZoomedIn: zoomed,
    labelSize: input.labelSize, labelLineIntensity: input.labelLineIntensity,
    compactLabelViewport: compactLabelList && { width, height, camera: compactLabelList.cameraArea },
    width, textScalingFactor: 700 / Math.min(width, height) }) : undefined;
  if (labels?.compactLabelIds) drawing = fit('compact');
  else if (mayHaveLabels && !labels) drawing = fit('none');

  const { axis, axisRadius, frame, tracks, selectionRadius } = drawing;
  const arcCenter = Math.max(radius + 40, axisRadius - height / 2 + Math.min(100, height / 3));
  const viewBox = zoomed ? [-width / 2, -height / 2 - arcCenter, width, height]
    : [-frame.radius, -frame.radius, frame.radius * 2, frame.radius * 2];
  const name = input.hideName ? '' : sequenceData.name || '';
  const subtitle = isProtein ? t('ove:mapProteinLength', { lng: input.language, count: Math.floor(sequenceLength / 3) })
    : t('ove:mapDnaLength', { lng: input.language, count: sequenceLength });
  // Small paper rings must not reduce the caption to a few pixels. If even
  // the length will not fit, print the caption with the full names instead.
  const captionScale = paper ? Math.max(1, 1 / frame.scale) : 1;
  const nameWidth = zoomed ? Math.max(0, width - 40) : centerNameMidWidth(innerRadius) * 2 / captionScale;
  const nameHeight = zoomed ? height - 40 : (innerRadius - 15) / captionScale;
  const budget = nameHeight - 10 * CENTER_NAME_LINE_HEIGHT;
  const outsideCaption = !input.hideName && !!paper && (measure(subtitle, 10) > nameWidth || budget < 0);
  const lines = input.hideName || outsideCaption || (paper && budget < 9 * CENTER_NAME_LINE_HEIGHT) ? []
    : fitCenterName(name, nameWidth, budget, measure, CENTER_NAME_MAX_FONT_SIZE, CENTER_NAME_MAX_LINES);
  const truncated = !!name && (!lines.length || (lines.length === 1 && lines[0].text !== name));
  return {
    frame: { ...frame, width, height, viewBox, rotationRadians, zoomed, percentOfCircle, range, fontFamily: font.fontFamily },
    sequenceLength, isProtein, innerRadius, axisRadius, selectionRadius, axis, tracks, labels,
    center: { hidden: !!input.hideName || outsideCaption, name, lines, subtitle, truncated, captionScale, outsideCaption },
  };
}
