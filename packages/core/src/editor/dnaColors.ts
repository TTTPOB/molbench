import { DNAComplementMap } from '@molbench/utils/sequenceManipulation';
const complements: Readonly<Record<string, string>> = DNAComplementMap;
const dnaToColor: Record<string, string> = { a: 'lightgreen', c: '#658fff', g: 'yellow', t: '#EE6262' };
export default dnaToColor;
export function getDnaColor(char: string, isReverse = false): string {
  return dnaToColor[isReverse ? complements[char.toLowerCase()] : char.toLowerCase()] || 'lightgrey';
}
