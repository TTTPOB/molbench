export function divideBy3(num: number, shouldDivideBy3?: boolean) {
  return shouldDivideBy3 ? Math.floor(num / 3) : num;
}
