import { t } from "@molbench/i18n/runtime";
import { clamp } from "lodash-es";
import { mapCountBadge } from "@molbench/core/editor/annotationLabelLayout";
import { labelText, type Label } from "../annotationLayout.ts";
import polarToSpecialCartesian from "../polarToSpecialCartesian.ts";
import relaxLabelAngles, { type PositionedLabelGroup } from "./relaxLabelAngles.ts";
import { ellipsize, type MeasureText } from '../centerNameFit.ts';

export type LabelLayoutOptions = {
  measure: MeasureText;
  paper?: boolean;
  language?: string;
  labels: readonly Label[];
  overviewLabels?: boolean;
  isZoomedIn?: boolean;
  compactLabelViewport?: { width: number; height: number; camera: { width: number; height: number } };
  scale: number;
  labelPadding: number;
  radius: number;
  rotationRadians: number;
  textScalingFactor: number;
  labelLineIntensity?: number;
  labelSize?: number;
  fontHeightMultiplier?: number;
  width: number;
};

export type LabelRow = ReturnType<typeof fitLabelRow>;
export type LabelLayout = {
  compactLabelIds?: readonly string[];
  rows: readonly LabelRow[];
  rotationRadians: number;
  fontWidth: number;
  fontSize: number;
  labelLineIntensity?: number;
};
export function layoutLabels({
  labels, measure, paper, language,
  overviewLabels,
  scale: fullRingScale,
  labelPadding,
  isZoomedIn,
  compactLabelViewport,
  radius,
  rotationRadians,
  textScalingFactor,
  labelLineIntensity,
  labelSize = 8,
  fontHeightMultiplier = 2.4,
  width
}: LabelLayoutOptions): LabelLayout {
  const viewport = isZoomedIn ? undefined : compactLabelViewport;
  const outerRadius = radius + 25;
  const outerPointRadius = outerRadius - 20;
  const requested = labelSize * Math.min(textScalingFactor, 1) * 1.75;
  const fontSize = overviewLabels ? 12 / fullRingScale : paper ? Math.max(12 / fullRingScale, requested) : requested;
  const fontWidth = fontSize / 1.75;
  const widthOf = (text: string) => measure(text, fontSize);
  const fontHeight = fontWidth * clamp(fontHeightMultiplier, 1.5, 3.5);
  const style = { rotationRadians, fontWidth, fontSize, labelLineIntensity };

  const positionLabel = (members: Label[]) => {
    const { annotationCenterAngle, annotationCenterRadius } = members[0];
    const angle = annotationCenterAngle + (rotationRadians || 0);
    return {
      members,
      angle,
      innerPoint: polarToSpecialCartesian(annotationCenterRadius, angle),
      outerPoint: polarToSpecialCartesian(outerPointRadius, angle),
      ...polarToSpecialCartesian(outerRadius, angle)
    };
  };
  const compactIds = () => [...new Set([...labels].sort((a, b) => a.annotationCenterAngle - b.annotationCenterAngle)
    .flatMap(label => label.annotation?.drawingId ? [label.annotation.drawingId] : []))];

  if (viewport && (fontSize * fullRingScale < 10 || fontHeight * 0.92 * fullRingScale < 14)) {
    const ids = compactIds();
    if (ids.length) return { ...style, rows: [], compactLabelIds: ids };
  }

  // Leave room for the chip outlines in addition to the text row.
  const rowSpacing = fontHeight + 5;
  const groupedLabels = relaxLabelAngles(labels, rowSpacing, outerRadius, positionLabel,
    overviewLabels || paper ? radius + labelPadding - rowSpacing : undefined);
  const horizontalLimit = width / (2 * fullRingScale) - 8;
  const clearanceRadius = isZoomedIn ? undefined : radius + 10;
  const rows: LabelRow[] = [];
  for (const group of groupedLabels) {
    const row = fitLabelRow(group, fontWidth, fontHeight, horizontalLimit, clearanceRadius, widthOf, paper, language);
    // Inline rows can be readable but hidden by the camera toolbar in shallow maps.
    if (viewport) {
      const rowTop = viewport.height / 2 + (group.y - fontHeight / 2 - 3) * fullRingScale;
      const rowLeft = viewport.width / 2 + (row.groupX - 6) * fullRingScale;
      if (rowTop < viewport.camera.height && rowLeft < viewport.camera.width) {
        const ids = compactIds();
        if (ids.length) return { ...style, rows: [], compactLabelIds: ids };
      }
    }
    rows.push(row);
  }
  return { ...style, rows };
}

function fitLabelRow(group: PositionedLabelGroup, fontWidth: number, fontHeight: number,
  horizontalLimit: number, clearanceRadius: number | undefined, widthOf: (text: string) => number, paper?: boolean, language?: string) {
  const { members, innerPoint, outerPoint } = group;
  const label = members[0];
  const fullText = labelText(label) ?? t("ove:unlabeled", { lng: language });
  const multipleLabels = members.length > 1;
  const labelOnLeft = group.angle > Math.PI;
  const groupCount = "+" + (members.length - 1);
  const groupBadgeWidth = multipleLabels ? widthOf(groupCount) + fontWidth + 2 * mapCountBadge.padding : 0;
  const groupPrefixWidth = multipleLabels ? groupBadgeWidth + mapCountBadge.gap : 0;
  const inkPadding = multipleLabels ? 0 : label.chip ? 6 : 2;
  // The nearest edge of the whole row (including chips) must clear the ring and the opposite row.
  // Use the final packed Y, not the original radial X of an annotation moved to another row.
  const nearestY = Math.max(0, Math.abs(group.y) - fontHeight / 2 - 3);
  const ringEdge = Math.sqrt(Math.max(0, (clearanceRadius ?? 0) ** 2 - nearestY ** 2));
  const normalized = fullText.replaceAll(/\s+/g, " ");
  const textLimit = horizontalLimit - groupPrefixWidth - inkPadding * 2;
  const naturalX = Math.abs(group.x);
  // Packed rows can extend far beyond the ring. Keep their leaders on the
  // ring side of the text column rather than cutting across earlier rows.
  const column = paper && Math.abs(group.y - outerPoint.y) > fontHeight ? Math.abs(outerPoint.x) + fontWidth : 0;
  const anchor = Math.max(6, column, ringEdge, Math.min(naturalX, textLimit - widthOf(normalized)));
  const budget = textLimit - anchor;
  const text = ellipsize(normalized, budget, widthOf);
  const labelLength = widthOf(text);
  const labelXStart = labelOnLeft ? -anchor - inkPadding - labelLength : anchor + inkPadding;
  const groupX = labelOnLeft ? labelXStart - groupPrefixWidth : labelXStart;
  // A zoomed row pushed in from the viewport edge can sit directly above its leader.
  // End at the underside instead of drawing back through the text to its near edge.
  const bottom = group.y + fontHeight * .64 + 2;
  const leaderEnd = clearanceRadius === undefined && Math.abs(outerPoint.x) > anchor && outerPoint.y > bottom
    ? { x: clamp(outerPoint.x, groupX, groupX + groupPrefixWidth + labelLength), y: bottom }
    : { x: labelOnLeft ? -anchor : anchor, y: group.y };
  const textYStart = group.y + fontHeight * .32;
  const hits = members.flatMap(member => member.annotation.drawingId ? [member.annotation.drawingId] : []);
  return {
    label, members, hits, multipleLabels, innerPoint, outerPoint, leaderEnd,
    fullText, text, labelLength, labelXStart: groupX + groupPrefixWidth, textYStart,
    groupCount, groupBadgeWidth, groupX, boxTop: textYStart - fontHeight * 0.78, boxHeight: fontHeight * 0.92
  };
}
