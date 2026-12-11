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
  extraSideSpace: number;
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
  condenseOverflowingXLabels?: boolean;
};
type GroupStyleProps = Pick<LabelsProps, "editorName" | "noRedux" | "circularViewWidthVsHeightRatio" | "labelLineIntensity"> & {
  fontWidth: number;
  fontHeight: number;
  outerRadius: number;
  condenseOverflowingXLabels: boolean;
};
type DrawLabelGroupProps = GroupStyleProps & {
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
  extraSideSpace,
  smartCircViewLabelRender,
  radius: outerRadius,
  editorName,
  noRedux,
  rotationRadians,
  textScalingFactor,
  labelLineIntensity,
  labelSize = 8,
  fontHeightMultiplier = 2.4,
  circularViewWidthVsHeightRatio, //width of the circular view
  condenseOverflowingXLabels = true //set to true to make labels tha
}: LabelsProps) {
  if (!labels.length) {
    return {
      component: null,
      height: 15
    };
  }
  const originalOuterRadius = outerRadius;
  outerRadius += smartCircViewLabelRender ? 10 : 25;
  const radius = outerRadius;
  const outerPointRadius = outerRadius - 20;
  //we don't want the labels to grow too large on large screen devices,
  //so we start to decrease the fontWidth if the textScalingFactor is less than 1
  const fontWidth = labelSize * (textScalingFactor < 1 ? textScalingFactor : 1);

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

  let maxRadius = 1;
  const groupedLabels = relaxLabelAngles(labels, fontHeight, outerRadius, positionLabel)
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
            circularViewWidthVsHeightRatio,
            fontWidth,
            fontHeight,
            condenseOverflowingXLabels,
            outerRadius,
            labelLineIntensity
          }}
        />
      </g>
    ),
    //we use the <use> tag to position the hovered label group at the top of the stack
    //point events: none is to fix a click bug..
    //http://stackoverflow.com/questions/24078524/svg-click-events-not-firing-bubbling-when-using-use-element
    height: smartCircViewLabelRender
      ? Math.min(105, maxRadius - originalOuterRadius)
      : 120
  };
}
export default Labels;

function DrawLabelGroup({
  className,
  label,
  labelAndSublabels,
  fontWidth,
  noRedux,
  fontHeight,
  outerRadius,
  onMouseLeave,
  onMouseOver,
  editorName,
  circularViewWidthVsHeightRatio,
  condenseOverflowingXLabels,
  labelLineIntensity,
  // labelIds,
  multipleLabels,
  hovered = false,
  selected = false
  // isIdHashmap,
}: DrawLabelGroupProps) {
  const { t } = useTranslation("ove");
  const fullText = labelDisplayText(label);
  let text = fullText;

  let groupLabelXStart;
  const groupCount = "+" + (labelAndSublabels.length - 1);
  const groupBadgeWidth = multipleLabels ? (groupCount.length + 1) * fontWidth + 10 : 0;
  const groupPrefixWidth = multipleLabels ? groupBadgeWidth + 4 : 0;
  const labelLength = getTextLengthWithCollapseSpace(text) * fontWidth + groupPrefixWidth;

  const labelOnLeft = label.angle > Math.PI;
  let labelXStart = label.x - (labelOnLeft ? labelLength : 0);
  const maxDistance =
    (outerRadius + 90) * Math.max(1, circularViewWidthVsHeightRatio);
  if (condenseOverflowingXLabels) {
    const distancePastBoundary =
      Math.abs(label.x + (labelOnLeft ? -labelLength : labelLength)) -
      maxDistance;

    if (distancePastBoundary > 0) {
      const numberOfCharsToChop =
        Math.ceil(distancePastBoundary / fontWidth) + 2;
      text = text.slice(0, -numberOfCharsToChop) + "..";
      groupLabelXStart =
        labelXStart +
        (labelOnLeft ? distancePastBoundary : -distancePastBoundary);
      labelXStart += labelOnLeft ? distancePastBoundary : 0;
    }
  }
  const dy = fontHeight;
  const textYStart = label.y + dy / 2;

  //if label xStart or label xEnd don't fit within the canvas, we need to shorten the label..
  let content;
  const labelClass = ` veLabelText veLabel veCircularViewLabelText clickable ${label.color} `;

  if (multipleLabels) {
    const hits = labelAndSublabels.map(item => item.annotation?.drawingId).filter(Boolean);
    const groupX = groupLabelXStart ?? labelXStart;
    const badgeTop = textYStart - fontHeight * 0.78;
    const badgeHeight = fontHeight * 0.92;
    return <g>
      {LabelLine([label.innerPoint, label.outerPoint, label], { style: { opacity: labelLineIntensity, stroke: label.color || "black" } })}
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
    content = [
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
        textLength={getTextLengthWithCollapseSpace(text) * fontWidth}
        lengthAdjust="spacing"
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
          label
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
  circularViewWidthVsHeightRatio,
  fontWidth,
  noRedux,
  fontHeight,
  condenseOverflowingXLabels,
  outerRadius,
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
          circularViewWidthVsHeightRatio,
          fontWidth,
          editorName,
          fontHeight,
          condenseOverflowingXLabels,
          outerRadius,
          labelLineIntensity
        }}
      />
    );
    if (!multipleLabels) overlayNodes.set(String(label.annotation?.drawingId ?? label.id), node);
    return node;
  });
  return <>{nodes}<DrawingOverlayNodes nodes={overlayNodes} /></>;
};
