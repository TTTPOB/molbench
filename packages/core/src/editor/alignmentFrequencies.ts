/** Mature alignment frequency calculation, shared by the live and retiring property views. */
export function calculateAminoAcidFrequency(sequence: string, isProtein: boolean) {
  const standards = isProtein ? 'ACDEFGHIKLMNPQRSTVWY-'.split('') : 'ATCG-'.split('');
  const frequencies: Record<string, { count: number; percentage: number }> = {};
  standards.forEach(base => { frequencies[base] = { count: 0, percentage: 0 }; });
  const nonStandard: Record<string, number> = {};
  let totalCount = 0;
  for (const char of sequence.toUpperCase()) {
    if (frequencies[char]) { frequencies[char].count++; totalCount++; }
    else nonStandard[char] = (nonStandard[char] || 0) + 1;
  }
  for (const [base, count] of Object.entries(nonStandard)) frequencies[base] = { count, percentage: 0 };
  if (sequence.length > 0) for (const frequency of Object.values(frequencies)) frequency.percentage = frequency.count / sequence.length * 100;
  return { totalStandards: totalCount, totalLength: sequence.length, frequencies, nonStandard };
}

export const aminoAcidShortNames = {
  A: 'Ala', C: 'Cys', D: 'Asp', E: 'Glu', F: 'Phe', G: 'Gly', H: 'His', I: 'Ile', K: 'Lys', L: 'Leu',
  M: 'Met', N: 'Asn', P: 'Pro', Q: 'Gln', R: 'Arg', S: 'Ser', T: 'Thr', V: 'Val', W: 'Trp', Y: 'Tyr', '-': 'Gaps',
};
