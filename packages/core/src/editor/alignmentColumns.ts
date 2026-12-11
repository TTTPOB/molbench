/** Display columns are not DNA positions, and these ranges are not protocol Spans. */
export type ColumnRange = { startColumn: number; endColumn: number };
export type OrdinalRange = { startOrdinal: number; endOrdinal: number };
export type AlignmentColumn = {
  displayColumn: number;
  base: string;
  ordinal: number | null;
  /** Number of non-gap bases through this column, including its base when present. */
  consumed: number;
};
export type AlignmentColumnMap = {
  aligned: string;
  columns: readonly AlignmentColumn[];
  columnByOrdinal: readonly number[];
  /** First through last base; internal gaps remain inside this half-open range. */
  coverage: ColumnRange | null;
};

/** Project an already validated alignment row without inferring source orientation or origin. */
export function createAlignmentColumnMap(aligned: string): AlignmentColumnMap {
  const columns: AlignmentColumn[] = [], columnByOrdinal: number[] = [];
  let consumed = 0;
  for (let displayColumn = 0; displayColumn < aligned.length; displayColumn++) {
    const base = aligned[displayColumn], ordinal = base === '-' ? null : consumed++;
    if (ordinal !== null) columnByOrdinal.push(displayColumn);
    columns.push({ displayColumn, base, ordinal, consumed });
  }
  return { aligned, columns, columnByOrdinal,
    coverage: consumed ? { startColumn: columnByOrdinal[0], endColumn: columnByOrdinal[consumed - 1] + 1 } : null };
}

/** Keep gaps between the endpoint bases, but never attach leading or trailing gaps to a base range. */
export function projectAlignmentRange(map: AlignmentColumnMap, range: OrdinalRange): ColumnRange | null {
  const { startOrdinal, endOrdinal } = range;
  if (!Number.isInteger(startOrdinal) || !Number.isInteger(endOrdinal) || startOrdinal < 0
    || endOrdinal < startOrdinal || endOrdinal > map.columnByOrdinal.length) throw new RangeError('Invalid alignment ordinal range');
  if (startOrdinal === endOrdinal) return null;
  return { startColumn: map.columnByOrdinal[startOrdinal], endColumn: map.columnByOrdinal[endOrdinal - 1] + 1 };
}

/** An ungapped ordinal boundary can occupy several column boundaries across a gap, not one fabricated base. */
export function projectAlignmentBoundary(map: AlignmentColumnMap, ordinalBoundary: number): { firstColumn: number; lastColumn: number } {
  if (!Number.isInteger(ordinalBoundary) || ordinalBoundary < 0 || ordinalBoundary > map.columnByOrdinal.length) throw new RangeError('Invalid alignment ordinal boundary');
  return { firstColumn: ordinalBoundary === 0 ? 0 : map.columnByOrdinal[ordinalBoundary - 1] + 1,
    lastColumn: ordinalBoundary === map.columnByOrdinal.length ? map.aligned.length : map.columnByOrdinal[ordinalBoundary] };
}

/** Ordinal neighbors only; circular or reverse source boundaries belong to the biological mapper. */
export function alignmentGapNeighbors(map: AlignmentColumnMap, column: AlignmentColumn): { leftOrdinal: number | null; rightOrdinal: number | null } | null {
  if (column.ordinal !== null) return null;
  return { leftOrdinal: column.consumed ? column.consumed - 1 : null,
    rightOrdinal: column.consumed < map.columnByOrdinal.length ? column.consumed : null };
}
