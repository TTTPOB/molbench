export function normalizeAngle(a: number) {
  return (a % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
}
