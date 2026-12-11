export default function PositionAnnotationOnCircle({
  height = 0,
  sAngle = 0,
  eAngle = 0,
  forward = true
}: { height?: number; sAngle?: number; eAngle?: number; forward?: boolean }) {
  const sAngleDegs = (sAngle * 360) / Math.PI / 2;
  const eAngleDegs = (eAngle * 360) / Math.PI / 2;
  let transform;
  let revTransform;
  if (forward) {
    transform = `translate(0,${-height}) rotate(${sAngleDegs},0,${height})`;
  } else {
    transform = `scale(-1,1) translate(0,${-height}) rotate(${-eAngleDegs},0,${height}) `;
    revTransform = ` rotate(${eAngleDegs},0,${height}) scale(-1,1) rotate(${sAngleDegs}, 0,${height})`;
  }
  return { transform, revTransform };
}
