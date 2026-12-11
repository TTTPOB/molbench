export default function polarToSpecialCartesian(radius: number, angle: number) {
  // Angle zero points upward: x = 0 and y = -radius.
  return {
    x: radius * Math.cos(angle - Math.PI / 2),
    y: radius * Math.sin(angle - Math.PI / 2)
  };
}
