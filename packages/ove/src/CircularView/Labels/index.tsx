import { t, useTranslation } from "@molbench/i18n";
import polarToSpecialCartesian from "../utils/polarToSpecialCartesian.ts";
import relaxLabelAngles from "./relaxLabelAngles.ts";
import type { SourceLabel, LabelMember, LabelGroup, LabelGeometry, PositionedLabelGroup } from "./relaxLabelAngles.ts";
import { DrawingOverlayNodes } from "../../drawing/OverlayContext.ts";
import "./style.css";
import React from "react";
import { cloneDeep, clamp } from "lodash-es";
import { avoidOverlapWith } from "../drawAnnotations.tsx";
import { labelTextColor } from "@molbench/core/editor/cutsitePaint";

const labelText = (label: SourceLabel) => label.getText ? label.getText() : label.text;
const labelDisplayText = (label: SourceLabel) => {
  const text = labelText(label);
  return text === undefined ? t("ove:unlabeled") : text;
};

const fontWidthToFontSize = 1.75;

export const getTextLengthWithCollapseSpace = (text: string | undefined, collapseWhiteSpace = true) => {
  let displayText = text || "Unlabeled";
  if (collapseWhiteSpace) {
    displayText = displayText.replaceAll(
      /\s+/g,
      " "
    );
  }
  let len = displayText.length;
  // eslint-disable-next-line no-control-regex
  const nonEnInputReg = /[^\x00-\xff]+/g;
  const nonEnStrings =
  displayText.match(nonEnInputReg) || [];
  nonEnStrings.forEach(str => (len += str.length * 0.5));
  return len;
};

type LabelsProps = {
  labels?: readonly SourceLabel[];
  overviewDiameter?: number;
  extraSideSpace: number;
  isZoomedIn?: boolean;
  compactLabelViewport?: { width: number; height: number; camera: { width: number; height: number }; axisInsetPixels: number; radiusWithoutAxisInset: number };
  smartCircViewLabelRender?: boolean;
  radius: number;
  editorName?: string;
  noRedux?: boolean;
  rotationRadians: number;
  textScalingFactor: number;
  labelLineIntensity?: number;
  labelSize?: number;
  fontHeightMultiplier?: number;
  circularViewWidthVsHeightRatio: number;
};
type GroupStyleProps = Pick<LabelsProps, "editorName" | "noRedux" | "labelLineIntensity"> & {
  fontWidth: number;
  fontHeight: number;
  horizontalLimit: number;
  clearanceRadius?: number;
};
type DrawLabelGroupProps = Omit<GroupStyleProps, "horizontalLimit" | "clearanceRadius"> & {
  row: ReturnType<typeof fitLabelRow>;
  label: PositionedLabelGroup;
  labelAndSublabels: LabelMember[];
  multipleLabels: boolean;
  className?: string;
  onMouseLeave?: React.MouseEventHandler<SVGGElement>;
  onMouseOver?: React.MouseEventHandler<SVGGElement>;
  hovered?: boolean;
  selected?: boolean;
  id?: LabelMember["labelIds"];
  labelIds?: LabelMember["labelIds"];
  passHoveredId?: boolean;
  isLabelGroup?: boolean;
};
type DrawGroupedLabelsProps = GroupStyleProps & { groupedLabels: PositionedLabelGroup[] };

function Labels({
  labels = [],
  overviewDiameter,
  extraSideSpace,
  isZoomedIn,
  compactLabelViewport,
  smartCircViewLabelRender,
  radius: outerRadius,
  editorName,
  noRedux,
  rotationRadians,
  textScalingFactor,
  labelLineIntensity,
  labelSize = 8,
  fontHeightMultiplier = 2.4,
  circularViewWidthVsHeightRatio
}: LabelsProps) {
  if (!labels.length) {
    return {
      component: null,
      height: 15
    };
  }
  // Reserve screen space before packing. Dense tracks change the drawing radius,
  // not the on-screen type size or the number of rows that can fit vertically.
  const margin = overviewDiameter ? Math.max(overviewDiameter * .14, Math.min(84, overviewDiameter * .27) - extraSideSpace / 2) : 0;
  const overviewScale = overviewDiameter ? (overviewDiameter / 2 - margin) / outerRadius : 0;
  const labelPadding = overviewScale ? margin / overviewScale : 120;
  const viewport = !isZoomedIn && !smartCircViewLabelRender ? compactLabelViewport : undefined;
  const halfViewport = viewport ? Math.min(viewport.width, viewport.height) / 2 : 0;
  // In the inline viewBox, the axis inset spends a fixed part of the pixel radius.
  // Solve that fit without using the measured scale of the potentially compact drawing.
  const fullRingScale = viewport
    ? Math.max(0, halfViewport - viewport.axisInsetPixels) / (viewport.radiusWithoutAxisInset + labelPadding)
    : 1;
  const originalOuterRadius = viewport && fullRingScale > 0
    ? viewport.radiusWithoutAxisInset + viewport.axisInsetPixels / fullRingScale
    : outerRadius;
  outerRadius = originalOuterRadius;
  outerRadius += smartCircViewLabelRender ? 10 : 25;
  const radius = outerRadius;
  const outerPointRadius = outerRadius - 20;
  //we don't want the labels to grow too large on large screen devices,
  //so we start to decrease the fontWidth if the textScalingFactor is less than 1
  const fontWidth = overviewScale ? 12 / fontWidthToFontSize / overviewScale : labelSize * (textScalingFactor < 1 ? textScalingFactor : 1);

  const fontHeight = fontWidth * clamp(fontHeightMultiplier, 1.5, 3.5);

  const positionLabel = (label: LabelGroup) => {
      const {
        annotationCenterAngle: _annotationCenterAngle,
        annotationCenterRadius
      } = label;
      const annotationCenterAngle =
        _annotationCenterAngle + (rotationRadians || 0);
      return Object.assign(label, {
        //three points define the label:
        innerPoint: {
          ...polarToSpecialCartesian(
            annotationCenterRadius,
            annotationCenterAngle
          ),
          radius: annotationCenterRadius,
          angle: annotationCenterAngle
        },
        truncatedInnerPoint: {
          ...polarToSpecialCartesian(
            outerPointRadius - 15,
            annotationCenterAngle
          ),
          radius: outerPointRadius - 15,
          angle: annotationCenterAngle
        },
        outerPoint: {
          ...polarToSpecialCartesian(outerPointRadius, annotationCenterAngle),
          radius: outerPointRadius,
          angle: annotationCenterAngle
        },
        ...polarToSpecialCartesian(radius, annotationCenterAngle),
        radius: radius + 10,
        angle: annotationCenterAngle
      });
  };

  const compactPadding = 36;
  const compactIds = () => [...new Set([...labels].sort((a, b) => a.annotationCenterAngle - b.annotationCenterAngle)
    .flatMap(label => label.annotation?.drawingId ? [label.annotation.drawingId] : []))];

  if (viewport && (fontWidth * fontWidthToFontSize * fullRingScale < 10 || fontHeight * 0.92 * fullRingScale < 14)) {
    const ids = compactIds();
    if (ids.length) return { component: null, height: compactPadding, compactLabelIds: ids };
  }

  let maxRadius = 1;
  // Leave room for the chip outlines in addition to the text row.
  const rowSpacing = fontHeight + 5;
  const groupedLabels = relaxLabelAngles(labels, rowSpacing, outerRadius, positionLabel,
    overviewScale ? originalOuterRadius + labelPadding - rowSpacing : undefined)
    .filter(l => !!l)
    .map(originalLabel => {
      if (smartCircViewLabelRender) {
        const newR = Math.sqrt(
          Math.pow(
            Math.abs(originalLabel.x) +
              Math.max(0, labelDisplayText(originalLabel).length * 11 - extraSideSpace / 2),
            2
          ) + Math.pow(Math.abs(originalLabel.y), 2)
        );

        if (newR > maxRadius) maxRadius = newR;
      }
      //we need to search the labelGroup to see if any of the sub labels are highPriorityLabels
      //if they are, they should take precedence as the main group identifier
      if (originalLabel.highPriorityLabel) {
        //if the originalLabel is a highPriorityLabel, just return it
        return originalLabel;
      }

      const _highPrioritySublabel = originalLabel.labelAndSublabels.find(
        l => l.highPriorityLabel
      );
      if (_highPrioritySublabel) {
        const highPrioritySublabel = cloneDeep(_highPrioritySublabel);
        //there is a high priority sub label, so we need to return it
        // but first we need to give it the sub-labels

        const positionedSublabel = Object.assign(highPrioritySublabel, {
          angle: originalLabel.angle,
          annotationCenterAngle: originalLabel.annotationCenterAngle,
          annotationCenterRadius: originalLabel.annotationCenterRadius,
          innerPoint: originalLabel.innerPoint,
          labelAndSublabels: originalLabel.labelAndSublabels,
          labelIds: originalLabel.labelIds,
          outerPoint: originalLabel.outerPoint,
          radius: originalLabel.radius,
          truncatedInnerPoint: originalLabel.truncatedInnerPoint,
          x: originalLabel.x,
          y: originalLabel.y
        });

        const previousMember: LabelMember = originalLabel;
        delete previousMember.labelAndSublabels;
        return positionedSublabel;
      }
      return originalLabel;
    });

  const height = smartCircViewLabelRender ? Math.min(105, maxRadius - originalOuterRadius) : labelPadding;
  const horizontalLimit = (isZoomedIn ? outerRadius + 90 : originalOuterRadius + height) *
    Math.max(1, circularViewWidthVsHeightRatio) - 8;

  // Inline rows may still be readable in shallow maps yet extend underneath the camera toolbar.
  if (viewport && groupedLabels.some(label => {
    const rowTop = viewport.height / 2 + (label.y - fontHeight / 2 - 3) * fullRingScale;
    if (rowTop >= viewport.camera.height) return false;
    const multiple = label.labelAndSublabels.length > 1;
    const row = fitLabelRow(label, multiple, fontWidth, fontHeight, horizontalLimit, originalOuterRadius + 10);
    const rowLeft = viewport.width / 2 + (row.groupX - 6) * fullRingScale;
    return rowLeft < viewport.camera.width;
  })) {
    const ids = compactIds();
    if (ids.length) return { component: null, height: compactPadding, compactLabelIds: ids };
  }

  return {
    component: (
      <g
        key="veLabels"
        className="veLabels ve-monospace-font"
        transform={`rotate(-${(rotationRadians * 180) / Math.PI})`}
      >
        <DrawGroupedLabels
          {...{
            editorName,
            noRedux,
            groupedLabels,
            fontWidth,
            fontHeight,
            horizontalLimit,
            clearanceRadius: isZoomedIn ? undefined : originalOuterRadius + 10,
            labelLineIntensity
          }}
        />
      </g>
    ),

    height
  };
}
export default Labels;

function fitLabelRow(label: PositionedLabelGroup, multipleLabels: boolean, fontWidth: number, fontHeight: number,
  horizontalLimit: number, clearanceRadius: number | undefined) {
  const fullText = labelDisplayText(label);
  const labelOnLeft = label.angle > Math.PI;
  const groupCount = "+" + (label.labelAndSublabels.length - 1);
  const groupBadgeWidth = multipleLabels ? (groupCount.length + 1) * fontWidth + 10 : 0;
  const groupPrefixWidth = multipleLabels ? groupBadgeWidth + 4 : 0;
  const inkPadding = multipleLabels ? 0 : label.chip ? 6 : 2;
  // The nearest edge of the whole row (including chips) must clear the ring and the opposite row.
  // Use the final packed Y, not the original radial X of an annotation moved to another row.
  const nearestY = Math.max(0, Math.abs(label.y) - fontHeight / 2 - 3);
  const ringEdge = Math.sqrt(Math.max(0, (clearanceRadius ?? 0) ** 2 - nearestY ** 2));
  const widthOf = (value: string) => value ? getTextLengthWithCollapseSpace(value) * fontWidth : 0;
  const normalized = fullText.replaceAll(/\s+/g, " ");
  const textLimit = horizontalLimit - groupPrefixWidth - inkPadding * 2;
  const naturalX = Math.abs(label.x);
  const anchor = clearanceRadius === undefined ? naturalX
    : Math.max(6, ringEdge, Math.min(naturalX, textLimit - widthOf(normalized)));
  const budget = textLimit - anchor;
  let text = normalized;
  if (widthOf(text) > budget) {
    let prefix = "";
    for (const char of normalized) {
      if (widthOf(prefix + char + "…") > budget) break;
      prefix += char;
    }
    text = widthOf("…") <= budget ? prefix + "…" : "";
  }
  const labelLength = widthOf(text);
  const labelXStart = labelOnLeft ? -anchor - inkPadding - labelLength : anchor + inkPadding;
  const groupX = labelOnLeft ? labelXStart - groupPrefixWidth : labelXStart;
  const leaderEnd = { x: labelOnLeft ? -anchor : anchor, y: label.y };
  return { fullText, text, labelLength, labelXStart, groupCount, groupBadgeWidth, groupPrefixWidth, groupX, leaderEnd };
}

function DrawLabelGroup({
  className,
  label,
  labelAndSublabels,
  fontWidth,
  fontHeight,
  row,
  labelLineIntensity,
  multipleLabels,
  hovered = false,
  selected = false
  // isIdHashmap,
}: DrawLabelGroupProps) {
  const { t } = useTranslation("ove");
  const { fullText, text, labelLength, labelXStart, groupCount, groupBadgeWidth, groupPrefixWidth, groupX, leaderEnd } = row;
  const textYStart = label.y + fontHeight / 2;

  const labelClass = ` veLabelText veLabel veCircularViewLabelText clickable ${label.color} `;

  if (multipleLabels) {
    const hits = labelAndSublabels.map(item => item.annotation?.drawingId).filter(Boolean);
    const badgeTop = textYStart - fontHeight * 0.78;
    const badgeHeight = fontHeight * 0.92;
    return <g>
      {LabelLine([label.innerPoint, label.outerPoint, leaderEnd], { style: { opacity: labelLineIntensity, stroke: label.color || "black" } })}
      {/* Paper cannot click the badge; data-drawing-group lets the print adapter read this computed group without re-deriving it. */}
      <g className="veCircularLabelGroup" role="button" tabIndex={0} aria-haspopup="menu" aria-expanded="false" aria-label={t("ove:annotationGroup.expand", { count: hits.length })} data-drawing-group={JSON.stringify(hits)} data-drawing-group-name={fullText}>
        <rect className="veCircularLabelGroupBadge" x={groupX} y={badgeTop}
          width={groupBadgeWidth} height={badgeHeight} rx={badgeHeight / 2} />
        <text x={groupX + 5} y={textYStart} className="veCircularLabelGroupCount"
          style={{ fontSize: fontWidth * fontWidthToFontSize }}>{groupCount}</text>
        <g transform={`translate(${groupX + groupBadgeWidth - fontWidth * 0.65}, ${badgeTop + badgeHeight / 2})`}>
          <path className="veCircularLabelGroupArrow" d={`M ${-fontWidth * 0.22} ${-fontWidth * 0.32} L ${fontWidth * 0.3} 0 L ${-fontWidth * 0.22} ${fontWidth * 0.32} Z`} />
        </g>
      </g>
      <text x={groupX + groupPrefixWidth} y={textYStart} className={labelClass}
        data-drawing-hit={label.annotation?.drawingId} data-title={label.title || fullText}
        textLength={labelLength} lengthAdjust="spacingAndGlyphs"
        style={{ fill: label.color || "black", fontSize: fontWidth * fontWidthToFontSize }}>{text}</text>
    </g>;
  }

    //DRAW A SINGLE LABEL
    // Cut-site names paint as a solid enzyme-coloured block behind the existing label
    // box: the packing numbers above stay untouched. Golden Gate enzymes get a double
    // hairline inside the block; hover/selection adds an outer ring on top of it.
    const chip = !!label.chip;
    const chipInk = label.textColor || (chip ? labelTextColor(label.color) : "#000000");
    const chipTop = textYStart - fontHeight * 0.78;
    const chipHeight = fontHeight * 0.92;
    const emphasisWidth = selected ? 2 : 1;
    const content = [
      <g {...{ hidden: true }} style={{ display: "none" }} key="labeltitle">
        {label.title || fullText}
      </g>,
      chip && (
        <React.Fragment key="chip">
          {label.goldenGate && (
            <rect
              data-map-chip-golden-gate={label.id}
              x={labelXStart - 5}
              y={chipTop - 2}
              width={labelLength + 10}
              height={chipHeight + 4}
              rx={4.5}
              fill="none"
              stroke={label.color}
              strokeWidth={1}
              strokeDasharray="2 1.6"
              pointerEvents="none"
            />
          )}
          <rect
            data-map-chip={label.id}
            x={labelXStart - 3}
            y={chipTop}
            width={labelLength + 6}
            height={chipHeight}
            rx={3}
            fill={label.color}
            pointerEvents="none"
          />
          {(hovered || selected) && (
            <rect
              data-map-chip-emphasis={label.id}
              x={labelXStart - 4.5}
              y={chipTop - 1.5}
              width={labelLength + 9}
              height={chipHeight + 3}
              rx={4.5}
              fill="none"
              stroke={chipInk}
              strokeWidth={emphasisWidth}
              pointerEvents="none"
            />
          )}
        </React.Fragment>
      ),
      <text
        key="text"
        data-annotation-id={!multipleLabels ? label.annotation?.paintOriginalAnnotation?.id ?? label.annotation?.id : undefined}
        data-title={label.title || fullText}
        {...avoidOverlapWith}
        x={labelXStart}
        textLength={labelLength}
        lengthAdjust="spacingAndGlyphs"
        className={
          labelClass + label.className + (hovered ? " veAnnotationHovered" : "")
        }
        y={textYStart}
        style={{
          fontSize: fontWidth * fontWidthToFontSize,
          fontStyle: label.fontStyle,
          fill: chip ? chipInk : label.color || "black"
        }}
      >
        {text}
      </text>,
      LabelLine(
        [
          label.innerPoint,
          // hovered || label.annotationType === "part" //because parts live on the outside of the sequence, we don't need to show the truncated point, we can just point to them directly
          //   ? label.innerPoint
          //   : label.truncatedInnerPoint,
          label.outerPoint,
          leaderEnd
        ],
        hovered
          ? { style: { opacity: 1, stroke: label.color || "black" }, strokeWidth: 2 }
          : { style: { opacity: labelLineIntensity, stroke: label.color || "black" } }
      )
    ];

  return <g data-drawing-hit={label.annotation?.drawingId} data-title={label.title || fullText}>{content}</g>;
}

function LabelLine(pointArray: readonly Pick<LabelGeometry, "x" | "y">[], options: React.SVGProps<SVGPolylineElement>) {
  let points = "";
  pointArray.forEach(function ({ x, y }) {
    if (!x && x !== 0) return;
    points += `${x},${y} `;
  });
  return (
    <React.Fragment key="labelLine">
      <polyline
        key="polyline-long"
        {...{
          points,
          stroke: "black",
          fill: "none",
          strokeWidth: 1,
          className: "veLabelLine",
          ...options
        }}
      />
    </React.Fragment>
  );
}

const DrawGroupedLabels = function DrawGroupedLabelsInner({
  groupedLabels,
  horizontalLimit,
  clearanceRadius,
  fontWidth,
  noRedux,
  fontHeight,
  editorName,
  labelLineIntensity
}: DrawGroupedLabelsProps) {
  const overlayNodes = new Map<string, React.ReactElement<{ hovered?: boolean; selected?: boolean }>>();
  const nodes = groupedLabels.map(function (label, i) {
    const { labelAndSublabels, labelIds } = label;
    const multipleLabels = labelAndSublabels.length > 1;
    const node = (
      <DrawLabelGroup
        key={i}
        id={labelIds}
        {...{
          label,
          noRedux,
          passHoveredId: true, //needed to get the hoveredId
          isLabelGroup: true,
          className: "DrawLabelGroup",
          multipleLabels,
          labelAndSublabels,
          labelIds,
          row: fitLabelRow(label, multipleLabels, fontWidth, fontHeight, horizontalLimit, clearanceRadius),
          fontWidth,
          editorName,
          fontHeight,
          labelLineIntensity
        }}
      />
    );
    if (!multipleLabels) overlayNodes.set(String(label.annotation?.drawingId ?? label.id), node);
    return node;
  });
  return <>{nodes}<DrawingOverlayNodes nodes={overlayNodes} /></>;
};
