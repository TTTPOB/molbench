import { cdsState, extractLocation } from '@molbench/core/biologicalChecks';
import type { PrimerPaint, TranslationSliver } from '@molbench/core/editor/types';
import { toDisplay } from '@molbench/protocol/coordinates';
import { physicalPrimerSequence } from '@molbench/utils/manualPrimer';
import { resolvePrimerSelection } from '@molbench/utils/primerSelection';
import { moleculeLength } from '@molbench/utils/sequenceContent';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { getAminoAcidStringFromSequenceString } from '@molbench/utils/translation';
import { tsvCell } from './tsvCell';
import type { EditorAnnotationTarget } from './annotationHit';

function sequenceCopyText(name: string, sequence?: string) {
  return {
    nameSequence: name && sequence ? `${tsvCell(name)}\t${sequence}` : undefined,
    sequence,
    reverseComplement: sequence ? getReverseComplementSequenceString(sequence) : undefined,
    name,
  };
}

export function primerCopyText(name: string, sequence?: string) {
  return sequenceCopyText(name, sequence?.toUpperCase());
}

// The projection is in screen order, not necessarily coding order.
function projectedProtein(slivers: readonly TranslationSliver[]) {
  const residues: string[] = [];
  for (const { fullCodon, aminoAcidIndex, aminoAcid } of slivers) {
    if (fullCodon && aminoAcidIndex !== null && aminoAcid) residues[aminoAcidIndex] = aminoAcid.value;
  }
  return residues.join('');
}

export type CopyText = ReturnType<typeof sequenceCopyText> & { coordinates?: string; protein?: string | null };

export function annotationCopyText(target: EditorAnnotationTarget, paint?: PrimerPaint): CopyText {
  const { molecule, annotation, ref: { collection } } = target;
  // A residue hit is local. A cutsite hit, unlike its drawing envelope, is the recognition site.
  const context = { length: moleculeLength(molecule), circular: !!molecule.circular };
  const location = collection === 'cutsites' ? target.location
    : collection === 'primers' && annotation.location ? resolvePrimerSelection(annotation, paint, context).location : annotation.location;
  const coordinates = location?.parts.map(part => {
    const display = toDisplay(part.span ?? part.boundary, context);
    const range = display.position ?? `${display.start}–${display.end}`;
    return `${range}${part.strand === -1 ? ' (−)' : part.strand === 1 ? ' (+)' : ''}`;
  }).join(', ');
  const name = annotation.name ?? '';
  if (collection === 'primers') {
    const sequence = paint?.physicalSequence ?? physicalPrimerSequence(annotation).sequence;
    return { ...primerCopyText(name, sequence), coordinates };
  }
  const data = molecule.sequence && !molecule.isProtein && location?.parts.every(part => part.span)
    ? { sequence: molecule.sequence, circular: molecule.circular } : undefined;
  const cds = data && collection === 'features' && annotation.type?.toUpperCase() === 'CDS' ? cdsState(data, annotation) : undefined;
  const sequence = data ? cds?.bases ?? extractLocation(data, location) : undefined;
  let protein = cds?.translation;
  if (collection === 'translations' && Array.isArray(annotation.aminoAcids)) {
    protein = projectedProtein(annotation.aminoAcids);
  } else if (collection === 'orfs' && sequence) {
    protein = getAminoAcidStringFromSequenceString(sequence, { doNotExcludeAsterisk: true });
  }
  return { ...sequenceCopyText(name, sequence), coordinates, protein };
}
