// One closest-name suggestion for a typo, so a mistyped command or option can be
// fixed without reading the whole command list.
function distance(left: string, right: string) {
  const a = [...left], b = [...right];
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j];
      previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return previous[b.length];
}

/** Closest candidate within a typo-sized distance, or null when nothing is close. */
export function suggestClosest<Value>(input: unknown, candidates: Iterable<Value>): Value | null {
  const wanted = String(input).toLowerCase();
  if (!wanted) return null;
  let best = null;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const current = distance(wanted, String(candidate).toLowerCase());
    if (current < bestDistance) { best = candidate; bestDistance = current; }
  }
  const limit = Math.max(2, Math.floor(wanted.length / 3));
  return best !== null && bestDistance <= limit ? best : null;
}

/** Prefer a unique command missing one noninitial word, including the last. */
export function suggestCommand(input: string, candidates: readonly string[]) {
  const matches = candidates.filter(candidate => {
    const parts = candidate.split(/(?=[A-Z][a-z])/);
    return parts.some((_, i) => i > 0 && parts.toSpliced(i, 1).join('') === input);
  });
  return matches.length === 1 ? matches[0] : suggestClosest(input, candidates);
}
