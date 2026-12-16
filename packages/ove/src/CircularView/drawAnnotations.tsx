import React from "react";
import { t } from "@molbench/i18n";
import { IntervalTree } from "node-interval-tree";
import { sortBy, noop, omit } from "lodash-es";
import { getRangeLength } from '@molbench/utils/coordinates';
import getRangeAngles from "./getRangeAnglesSpecial";
import getYOffset from "@molbench/core/editor/primerGeometry/getYOffset";
import { DrawingOverlayNodes } from "../drawing/OverlayContext.ts";
import PositionAnnotationOnCircle from "./PositionAnnotationOnCircle";
import getAnnotationNameAndStartStopString from "../utils/getAnnotationNameAndStartStopString";
import { isGoldenGateEnzyme } from "@molbench/core/editor/enzymeBadges";
import Feature from "./Feature";
import { DetailCuts, detailOuterRadius } from "./DetailCuts.tsx";
import CutsitePaths from "./CutsitePaths.tsx";
import { positionCutsites } from "./positionCutsites.ts";
import getAnnotationClassnames from "../utils/getAnnotationClassnames";

import type { Identifier } from "@molbench/protocol/schema";
import type { AngularRange, RangeAngles } from "./getRangeAnglesSpecial";
import type { AnnotationTitleInput } from "../utils/getAnnotationNameAndStartStopString";
import type { CutsiteGlyph } from "./CutsitePaths.tsx";

type FeatureProps = React.ComponentProps<typeof Feature>;
type MouseEvent = React.MouseEvent<SVGGElement>;
type AnnotationEvent = { event: MouseEvent; annotation: PaintAnnotation };
type AnnotationHandler = (value: AnnotationEvent) => void;
export type PaintAnnotation = AnnotationTitleInput & {
  id?: Identifier;
  drawingId?: string;
  color?: string;
  labelColor?: string;
  labelClassName?: string;
  highPriorityLabel?: boolean;
  className?: string;
  forward?: boolean;
  topSnipBeforeBottom?: boolean;
  upstreamTopBeforeBottom?: boolean;
  upstreamTopSnip?: number | null;
  upstreamBottomSnip?: number | null;
  frame?: number;
  letter?: string;
  sourceColor?: string;
  mapPrimerAmbiguous?: boolean;
  molbench_hidden?: boolean;
  arrowheadType?: FeatureProps["arrowheadType"];
  locations?: readonly (AngularRange & { color?: string })[];
  restrictionEnzyme?: { name?: string };
  paintOriginalAnnotation?: PaintAnnotation;
  onClick?: AnnotationHandler;
  onRightClick?: AnnotationHandler;
  onDoubleClick?: AnnotationHandler;
};
export type PositionedAnnotation = PaintAnnotation & RangeAngles & { yOffset: number };
export type GlyphProps = FeatureProps & {
  annotation?: PositionedAnnotation;
  isProtein?: boolean;
  showReverseSequence?: boolean;
  showDnaColors?: boolean;
  showSeqText?: boolean;
  viewportKey?: string;
};
export type Label = {
  annotation: PaintAnnotation;
  annotationType: string;
  id?: Identifier;
  annotationCenterAngle: number;
  annotationCenterRadius: number;
  text?: string;
  getText?: () => string | undefined;
  title?: string;
  className: string;
  highPriorityLabel?: boolean;
  onClick?: React.MouseEventHandler<SVGGElement>;
  onDoubleClick?: React.MouseEventHandler<SVGGElement>;
  onContextMenu?: React.MouseEventHandler<SVGGElement>;
  fontStyle: React.CSSProperties["fontStyle"];
  color: string;
  chip?: boolean;
  goldenGate?: boolean;
};
type BaseProps<A extends PaintAnnotation> = {
  annotations: readonly A[] | Readonly<Record<string, A>>;
  type: string;
  radius: number;
  annotationHeight: number;
  spaceBetweenAnnotations: number;
  sequenceLength: number;
  rotationRadians: number;
  readOnly?: boolean;
  isProtein?: boolean;
  noHover?: boolean;
  noTitle?: boolean;
  showCicularViewInternalLabels?: boolean;
  getColor?: (annotation: PositionedAnnotation) => string;
  useStartAngle?: boolean;
  onClick?: AnnotationHandler;
  onRightClicked?: AnnotationHandler;
  onDoubleClick?: AnnotationHandler;
  noHeight?: boolean;
  positionBy?: (annotation: A) => AngularRange;
  allOnSameLevel?: boolean;
  maxLevels?: number;
  getAnnotationRadius?: (annotation: PaintAnnotation, lane: number) => number;
  showLabels?: boolean;
  detailRows?: 1 | 2;
  hideAnnotation?: boolean;
  labelOptions?: Partial<Label>;
  annotationProps?: Partial<GlyphProps>;
  fontStyle?: React.CSSProperties["fontStyle"];
  reverseAnnotations?: boolean;
  Annotation?: React.ComponentType<GlyphProps>;
  addHeight?: boolean;
  useCenter?: boolean;
  perAnnotationProps?: (annotation: PositionedAnnotation) => Partial<GlyphProps>;
  passAnnotation?: boolean;
  onMouseLeave?: React.MouseEventHandler<SVGGElement>;
  onMouseOver?: React.MouseEventHandler<SVGGElement>;
};
type OtherAnnotationType = "feature" | "part" | "primer" | "orf" | "warning" | "assemblyPiece" | "lineageAnnotation" | "replacementLayer" | "deletionLayer" | "dnaSequences";
type CutsiteAnnotation = PaintAnnotation;
type CutsiteProps = BaseProps<CutsiteAnnotation> & { annotationType: "cutsite" };
export type DrawProps = BaseProps<PaintAnnotation> & { annotationType: OtherAnnotationType } | CutsiteProps;
type InnerProps = Omit<BaseProps<PaintAnnotation>, "annotations" | "positionBy" | "getAnnotationRadius" | "onClick" | "onDoubleClick"> & RangeAngles & {
  annotation: PositionedAnnotation;
  annotationType: OtherAnnotationType;
  id?: Identifier;
  annotationRadius: number;
  annotationColor: string;
  titleText: string;
  className?: string;
  classNames: string;
  ellipsizedName?: string;
  angleAdjust?: number;
  hovered?: boolean;
  selected?: boolean;
  onClick: React.MouseEventHandler<SVGGElement>;
  onDoubleClick: React.MouseEventHandler<SVGGElement>;
  onContextMenu: React.MouseEventHandler<SVGGElement>;
};

// Annotations arrive as native inclusive ranges from the application's drawing adapter.
function drawAnnotations(props: DrawProps) {
  if (props.annotationType === "cutsite") return drawCutsiteAnnotations(props);
  const {
    readOnly,
    annotationType,
    radius,
    noHover,
    isProtein,
    type,
    annotations,
    annotationHeight,
    noTitle,
    spaceBetweenAnnotations,
    sequenceLength,
    showCicularViewInternalLabels,
    // reverseAnnotations, //set true when drawing annotations that use the drawDirectedPiePiece function because that function returns things that need to be flipped
    // editorName,
    getColor,
    useStartAngle, //use the startAngle instead of the centerAngle to position the labels
    onClick = noop,
    noHeight,
    positionBy, //by default the annotation.start and annotation.end are used to position the annotation on the circle, but passing a function here gives an option to override that
    allOnSameLevel,
    maxLevels,
    getAnnotationRadius, //by default overlapping annotations are given different yOffsets. Setting this to true prevents that and positions all annotations on the same level (no y-offsets given). Cutsites for example just get drawn all on the same level
    onRightClicked = noop,
    onDoubleClick = noop,
    showLabels,
    hideAnnotation,
    // rotationRadians,
    labelOptions,
    annotationProps,
    fontStyle
    // isZoomedIn,
    // visibleAngleRange
  } = props;
  const totalAnnotationHeight = annotationHeight + spaceBetweenAnnotations;
  const featureITree = new IntervalTree<PositionedAnnotation & { low: number; high: number }>();
  let maxYOffset = 0;
  const svgGroup: React.ReactElement[] = [];
  const overlayNodes = new Map<string, React.ReactElement<{ hovered?: boolean; selected?: boolean }>>();
  const labels: Record<string, Label> = {};

  const visibleAnnotations = Object.values(annotations).filter(annotation => annotation.molbench_hidden !== true);
  if (!visibleAnnotations.length) return null;
  sortBy(visibleAnnotations, a => {
    return -getRangeLength(a, sequenceLength);
  })
    .map(annotation => {
      const { startAngle, endAngle, totalAngle, centerAngle, locationAngles } =
        getRangeAngles(
          positionBy ? positionBy(annotation) : annotation,
          sequenceLength
        );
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

        featureITree.insert({ ...annotationCopy, low: startAngle, high: expandedEndAngle });
        if (!spansOrigin) {
          // Index the next turn too, so origin-spanning annotations find the same overlaps.
          featureITree.insert({
            ...annotationCopy,
            low: startAngle + 2 * Math.PI,
            high: expandedEndAngle + 2 * Math.PI
          });
        }

        if (annotationCopy.yOffset > maxYOffset) {
          maxYOffset = annotationCopy.yOffset;
        }
      }

      return annotationCopy;
    })
    .forEach(function (annotation, index) {
      annotation.yOffset = maxLevels ? (maxYOffset - annotation.yOffset) % maxLevels : maxYOffset - annotation.yOffset;
      function _onClick(event: MouseEvent) {
        onClick && onClick({ event, annotation: annotation.paintOriginalAnnotation || annotation });
        annotation.onClick && annotation.onClick({ event, annotation });
      }
      function onContextMenu(event: MouseEvent) {
        onRightClicked({ event, annotation: annotation.paintOriginalAnnotation || annotation });
        if (annotation.onRightClick) {
          annotation.onRightClick({ event, annotation });
        }
      }
      function _onDoubleClick(event: MouseEvent) {
        onDoubleClick && onDoubleClick({ event, annotation: annotation.paintOriginalAnnotation || annotation });
        if (annotation.onDoubleClick) {
          annotation.onDoubleClick({ event, annotation });
        }
      }

      const {
        startAngle,
        totalAngle,
        centerAngle,
        locationAngles
      } = annotation;

      const titleText = getAnnotationNameAndStartStopString(annotation, {
        isProtein,
        readOnly
      });

      const classNames = getAnnotationClassnames(annotation, {
        viewName: "CircularView",
        type
      });

      const annotationRadius = getAnnotationRadius ? getAnnotationRadius(annotation, annotation.yOffset)
        : radius + annotation.yOffset * totalAnnotationHeight;
      const name =
        annotation.name ||
        (annotation.restrictionEnzyme && annotation.restrictionEnzyme.name);
      let ellipsizedName: string | undefined;
      let angleAdjust: FeatureProps["angleAdjust"];

      if (name && showCicularViewInternalLabels && annotationType !== "primer") {
        const getEllipsizedName = (totalAngle: number) => {
          let ellipsizedName;
          const arcLength =
            2 * Math.PI * (annotationRadius - annotationHeight) * totalAngle; //for arrowhead

          const annLength = Math.max(0, Math.floor(arcLength / 55 - 3));
          ellipsizedName = name.slice(0, annLength);
          if (ellipsizedName && ellipsizedName !== name) {
            if (ellipsizedName.length >= name.length - 2) {
              ellipsizedName = name;
            } else if (ellipsizedName.length > 3) {
              ellipsizedName += "..";
            } else {
              ellipsizedName = undefined;
            }
          }
          return ellipsizedName;
        };
        if (locationAngles) {
          annotation.locationAngles = locationAngles.map(l => {
            const en = getEllipsizedName(l.totalAngle);
            if (en && en.length > (ellipsizedName?.length || 0)) {
              ellipsizedName = en;
            }
            return {
              ...l,
              ellipsizedName: en
            };
          });
        } else {
          ellipsizedName = getEllipsizedName(totalAngle);
        }

      }
      if (showLabels && !ellipsizedName) {
        const labelColor =
          annotation.labelColor ||
          (annotationType === "primer" ? "#7e22ce" : annotationType === "part" ? "#ac68cc" : "black");
        //add labels to the exported label array (to be drawn by the label component)
        labels[String(annotation.id)] = {
          annotation,
          annotationType,
          annotationCenterAngle: useStartAngle ? startAngle : centerAngle,
          annotationCenterRadius: annotationRadius,
          text: annotationType === "primer" ? t("ove:mapPrimerLabel", { name, start: annotation.start + 1, end: annotation.end + 1 }) : name,
          id: annotation.id,
          title: titleText,
          className: `${classNames} ${annotation.labelClassName || ""}`,
          highPriorityLabel: annotation.highPriorityLabel,
          onClick: _onClick,
          onDoubleClick: _onDoubleClick,
          fontStyle: fontStyle || "normal",
          color: labelColor,
          onContextMenu,
          ...labelOptions
        };
      }
      if (!hideAnnotation) {
        const rest = omit(annotation, ["startAngle", "endAngle", "totalAngle", "centerAngle", "locationAngles"]);
        const _annotationProps = { ...annotationProps, ...rest };
        const annotationColor = getColor
          ? getColor(annotation)
          : annotation.color || "#ac68cc";
        DrawAnnotation.displayName = annotationType + "--- DrawAnnotation";
        const CompToUse = noHover ? DrawAnnotationInner : DrawAnnotation;
        const node = (
          <CompToUse
            {...{
              ...props,
              ...rest,
              ...annotation,
              angleAdjust,
              ellipsizedName,
              name,
              annotationHeight,
              annotationRadius,
              annotationType,
              isProtein,
              noTitle,
              titleText,
              classNames,
              onClick: _onClick,
              onDoubleClick: _onDoubleClick,
              onContextMenu,
              annotation,
              annotationColor,
              totalAngle,
              centerAngle,
              annotationProps: _annotationProps
            }}
            id={annotation.id}
            key={"veAnnotation-" + annotationType + index}
          />
        );
        svgGroup.push(node);
        if (!noHover) overlayNodes.set(String(annotation.drawingId ?? annotation.id), node);
      }
    });
  return {
    component: (
      <g
        className={"veAnnotations-" + annotationType}
        key={"veAnnotations-" + annotationType}
      >
        {svgGroup}
        <DrawingOverlayNodes nodes={overlayNodes} />
      </g>
    ),
    height: noHeight
      ? 0
      : maxYOffset * totalAnnotationHeight + 0.5 * annotationHeight,
    labels
  };
}

// Cut sites share one level: keep the mature ordering/angles and skip feature-lane
// copies, per-site event closures and hidden internal-name layout entirely.
function drawCutsiteAnnotations({ annotations, sequenceLength, positionBy, radius, annotationHeight,
  getAnnotationRadius, useStartAngle, showLabels, hideAnnotation, detailRows, fontStyle, labelOptions }: CutsiteProps) {
  const visible = Object.values(annotations).filter(annotation => annotation.molbench_hidden !== true);
  if (!visible.length) return null;
  const glyphs: CutsiteGlyph[] = [], labels: Record<string, Label> = {};
  for (const annotation of sortBy(visible, value => -getRangeLength(value, sequenceLength))) {
    const { startAngle, centerAngle } = getRangeAngles(positionBy ? positionBy(annotation) : annotation, sequenceLength);
    const annotationRadius = getAnnotationRadius ? getAnnotationRadius(annotation, 0) : radius;
    const name = annotation.name || annotation.restrictionEnzyme?.name;
    if (showLabels) {
      labels[String(annotation.id)] = { annotation, annotationType: "cutsite", id: annotation.id,
        annotationCenterAngle: useStartAngle ? startAngle : centerAngle,
        annotationCenterRadius: detailRows ? detailOuterRadius(annotationRadius, detailRows) : annotationRadius,
        getText: () => annotation.topSnipPosition != null ? t("ove:mapCutsiteLabel", { name, position: annotation.topSnipPosition }) : name,
        className: getAnnotationClassnames(annotation, { viewName: "CircularView", type: "cutsite" }) + " " + (annotation.labelClassName || ""),
        highPriorityLabel: annotation.highPriorityLabel, fontStyle: fontStyle || "normal", color: annotation.labelColor || "black",
        chip: true, goldenGate: isGoldenGateEnzyme(name), ...labelOptions };
    }
    if (!hideAnnotation) {
      if (annotation.id === undefined || annotation.drawingId === undefined) throw new Error('A circular cut-site glyph requires its annotation and drawing IDs.');
      // Two paired cleavages belong to one recognition annotation and one label.
      // Both ticks use the ordinary cut-site lane, color and visibility projection.
      for (const upstream of annotation.upstreamTopSnip != null && annotation.upstreamBottomSnip != null ? [false, true] : [false]) {
        const angles = upstream ? getRangeAngles(positionCutsites(annotation, true), sequenceLength) : { startAngle };
        const bottom = upstream ? annotation.upstreamBottomSnip : annotation.bottomSnipPosition;
        if (detailRows && annotation.topSnipPosition == null) continue;
        glyphs.push({ bottomAngle: bottom == null ? undefined : bottom * 2 * Math.PI / sequenceLength,
          clockwise: upstream ? annotation.upstreamTopBeforeBottom : annotation.topSnipBeforeBottom, id: annotation.id, drawingId: annotation.drawingId + (upstream ? ':upstream' : ''), enzyme: annotation.restrictionEnzyme?.name,
          labelColor: annotation.labelColor, angle: angles.startAngle,
          forward: annotation.forward !== false, radius: annotationRadius, height: annotationHeight });
      }
    }
  }
  return { component: <g className="veAnnotations-cutsite" key="veAnnotations-cutsite">{detailRows ? <DetailCuts glyphs={glyphs} rows={detailRows} /> : <CutsitePaths glyphs={glyphs} />}</g>, height: 0, labels };
}

export default drawAnnotations;

function DrawAnnotationInner({
  className,
  startAngle,
  endAngle,
  onClick,
  onDoubleClick,
  onContextMenu,
  titleText,
  classNames,
  locationAngles,
  annotation,
  reverseAnnotations,
  Annotation = Feature,
  totalAngle,
  annotationColor,
  isProtein,
  annotationRadius,
  annotationHeight,
  onMouseLeave,
  onMouseOver,
  annotationType,
  annotationProps,
  addHeight,
  noTitle,
  useCenter,
  centerAngle,
  perAnnotationProps,
  passAnnotation,
  ellipsizedName,
  angleAdjust,
  rotationRadians,
  hovered = false,
  selected = false
}: InnerProps) {
  const sharedProps = {
    style: noTitle ? undefined : { cursor: "pointer" },
    className: `${className} ${classNames}${hovered || selected ? " veAnnotationHovered" : ""}`,
    onContextMenu: onContextMenu,
    onClick: onClick,
    onDoubleClick: onDoubleClick,
    onMouseLeave,
    onMouseOver
  };
  function getInner(
    {
      startAngle,
      endAngle,
      totalAngle,
      isNotLocation,
      containsLocations,
      ellipsizedName: ellipsizedNameLocation
    }: Pick<RangeAngles, "startAngle" | "endAngle" | "totalAngle"> & { isNotLocation?: boolean; containsLocations?: boolean; ellipsizedName?: string },
    i?: number
  ) {
    const { transform, revTransform } = PositionAnnotationOnCircle({
      sAngle: useCenter ? centerAngle : startAngle,
      eAngle: useCenter ? centerAngle : endAngle,
      height: addHeight ? annotationRadius : undefined,
      forward: reverseAnnotations ? !annotation.forward : annotation.forward
    });
    return (
      <g
        data-drawing-hit={annotation.drawingId}
        data-annotation-id={annotation.paintOriginalAnnotation?.id ?? annotation.id}
        transform={transform}
        data-title={noTitle ? null : titleText}
        {...avoidOverlapWith}
        key={
          isNotLocation
            ? "notLocation"
            : "location--" + annotation.id + "--" + i
        }
        {...sharedProps}
      >
        {noTitle ? null : (
          <g style={{ display: "none" }}>
            {titleText}
          </g>
        )}
        <Annotation
          {...(passAnnotation && { annotation })}
          annotationType={annotationType}
          arrowheadType={annotation.arrowheadType}
          totalAngle={totalAngle}
          centerAngle={centerAngle}
          revTransform={revTransform}
          rotationRadians={rotationRadians}
          ellipsizedName={
            containsLocations ? ellipsizedNameLocation : ellipsizedName
          }
          locationNumber={i}
          angleAdjust={angleAdjust}
          color={annotationColor}
          isProtein={isProtein}
          containsLocations={containsLocations}
          radius={annotationRadius}
          annotationHeight={annotationHeight}
          {...annotationProps}
          {...(perAnnotationProps && perAnnotationProps(annotation))}
          {...(i !== undefined && annotation.locations?.[i]?.color != null && { color: annotation.locations[i].color })}
        />
      </g>
    );
  }
  return (
    <React.Fragment>
      {getInner({
        startAngle,
        endAngle,
        totalAngle,
        containsLocations: !!locationAngles
      })}
      {locationAngles && locationAngles.map(getInner)}
    </React.Fragment>
  );
}

const DrawAnnotation = React.memo(DrawAnnotationInner);

export const avoidOverlapWith = {
  "data-avoid": ".topLevelLabelGroup",
  "data-avoid-backup": ".veLabel.veAnnotationHovered"
};
