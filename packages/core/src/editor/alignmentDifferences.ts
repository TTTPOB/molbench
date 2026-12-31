/* Copyright (C) 2018 TeselaGen Biotechnology, Inc. */
import type { AlignmentColumnMap, ColumnRange } from '../alignmentColumns.ts';

export type AlignmentDifference = ColumnRange & { type: 'mismatch' | 'ambiguous' | 'insertion' | 'deletion' | 'gap' };

export type SequencingColumnDifference = {
  column: number;
  type: Exclude<AlignmentDifference['type'], 'ambiguous'>;
  bases: readonly string[];
};

/** The mature Sanger classifier: only reads whose coverage contains this column participate. */
export function findAlignmentDifferences(maps: readonly AlignmentColumnMap[]): SequencingColumnDifference[] {
  if (maps.length < 2 || !maps[0].aligned.length) return [];
  const reads = maps.slice(1), differences: SequencingColumnDifference[] = [];
  for (let column = 0; column < maps[0].aligned.length; column++) {
    const bases = maps.map(map => map.aligned[column].toLowerCase());
    const covering = reads.filter(map => map.coverage && column >= map.coverage.startColumn && column < map.coverage.endColumn);
    if (!covering.length) { differences.push({ column, type: 'gap', bases }); continue; }
    const templateBase = bases[0], alignedBases = covering.map(map => map.aligned[column].toLowerCase());
    const templateIsGap = templateBase === '-', nonTemplateHasBase = alignedBases.some(base => base !== '-');
    const nonTemplateHasGap = alignedBases.some(base => base === '-');
    if (templateIsGap && nonTemplateHasBase) differences.push({ column, type: 'insertion', bases });
    else if (!templateIsGap && nonTemplateHasGap) differences.push({ column, type: 'deletion', bases });
    else if (!templateIsGap && new Set([templateBase, ...alignedBases]).size > 1) differences.push({ column, type: 'mismatch', bases });
  }
  return differences;
}

/** Adjacent indels/uncovered columns group; individual mismatching bases remain separate. */
export function groupConsecutiveDifferences(differences: readonly SequencingColumnDifference[]): (SequencingColumnDifference & ColumnRange)[] {
  const grouped: (SequencingColumnDifference & ColumnRange)[] = [];
  for (const difference of differences) {
    const last = grouped[grouped.length - 1];
    if (difference.type !== 'mismatch' && last?.type === difference.type && last.endColumn === difference.column) {
      last.endColumn = difference.column + 1;
    } else grouped.push({ ...difference, startColumn: difference.column, endColumn: difference.column + 1 });
  }
  return grouped;
}
