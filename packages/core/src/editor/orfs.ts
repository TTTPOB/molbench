import type { Annotation, Molecule } from '@molbench/protocol/schema';
import { findOrfsInPlasmid } from '@teselagen/sequence-utils';

export type OrfSettings = { minimumSize: number; additionalStartCodons: boolean };
export type Orf = { annotation: Annotation; frame: number; internalStarts: readonly number[] };
type Match = { start: number; end: number; forward: boolean; frame: number; internalStartCodonIndices: number[] };
const cache: { key: string; result: readonly Orf[] }[] = [];

/** Keep the mature finder, ending its inclusive range representation at this boundary. */
export function createOrfAnalysis() {
  return (molecule: Molecule, settings: OrfSettings): readonly Orf[] => {
    const sequence = molecule.sequence ?? '', circular = !!molecule.circular;
    const key = JSON.stringify([sequence, circular, settings.minimumSize, settings.additionalStartCodons, molecule.isProtein, molecule.isOligo]);
    const existing = cache.findIndex(entry => entry.key === key);
    if (existing >= 0) { const [entry] = cache.splice(existing, 1); cache.push(entry); return entry.result; }
    const matches: Match[] = sequence ? findOrfsInPlasmid(sequence, circular, settings.minimumSize, settings.additionalStartCodons, !!(molecule.isProtein || molecule.isOligo)) : [];
    const result = matches.map(match => {
      const span = { start: match.start, end: match.end + 1 + (match.end < match.start ? sequence.length : 0) }, strand = match.forward ? 1 : -1;
      return { annotation: { id: 'orf:' + strand + ':' + span.start + ':' + span.end, location: { operator: 'join', parts: [{ span, strand }] } }, frame: match.frame, internalStarts: match.internalStartCodonIndices };
    });
    cache.push({ key, result }); if (cache.length > 16) cache.shift();
    return result;
  };
}
