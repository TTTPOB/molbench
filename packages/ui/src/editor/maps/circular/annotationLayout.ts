import { t } from "@molbench/i18n/runtime";
import { mapPrimerStyle } from '@molbench/core/editor/primerGeometry/mapPrimerMarker';
import shouldFlipText from './shouldFlipText.ts';
import { IntervalTree } from "node-interval-tree";
import { sortBy } from "lodash-es";
import { toDisplay } from '@molbench/protocol/coordinates';
import getRangeAngles, { boundaryAngle } from "./getRangeAnglesSpecial.ts";
import getYOffset from "@molbench/core/editor/primerGeometry/getYOffset";
import PositionAnnotationOnCircle from "./PositionAnnotationOnCircle.ts";
import getAnnotationNameAndStartStopString from "./getAnnotationNameAndStartStopString.ts";
import { isGoldenGateEnzyme } from "@molbench/core/editor/enzymeBadges";
import { positionCutsites } from "./positionCutsites.ts";
import getAnnotationClassnames from "./getAnnotationClassnames.ts";

import type { Annotation, Boundary, Identifier, Span } from '@molbench/protocol/schema';
import type { RangeAngles } from './getRangeAnglesSpecial.ts';
import type { AnnotationType } from './annotationTypes.ts';
import { cutsiteLabel, type CutsiteInput } from './cutsiteDisplay.ts';
import { ellipsize, type MeasureText } from './centerNameFit.ts';
import { letterInset, letterPitch } from './ringGeometry.ts';

export type PaintAnnotation = Pick<Annotation, 'id' | 'name' | 'color' | 'type' | 'labelColor' | 'annotationTypePlural'> &
  ({ span: Span; boundary?: never } | { boundary: Boundary; span?: never }) & CutsiteInput & {
  drawingId?: string;
  forward?: boolean;
  topBeforeBottom?: boolean;
  upstreamTopBeforeBottom?: boolean;
  upstreamTop?: Boundary | null;
  upstreamBottom?: Boundary | null;
  frame?: number;
  letter?: string;
  sourceColor?: string;
  mapPrimerAmbiguous?: boolean;
  primerQuery?: boolean;
  message?: string;
  overlapsSelf?: boolean;
  arrowheadType?: string;
  locations?: readonly (Span & { color?: string })[];
  enzyme?: string;
};
type ArcAnnotation = PaintAnnotation & { span: Span };
type PositionedAnnotation = ArcAnnotation & RangeAngles & { yOffset: number };
export type Label = {
  annotation: Pick<PaintAnnotation, 'drawingId' | 'id' | 'name' | 'top' | 'boundary'>;
  annotationType: string;
  id?: Identifier;
  annotationCenterAngle: number;
  annotationCenterRadius: number;
  text?: string;
  title?: string;
  className: string;
  fontStyle: "normal" | "italic";
  color: string;
  chip?: boolean;
  goldenGate?: boolean;
};
export type DrawProps = {
  annotationType: OtherAnnotationType | "cutsite";
  annotations: readonly PaintAnnotation[];
  radius: number;
  annotationHeight: number;
  spaceBetweenAnnotations: number;
  sequenceLength: number;
  rotationRadians: number;
  isProtein?: boolean;
  noHover?: boolean;
  noTitle?: boolean;
  showCicularViewInternalLabels?: boolean;
  overviewLabels?: boolean;
  getColor?: (annotation: { frame?: number }) => string;
  noHeight?: boolean;
  allOnSameLevel?: boolean;
  maxLevels?: number;
  getAnnotationRadius?: (annotation: PaintAnnotation, lane: number) => number;
  showLabels?: boolean;
  detailRows?: 1 | 2;
  annotationProps?: { showReverseSequence?: boolean; showDnaColors?: boolean; showSeqText?: boolean; unit?: number };
  reverseAnnotations?: boolean;
  addHeight?: boolean;
  useCenter?: boolean;
};
type OtherAnnotationType = Exclude<AnnotationType, 'cutsite'> | 'dnaSequences';
export interface CutsiteGlyph {
  readonly id: string | number;
  readonly drawingId: string;
  readonly enzyme?: string;
  readonly labelColor?: string;
  readonly angle: number;
  readonly bottomAngle?: number;
  readonly clockwise?: boolean;
  readonly forward: boolean;
  readonly radius: number;
  readonly height: number;
  readonly outerRadius: number;
  readonly complete: boolean;
}

export function labelText({ annotationType, annotation, text }: Label) {
  // Avoid formatting thousands of unused cut-site names in compact views.
  return annotationType === 'cutsite' ? cutsiteLabel(text, annotation) : text;
}

type AnnotationSegment = ReturnType<typeof PositionAnnotationOnCircle> & {
  totalAngle: number;
  primer?: ReturnType<typeof primerSymbol>;
  containsLocations: boolean;
  flipText: boolean;
  ellipsizedName?: string;
  color: string;
};

export interface AnnotationGlyph {
  annotation: Pick<PositionedAnnotation, 'drawingId' | 'id' | 'span' | 'forward' | 'mapPrimerAmbiguous' | 'letter' | 'sourceColor' | 'arrowheadType' | 'overlapsSelf'>;
  annotationRadius: number;
  name?: string;
  ellipsizedName?: string;
  truncated: boolean;
  titleText: string;
  classNames: string;
  segments: AnnotationSegment[];
}

export type AnnotationTrackLayout = {
  labels: Record<string, Label>;
} & ({
  annotationType: OtherAnnotationType;
  glyphs: AnnotationGlyph[];
  annotationHeight: number;
  annotationProps: DrawProps["annotationProps"];
  noHover?: boolean;
  noTitle?: boolean;
} | {
  annotationType: "cutsite";
  glyphs: CutsiteGlyph[];
  detailRows?: 1 | 2;
  band?: { inner: number; outer: number };
});

// Track assignment is independent of the final pixel inset. Keep the interval tree local.
type LaneInput = Pick<DrawProps, 'annotationType' | 'annotations' | 'annotationHeight' | 'spaceBetweenAnnotations' |
  'sequenceLength' | 'allOnSameLevel' | 'maxLevels' | 'noHeight'>;
export function layoutAnnotations(props: LaneInput) {
  if (props.annotationType === 'cutsite') return { height: 0, positioned: [] };
  const { annotations, annotationHeight, spaceBetweenAnnotations, sequenceLength, allOnSameLevel, maxLevels, noHeight } = props;
  const totalAnnotationHeight = annotationHeight + spaceBetweenAnnotations;
  const featureITree = new IntervalTree<{ low: number; high: number; yOffset: number }>();
  let maxYOffset = 0;
  const arcs = annotations.filter((annotation): annotation is ArcAnnotation => !!annotation.span);
  if (!arcs.length) return null;
  const positioned = sortBy(arcs, a => a.span.start - a.span.end)
    .map(annotation => {
      const { startAngle, endAngle, totalAngle, centerAngle, locationAngles } =
        getRangeAngles(annotation.span, sequenceLength, annotation.locations);
      const spansOrigin = startAngle > endAngle;
      const annotationCopy: PositionedAnnotation = {
        ...annotation,
        startAngle,
        endAngle,
        locationAngles,
        totalAngle,
        centerAngle,
        yOffset: 0
      };
      if (!allOnSameLevel) {
        //expand the end angle if annotation spans the origin
        const expandedEndAngle = spansOrigin
          ? endAngle + 2 * Math.PI
          : endAngle;
        let yOffset1;
        let yOffset2;
        if (spansOrigin) {
          annotationCopy.yOffset = getYOffset(
            featureITree,
            startAngle,
            expandedEndAngle
          );
        } else {
          //we need to check both locations to account for annotations that span the origin
          yOffset1 = getYOffset(featureITree, startAngle, expandedEndAngle);
          yOffset2 = getYOffset(
            featureITree,
            startAngle + Math.PI * 2,
            expandedEndAngle + Math.PI * 2
          );
          annotationCopy.yOffset = Math.max(yOffset1, yOffset2);
        }

        featureITree.insert({ yOffset: annotationCopy.yOffset, low: startAngle, high: expandedEndAngle });
        if (!spansOrigin) {
          // Index the next turn too, so origin-spanning annotations find the same overlaps.
          featureITree.insert({
            yOffset: annotationCopy.yOffset,
            low: startAngle + 2 * Math.PI,
            high: expandedEndAngle + 2 * Math.PI
          });
        }

        if (annotationCopy.yOffset > maxYOffset) {
          maxYOffset = annotationCopy.yOffset;
        }
      }

      return annotationCopy;
    });
  for (const annotation of positioned) {
    annotation.yOffset = maxLevels ? (maxYOffset - annotation.yOffset) % maxLevels : maxYOffset - annotation.yOffset;
  }
  return { positioned, height: noHeight ? 0 : maxYOffset * totalAnnotationHeight + 0.5 * annotationHeight };
}

export const internalLabelFontSize = 11;

function fitInternalName(name: string, radius: number, height: number, angle: number, arrowheadType: string | undefined, measure: MeasureText) {
  // Text is centered on the whole path. Reserve the arrowhead at both ends
  // and measure on the shorter of the two possible text paths.
  const endInset = arrowheadType === 'NONE' ? 2 : 15;
  const available = (radius - height / 2) * angle - 2 * endInset;
  if (available <= 0) return undefined;
  const text = ellipsize(name, available, text => measure(text, internalLabelFontSize));
  return text && text !== '…' ? text : undefined;
}

// Keep the terminal hook readable at low scale without moving the actual end.
function primerSymbol(totalAngle: number, radius: number, forward: boolean, unit: number) {
  const visibleAngle = Math.max(totalAngle, mapPrimerStyle.minimumWidth * unit / radius);
  return { visibleAngle, hookRadius: radius + (forward ? 4 : -4) * unit,
    hookAngle: totalAngle - Math.min(visibleAngle, mapPrimerStyle.hookWidth * unit / radius) };
}

type Track = NonNullable<ReturnType<typeof layoutAnnotations>>;
export function layoutAnnotationTrack(props: DrawProps, track: Track, measure: MeasureText): AnnotationTrackLayout | null {
  if (props.annotationType === "cutsite") return layoutCutsiteAnnotations(props);
  const {
    annotationType, radius, noHover, isProtein, annotationHeight,
    noTitle, spaceBetweenAnnotations, showCicularViewInternalLabels, getColor,
    getAnnotationRadius, showLabels, annotationProps,
    rotationRadians, useCenter, addHeight, reverseAnnotations
  } = props;
  const totalAnnotationHeight = annotationHeight + spaceBetweenAnnotations;
  const labels: Record<string, Label> = {};
  const glyphs = track.positioned.map(annotation => {
    const { startAngle, centerAngle, locationAngles } = annotation;

    const titleText = noTitle ? '' : getAnnotationNameAndStartStopString(annotation, props.sequenceLength, isProtein);
    const classNames = getAnnotationClassnames(annotationType, annotation.overlapsSelf);
    const annotationRadius = getAnnotationRadius ? getAnnotationRadius(annotation, annotation.yOffset)
      : radius + annotation.yOffset * totalAnnotationHeight;
    const name = annotation.name ?? undefined;
    const internalNames = name && showLabels && showCicularViewInternalLabels && annotationType !== "primer" && annotationType !== "orf" && annotationType !== "dnaSequences"
      ? (locationAngles ?? [annotation]).map(angles => {
        const text = fitInternalName(name, annotationRadius, annotationHeight, angles.totalAngle, annotation.arrowheadType, measure);
        // Schematic overviews have no legend. Prefer an outside label to a short arc fragment.
        return props.overviewLabels && text !== name ? undefined : text;
      }) : [];
    const ellipsizedName = internalNames.reduce<string | undefined>((best, text) =>
      text && (text === name || text.length > (best?.length ?? 0)) ? text : best, undefined);
    if (showLabels && !ellipsizedName) {
      const labelColor =
        annotation.labelColor ||
        (annotationType === "primer" ? mapPrimerStyle.color : annotationType === "part" ? "#ac68cc" : "black");
      labels[String(annotation.id)] = {
        annotation: { id: annotation.id, drawingId: annotation.drawingId, name },
        annotationType,
        annotationCenterAngle: centerAngle,
        annotationCenterRadius: annotationRadius,
        text: annotationType === "primer" ? t("ove:mapPrimerLabel", { name, ...toDisplay(annotation.span, { length: props.sequenceLength, circular: true }) }) : name,
        id: annotation.id,
        title: titleText,
        className: classNames,
        fontStyle: "normal",
        color: labelColor
      };
    }
    const color = getColor ? getColor(annotation) : annotation.color || "#ac68cc";
    function segment(angles: RangeAngles, index?: number): AnnotationSegment {
      const containsLocations = index === undefined && !!locationAngles;
      if (annotationType === 'primer' && !annotationProps?.unit) throw new Error('A circular primer requires the drawing scale.');
      return {
        ...PositionAnnotationOnCircle({
          sAngle: useCenter ? centerAngle : angles.startAngle,
          eAngle: useCenter ? centerAngle : angles.endAngle,
          height: addHeight ? annotationRadius : undefined,
          forward: reverseAnnotations ? !annotation.forward : annotation.forward
        }),
        totalAngle: angles.totalAngle,
        flipText: shouldFlipText((annotationType === 'dnaSequences' ? startAngle : angles.centerAngle) + rotationRadians),
        ...(annotationProps?.unit && { primer: primerSymbol(angles.totalAngle, annotationRadius, !!annotation.forward, annotationProps.unit) }),
        containsLocations,
        ellipsizedName: containsLocations ? undefined : internalNames[index ?? 0],
        color: (index === undefined ? undefined : annotation.locations?.[index]?.color) ?? annotation.color ?? color
      };
    }
    const segments = [segment(annotation)];
    locationAngles?.forEach((angles, index) => segments.push(segment(angles, index)));
    const { drawingId, id, span, forward, mapPrimerAmbiguous, letter, sourceColor, arrowheadType, overlapsSelf } = annotation;
    return { annotation: { drawingId, id, span, forward, mapPrimerAmbiguous, letter, sourceColor, arrowheadType, overlapsSelf },
      annotationRadius, name, ellipsizedName, truncated: !!ellipsizedName && name !== ellipsizedName,
      titleText, classNames, segments };
  });
  return { annotationType, glyphs, labels, annotationHeight, annotationProps, noHover, noTitle };
}

// The sequence layer starts one inset beyond the cut layer. Its inner text centre
// is another inset out; each strand occupies one pitch around its centre.
export const detailOuterRadius = (radius: number, rows: number) => radius + 2 * letterInset + (rows - .5) * letterPitch;

// Cut sites share one level: keep the mature ordering/angles and skip feature-lane
// copies, per-site event closures and hidden internal-name layout entirely.
function layoutCutsiteAnnotations({ annotations, sequenceLength, radius, annotationHeight,
  showLabels, detailRows }: Pick<DrawProps, 'annotations' | 'sequenceLength' | 'radius' | 'annotationHeight' | 'showLabels' | 'detailRows'>): AnnotationTrackLayout | null {
  if (!annotations.length) return null;
  const glyphs: CutsiteGlyph[] = [], labels: Record<string, Label> = {};
  const outer = radius + 4;
  for (const annotation of sortBy(annotations, a => a.span ? a.span.start - a.span.end : 0)) {
    const { id, drawingId, enzyme, labelColor, upstreamTop, upstreamBottom } = annotation;
    if (id === undefined || drawingId === undefined) throw new Error('A circular cut-site glyph requires its annotation and drawing IDs.');
    const angle = positionCutsites(annotation, sequenceLength);
    const name = annotation.name || enzyme;
    if (showLabels) {
      labels[String(id)] = { annotation: { id, drawingId, name, top: annotation.top, boundary: annotation.boundary },
        annotationType: 'cutsite', id, annotationCenterAngle: angle,
        annotationCenterRadius: detailRows ? detailOuterRadius(radius, detailRows) : radius,
        text: name, className: getAnnotationClassnames('cutsite'), fontStyle: 'italic', color: labelColor || 'black',
        chip: true, goldenGate: isGoldenGateEnzyme(name) };
    }
    // Recognition-only sites have one overview mark but no strand ticks in detail.
    if (detailRows && !annotation.top && !annotation.boundary) continue;
    const common = { id, enzyme, labelColor, outerRadius: outer, forward: annotation.forward !== false, radius, height: annotationHeight };
    const bottom = annotation.bottom;
    glyphs.push({ ...common, drawingId, angle, clockwise: annotation.topBeforeBottom,
      bottomAngle: bottom ? boundaryAngle(bottom.position, sequenceLength) : undefined,
      complete: detailRows === 2 && !!bottom });
    if (upstreamTop && upstreamBottom) {
      glyphs.push({ ...common, drawingId: drawingId + ':upstream', clockwise: annotation.upstreamTopBeforeBottom,
        angle: boundaryAngle(upstreamTop.position, sequenceLength), bottomAngle: boundaryAngle(upstreamBottom.position, sequenceLength),
        complete: detailRows === 2 });
    }
  }
  // Overview cuts share one lane. Detail cuts instead have per-site SVG targets.
  const band = !detailRows && glyphs.length ? { inner: outer - annotationHeight, outer } : undefined;
  return { annotationType: "cutsite", glyphs, labels, detailRows, band };
}
