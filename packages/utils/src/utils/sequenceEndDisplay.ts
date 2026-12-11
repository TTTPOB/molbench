import type { EndChemistry, PhysicalDuplex, PhysicalEnd, PhysicalStrandExtent } from '@molbench/protocol/schema';
import { dnaNonEmpty } from './sequenceValidation.ts';
import { t } from '@molbench/i18n/runtime';
// Display validation only; physical duplex reconstruction belongs to the backend.
export function displayPhosphorylation(endChemistry?: EndChemistry | null) {
  const values: Record<string, boolean | null | undefined> = { P: true, OH: false, unknown: null };
  return {
    watson: values[endChemistry?.watson5Prime ?? ''],
    crick: values[endChemistry?.crick5Prime ?? ''],
  };
}

type DisplayDuplex = PhysicalDuplex & {
  watson: string; crick: string;
  watsonSpan: Required<PhysicalStrandExtent>; crickSpan: Required<PhysicalStrandExtent>;
  left: PhysicalEnd & { bases: string }; right: PhysicalEnd & { bases: string };
};
export function validateEndDisplay(duplex: PhysicalDuplex | null | undefined, phosphorylation?: ReturnType<typeof displayPhosphorylation> | null): { error: string } | { duplex: DisplayDuplex } {
  if (!duplex || duplex.circular !== false) return { error: t('collab:sequenceEndDisplay.requiresDuplex') };
  const readStrand = (strand: 'watson' | 'crick') => {
    const bases = duplex[strand], range = duplex[strand === 'watson' ? 'watsonSpan' : 'crickSpan'];
    const start = range?.start, end = range?.end;
    if (typeof bases !== 'string' || !dnaNonEmpty.test(bases)
      || !range || typeof start !== 'number' || typeof end !== 'number'
      || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
      || start < 0 || end - start !== bases.length) return null;
    return { bases, span: { ...range, start, end } };
  };
  const watson = readStrand('watson');
  if (!watson) return { error: t('collab:sequenceEndDisplay.missingCoordinates', { v1: t('collab:sequenceEndDuplexView.watson') }) };
  const crick = readStrand('crick');
  if (!crick) return { error: t('collab:sequenceEndDisplay.missingCoordinates', { v1: t('collab:sequenceEndDuplexView.crick') }) };
  const readEnd = (side: 'left' | 'right') => {
    const end = duplex[side];
    if (!end || !['blunt', "5'", "3'"].includes(end.polarity ?? '') || typeof end.bases !== 'string') return null;
    return { ...end, bases: end.bases };
  };
  const left = readEnd('left'), right = readEnd('right');
  if (!left || !right) return { error: t('collab:sequenceEndDisplay.missingEnds') };
  if (!phosphorylation || (['watson', 'crick'] satisfies ('watson' | 'crick')[]).some(strand => {
    const value = phosphorylation[strand];
    return value !== true && value !== false && value !== null;
  })) return { error: t('collab:sequenceEndDisplay.missingPhosphorylation') };
  return { duplex: { ...duplex, watson: watson.bases, crick: crick.bases, watsonSpan: watson.span, crickSpan: crick.span, left, right } };
}

// Coordinate projection only: Crick is reversed, never complemented or inferred.
type TerminalDuplex = Required<Pick<PhysicalDuplex, 'watson' | 'crick'>> & { watsonSpan: Required<PhysicalStrandExtent>; crickSpan: Required<PhysicalStrandExtent> };
export function projectTerminalColumns(duplex: TerminalDuplex, side: 'left' | 'right' = 'left', { contextBases = 8, minimumColumns = 32 } = {}) {
  const left = Math.min(duplex.watsonSpan.start, duplex.crickSpan.start);
  const right = Math.max(duplex.watsonSpan.end, duplex.crickSpan.end);
  const stagger = side === 'left' ? Math.abs(duplex.watsonSpan.start - duplex.crickSpan.start)
    : Math.abs(duplex.watsonSpan.end - duplex.crickSpan.end);
  const width = Math.max(minimumColumns, stagger + contextBases);
  const start = side === 'left' ? left : Math.max(left, right - width);
  const end = side === 'left' ? Math.min(right, left + width) : right;
  const physicalCrick = duplex.crick.split('').reverse().join('');
  const row = (bases: string, range: Required<PhysicalStrandExtent>) => Array.from({ length: end - start }, (_, index) => {
    const coordinate = start + index;
    return coordinate >= range.start && coordinate < range.end ? bases[coordinate - range.start] : ' ';
  }).join('');
  return { span: { start, end }, watson: row(duplex.watson, duplex.watsonSpan), crick: row(physicalCrick, duplex.crickSpan) };
}

export function phosphateLabel(value: boolean | null | undefined) {
  return value === true ? t('collab:shared.phosphate') : value === false ? t('collab:shared.hydroxyl') : t('collab:shared.unknown');
}

export function endPolarityLabel(end: PhysicalEnd) {
  return end.polarity === 'blunt' ? t('collab:shared.blunt') : t('collab:sequenceEndDisplay.overhang', { v1: end.polarity === "5'" ? '5′' : '3′', v2: end.bases || t('collab:sequenceEndDisplay.noBases') });
}
