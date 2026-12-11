import Path from "paths-js/path";
import polarToSpecialCartesian from "./utils/polarToSpecialCartesian";

type ArcGeometryOptions = {
  radius: number;
  annotationHeight: number;
  totalAngle: number;
  tailThickness?: number;
  arrowheadType?: string;
};
const stickOutThisMuch = 0.03;

function getArcGeometry({
  tailThickness = 0.6, radius, arrowheadType, annotationHeight, totalAngle
}: ArcGeometryOptions) {
  const tailHeight = annotationHeight * tailThickness;

  const tailOuterRadius = radius + tailHeight / 2;
  const tailInnerRadius = radius - tailHeight / 2;

  let arrowheadAngle = 80 / radius / (Math.PI * 2);

  if (totalAngle < arrowheadAngle) {
    //set arrowhead length to the angle in radians length
    arrowheadAngle = totalAngle;
  }

  if (arrowheadType === "NONE") arrowheadAngle = 0;
  const arcAngle = totalAngle - arrowheadAngle;
  const largeArcFlag: 0 | 1 = arcAngle > Math.PI ? 1 : 0;
  return { tailOuterRadius, tailInnerRadius, arrowheadAngle, largeArcFlag };
}

// Draw the directed arc from angle zero; callers position it with SVG transforms.
export default function drawDirectedPiePiece(options: ArcGeometryOptions & { overlapsSelf?: boolean }) {
  const { radius, annotationHeight, totalAngle, overlapsSelf } = options;
  const { tailOuterRadius, tailInnerRadius, arrowheadAngle, largeArcFlag } = getArcGeometry(options);
  const arrowheadOuterRadius = radius + annotationHeight / 2;
  const arrowheadInnerRadius = radius - annotationHeight / 2;

  //the main points we need to draw the arrow and in the order we draw them in:
  const arrowheadPoint = polarToSpecialCartesian(radius, 0);

  const arrowheadBottom = polarToSpecialCartesian(
    arrowheadInnerRadius,
    arrowheadAngle
  );
  const arcLeftBottom = polarToSpecialCartesian(
    tailInnerRadius,
    arrowheadAngle
  );
  const arcRightBottom = polarToSpecialCartesian(tailInnerRadius, totalAngle);
  const arcRightTop = polarToSpecialCartesian(tailOuterRadius, totalAngle);
  const arcRightMiddle = polarToSpecialCartesian(radius, totalAngle);
  const arcRightMiddleOuter = polarToSpecialCartesian(
    radius,
    totalAngle + stickOutThisMuch
  );
  const arcLeftTop = polarToSpecialCartesian(tailOuterRadius, arrowheadAngle);
  const arrowheadTop = polarToSpecialCartesian(
    arrowheadOuterRadius,
    arrowheadAngle
  );

  let path = Path().moveto(arrowheadPoint.x, arrowheadPoint.y);

  if (overlapsSelf) {
    const arrowheadPointInner = polarToSpecialCartesian(
      radius,
      -stickOutThisMuch
    );
    path = path
      .lineto(arrowheadPointInner.x, arrowheadPointInner.y)
      .lineto(arrowheadPoint.x, arrowheadPoint.y);
  }

  path = path
    .lineto(arrowheadBottom.x, arrowheadBottom.y)
    .lineto(arcLeftBottom.x, arcLeftBottom.y)
    .arc({
      rx: tailInnerRadius,
      ry: tailInnerRadius,
      xrot: 0,
      largeArcFlag,
      sweepFlag: 1,
      x: arcRightBottom.x,
      y: arcRightBottom.y
    });

  if (overlapsSelf) {
    path = path
      .lineto(arcRightMiddle.x, arcRightMiddle.y)
      .lineto(arcRightMiddleOuter.x, arcRightMiddleOuter.y)
      .lineto(arcRightMiddle.x, arcRightMiddle.y);
  }
  path = path

    .lineto(arcRightTop.x, arcRightTop.y)
    .arc({
      rx: tailOuterRadius,
      ry: tailOuterRadius,
      xrot: 0,
      largeArcFlag,
      sweepFlag: 0,
      x: arcLeftTop.x,
      y: arcLeftTop.y
    })
    .lineto(arrowheadTop.x, arrowheadTop.y)
    .closepath();
  return path;
}

export function drawDirectedTextPath(options: ArcGeometryOptions & { labelNeedsFlip: boolean }) {
  const { totalAngle, labelNeedsFlip } = options;
  const { tailOuterRadius, tailInnerRadius, largeArcFlag } = getArcGeometry(options);
  if (labelNeedsFlip) {
    const arcRightTop = polarToSpecialCartesian(tailOuterRadius, totalAngle);
    const arcLeftTop = polarToSpecialCartesian(tailOuterRadius, 0);
    return Path().moveto(arcRightTop.x, arcRightTop.y).arc({
      rx: tailOuterRadius, ry: tailOuterRadius, xrot: 0, largeArcFlag, sweepFlag: 0,
      x: arcLeftTop.x, y: arcLeftTop.y
    });
  }
  const arcLeftBottom = polarToSpecialCartesian(tailInnerRadius, 0);
  const arcRightBottom = polarToSpecialCartesian(tailInnerRadius, totalAngle);
  return Path().moveto(arcLeftBottom.x, arcLeftBottom.y).arc({
    rx: tailInnerRadius, ry: tailInnerRadius, xrot: 0, largeArcFlag, sweepFlag: 1,
    x: arcRightBottom.x, y: arcRightBottom.y
  });
}
