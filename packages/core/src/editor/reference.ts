import type { Span } from '@molbench/protocol/schema';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import { projectSequenceWindow, translateSequenceWindow } from '@molbench/utils/readOnlySequenceProjection';
import type { FrozenTranslations } from './types.ts';

export type ReferenceSnapshot = { sourceName: string; sourceSpan: Span; sourceContext: CoordinateContext; sequenceData: SequencedMolecule; reverseSequenceData: SequencedMolecule; translationAnalysis: FrozenTranslations; reverseTranslationAnalysis: FrozenTranslations };

/** Freeze both orientations while the original CDS phase is available, without creating a project entity. */
export function freezeSequenceReference(molecule:SequencedMolecule,span:Span,sourceName:string):ReferenceSnapshot {
  return { sourceName,sourceSpan:{...span},sourceContext:{length:molecule.sequence.length,circular:!!molecule.circular},
    sequenceData:projectSequenceWindow(molecule,span),reverseSequenceData:projectSequenceWindow(molecule,span,{strand:-1}),
    translationAnalysis:translateSequenceWindow(molecule,span),reverseTranslationAnalysis:translateSequenceWindow(molecule,span,{strand:-1}) };
}
export function referenceSequenceData(reference:ReferenceSnapshot,reverse=false):SequencedMolecule {
  return reverse?reference.reverseSequenceData:reference.sequenceData;
}
