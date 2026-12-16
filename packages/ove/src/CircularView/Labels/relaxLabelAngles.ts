import type drawAnnotations from "../drawAnnotations.tsx";
import type polarToSpecialCartesian from "../utils/polarToSpecialCartesian.ts";

export type SourceLabel = NonNullable<ReturnType<typeof drawAnnotations>>["labels"][string];
type Point = ReturnType<typeof polarToSpecialCartesian> & { radius: number; angle: number };
export type LabelGeometry = {
  x: number;
  y: number;
  radius: number;
  angle: number;
  innerPoint: Point;
  outerPoint: Point;
  truncatedInnerPoint: Point;
};
export type LabelMember = SourceLabel & Partial<LabelGeometry> & {
  labelIds: Record<string, boolean>;
  labelAndSublabels?: LabelMember[];
  textColor?: string;
};
export type LabelGroup = LabelMember & { labelAndSublabels: LabelMember[] };
export type PositionedLabelGroup = LabelGroup & LabelGeometry;

export default relaxLabelAngles;

function normalizeAngle(angle: number) {
  if (angle > Math.PI * 2) {
    return angle - Math.PI * 2;
  } else if (angle < 0) {
    return angle + Math.PI * 2;
  } else {
    return angle;
  }
}

//this pure function allows the labels to spread out around the circle
//and groups overlapping labels together if necessary
function relaxLabelAngles(
  _labelPoints: readonly SourceLabel[],
  spacing: number,
  maxradius: number,
  positionLabel: (label: LabelGroup) => PositionedLabelGroup,
  overviewLastRow?: number
) {
  const maxLabelsPerQuadrant = Math.floor(maxradius / spacing) + 4;
  // Packing mutates only layout/grouping state, never the immutable annotation metadata.
  let labels = _labelPoints.map(label => {
    const copy: LabelMember = { ...label, labelIds: { [String(label.id)]: true } };
    return Object.assign(copy, { labelAndSublabels: [copy] });
  });
  if (overviewLastRow !== undefined) {
    // Near-coincident feature leaders are indistinguishable in a small overview.
    // Keep recorded cuts and primers out of feature buckets.
    const features = labels.filter(label => label.annotationType === "feature");
    labels = [...combineLabels(features, Math.ceil(2 * Math.PI * maxradius / (spacing / 4))),
      ...labels.filter(label => label.annotationType !== "feature")];
  } else if (labels.length > maxLabelsPerQuadrant * 4) {
    //group overlapping labels together
    labels = combineLabels(labels, maxLabelsPerQuadrant * 4);
  }
  // Only bucket representatives consume geometry; every member keeps its real identity.
  const positionedLabels = labels.map(positionLabel);

  // Sort labels into four quadrants of the screen.
  const totalLength = Math.PI * 2;

  let rightTopLabels: PositionedLabelGroup[] = [];
  let rightBottomLabels: PositionedLabelGroup[] = [];
  let leftTopLabels: PositionedLabelGroup[] = [];
  let leftBottomLabels: PositionedLabelGroup[] = [];

  let label;
  for (let i = 0; i < positionedLabels.length; i++) {
    label = positionedLabels[i];
    label.angle = normalizeAngle(label.angle);
    const labelCenter = label.angle;
    if (labelCenter <= totalLength / 4) {
      rightTopLabels.push(label);
    } else if (
      labelCenter > totalLength / 4 &&
      labelCenter <= totalLength / 2
    ) {
      rightBottomLabels.push(label);
    } else if (
      labelCenter > totalLength / 2 &&
      labelCenter <= (3 * totalLength) / 4
    ) {
      leftBottomLabels.push(label);
    } else {
      leftTopLabels.push(label);
    }
  }

  function repositionAndGroupLabels(labels: PositionedLabelGroup[], _logtrue?: boolean) {
    const extraSpaces = Math.max(maxLabelsPerQuadrant - labels.length, 0);
    let lastLabelYPosition = 0 - spacing / 2; // spacing to count label height
    let lastlabel: PositionedLabelGroup;
    return labels
      .map(function (label, idx) {
        if (idx > 0 && Math.abs(lastLabelYPosition) > (overviewLastRow ?? maxradius + 80)) {
          lastlabel.labelAndSublabels.push(...label.labelAndSublabels);
          Object.assign(lastlabel.labelIds, label.labelIds);
          return false;
        }
        lastlabel = label;
        if (label.y < lastLabelYPosition) {
          const naturalSlot = Math.floor(Math.abs(label.y / spacing));
          if (naturalSlot > extraSpaces) {
            if (idx < naturalSlot && extraSpaces > 0) {
              lastLabelYPosition = label.y;
            }
            label.y = lastLabelYPosition;
          }
          let x = Math.sqrt(Math.pow(maxradius, 2) - Math.pow(label.y, 2));
          if (!x) x = 0;
          label.x = label.x > 0 ? x : -x;
          lastLabelYPosition = label.y - spacing;
        } else {
          label.y = lastLabelYPosition;
          lastLabelYPosition = label.y - spacing;
        }
        return label;
      })
      .filter(function (l) {
        return !!l;
      });
  }

  // Scale Right Top Labels
  let labelsToReturn: PositionedLabelGroup[] = [];
  rightTopLabels = rightTopLabels.sort(sortLabelsByAngleReverse);
  labelsToReturn = labelsToReturn.concat(
    repositionAndGroupLabels(rightTopLabels, true)
  );

  // Scale Right Bottom Labels
  rightBottomLabels = rightBottomLabels.sort(sortLabelsByAngle);
  labelsToReturn = labelsToReturn.concat(
    flipLabelYs(repositionAndGroupLabels(flipLabelYs(rightBottomLabels)))
  );

  // Scale Left Bottom Labels
  leftBottomLabels = leftBottomLabels.sort(sortLabelsByAngleReverse);
  labelsToReturn = labelsToReturn.concat(
    flipLabelYs(repositionAndGroupLabels(flipLabelYs(leftBottomLabels)))
  );

  // Scale Left Top Labels
  leftTopLabels = leftTopLabels.sort(sortLabelsByAngle);
  labelsToReturn = labelsToReturn.concat(
    repositionAndGroupLabels(leftTopLabels)
  );

  return labelsToReturn;

  function flipLabelYs(labels: PositionedLabelGroup[]) {
    return labels.map(function (label) {
      label.y = -label.y;
      return label;
    });
  }
}


function sortLabelsByAngle(a: Pick<LabelGeometry, "angle">, b: Pick<LabelGeometry, "angle">) {
  return a.angle - b.angle;
}
function sortLabelsByAngleReverse(b: Pick<LabelGeometry, "angle">, a: Pick<LabelGeometry, "angle">) {
  return a.angle - b.angle;
}

//function that groups labels that fall within the same angle together
function combineLabels(labels: LabelGroup[], numberOfBuckets: number) {
  const buckets: Record<string, LabelGroup> = {};
  Object.values(labels).forEach(function (label) {

    const bucket = Math.floor(
      (label.annotationCenterAngle / 6.29) * numberOfBuckets
    );
    if (!buckets[bucket]) {
      buckets[bucket] = label;
    } else {
      buckets[bucket].labelAndSublabels.push(label);
      buckets[bucket].labelIds[String(label.id)] = true;
    }
  });
  const combinedLabels = Object.values(buckets);
  return combinedLabels;
}
