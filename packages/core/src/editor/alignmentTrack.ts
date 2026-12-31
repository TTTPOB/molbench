import type { Annotation, Chromatogram, Molecule } from '@molbench/protocol/schema';
import { createAlignmentColumnMap, type AlignmentColumnMap } from '../alignmentColumns.ts';
import type { comparisonMappings } from '../materialComparison.ts';
import { annotationList } from '../document/sequenceDataAnnotations.ts';
import type { AlignmentDifference } from './alignmentDifferences.ts';
import type { ClassifiedTranslation } from './types.ts';

export type AlignmentAnnotationCollection = 'features' | 'parts' | 'primers';
export type AlignmentTrace = Pick<Chromatogram, 'baseTraces' | 'qualNums'>;
export type AlignmentTrack = {
  readonly id: string;
  readonly name: string;
  readonly map: AlignmentColumnMap;
  /** Real oriented, ungapped DNA; never used as a fabricated Molecule or Analysis. */
  readonly sequence: string;
  readonly circular: boolean;
  /** Source facts keep their true molecule coordinates; only this projection changes the display origin. */
  readonly sourceMapping?: ReturnType<typeof comparisonMappings>[number];
  readonly annotations: readonly { collection: AlignmentAnnotationCollection; annotation: Annotation }[];
  readonly molecularWeight?: number;
  readonly translations?: readonly ClassifiedTranslation[];
  readonly trace?: AlignmentTrace;
  readonly differences?: readonly AlignmentDifference[];
  readonly sourceStatus?: 'mapped' | 'ambiguous' | 'unmapped' | 'stale';
  readonly traceUnavailable?: 'ambiguous' | 'unmapped';
};

export function createAlignmentTrack(input: {
  id: string; name: string; aligned: string;
  source: Pick<Molecule, 'circular' | 'features' | 'parts' | 'primers'>;
  molecularWeight?: number;
}): AlignmentTrack {
  const map = createAlignmentColumnMap(input.aligned);
  return { id: input.id, name: input.name, map,
    sequence: map.columnByOrdinal.map(column => map.columns[column].base).join(''),
    circular: !!input.source.circular, molecularWeight: input.molecularWeight,
    annotations: (['features', 'parts', 'primers'] as const).flatMap(collection =>
      annotationList(input.source[collection] ?? []).map(annotation => ({ collection, annotation }))) };
}
