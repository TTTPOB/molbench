import type { Annotation, Annotations, BindingCandidate, Duplex, DuplexColumn, Location, Span } from '@molbench/protocol/schema';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import type { CanonicalCutsite, RecordedRowCutsite } from './cutsites.ts';
import type { Orf } from './orfs.ts';

export const annotations = (value: Annotations | null | undefined): Annotation[] => Array.isArray(value) ? value : Object.values(value ?? {});
export type PrimerPaint = { physicalSequence?: string; provenance?: string; strand?: number; columns?: DuplexColumn[]; templateLocation?: Location; hidden?: boolean; message?: string; queryAnnotation?: Annotation; thermodynamics?: BindingCandidate['thermodynamics'] | null; threePrime?: BindingCandidate['three_prime']; structure_source?: Duplex['structure_source']; sourceComparison?: { status?: string; message?: string } } & (
  | { status: 'ready'; columns: DuplexColumn[]; templateLocation: Location; strand: number }
  | { status: 'source-unresolved' | 'needs-compute' | 'pending' | 'ambiguous' | 'stale' | 'unavailable' | 'unsupported' | 'nohit' | 'conflict' | 'error'; reason?: string; candidateLocations?: readonly Location[] }
);
export type PrimerPaints = Readonly<Record<string, PrimerPaint>>;
export type TranslationSliver = { sequenceIndex: number; aminoAcidIndex: number | null; positionInCodon: number | null; aminoAcid: { value: string; name?: string; color?: string; colorByFamily?: string; hydrophobicity?: number; mass?: number } | null; fullCodon?: boolean | null; codonSpan: Span | null; originalCodonLocation?: Location | null; originalCodonContext?: { length: number; circular: boolean } };
export type TranslationTrack = { annotation: Annotation; slivers: TranslationSliver[] };
export type TranslationKind = 'CDS Feature' | 'User Created' | 'ORF' | 'Frame' | 'AA Search Match';
export type ClassifiedTranslation = TranslationTrack & { kind: TranslationKind };
export type Content = { molecule: SequencedMolecule; length: number; sequence: string; circular: boolean; features: Annotation[]; parts: Annotation[]; primers: Annotation[] };
export type Analysis = { content: Content; readonly primerDisplayProjection?: PrimerPaints; translations: readonly ClassifiedTranslation[]; orfs: readonly Orf[]; cutsites: readonly CanonicalCutsite[]; recordedCutsites?:readonly RecordedRowCutsite[]; primers: { annotation: Annotation; paint: PrimerPaint }[] };
/** Horizontal columns are DNA-relative; negative columns expose a physical left overhang. */
export type RowCamera = { base: number; viewportY: number; inlineColumn: number; inlineOffset: number };
export type MapHighlight = {readonly span:Span;readonly color?:string};
/** One non-wrapping run of letters and backbone painted in a single source colour; end is exclusive. */
export type SourceColorRun = {readonly start:number;readonly end:number;readonly color:string};
export type Rect = { x: number; y: number; width: number; height: number };
export type Metrics = { charWidth: number; glyphWidth: number; glyphHeight: number; fontSize: number; fontFamily: string; textWidth: (text: string, family: string, size: number) => number; version: number };
export type AnnotationLengthFilter = { enabled: boolean; min: number; max: number };
export type RowDisplay = { preferredEnzymes?:readonly string[]; mapPrimerLegend?:boolean; mapFeatures?:{maximumLanes?:number; discloseOverflow?:boolean}; annotationLabelVisibility?: Readonly<Partial<Record<AnnotationRef['collection'], boolean>>>; parts?: boolean; partLengthsToHide?: AnnotationLengthFilter; reverseSequence: boolean; features: boolean; primers: boolean; translations: boolean; axis: boolean; sequence?: boolean; cutsites?: boolean; orfs?: boolean; cdsFeatureTranslations?: boolean; orfTranslations?: boolean; aminoAcidNumbers?: boolean; aminoAcidColor?: 'byHydrophobicity' | 'byFamily'; featureTypesToHide?: Readonly<Record<string, boolean>>; featureLengthsToHide?: AnnotationLengthFilter; primerLengthsToHide?: AnnotationLengthFilter; hiddenFeatureIds?: readonly string[]; hiddenPrimerIds?: readonly string[]; sequenceColors?: boolean; sequenceCase?: 'upper' | 'lower' | 'raw'; axisNumbers?: boolean; cutsitesInSequence?: boolean; fivePrimeThreePrimeHints?: boolean };
const rowDisplayDefaults = { features: true, primers: true, translations: true, reverseSequence: true, sequence: true, axis: true, axisNumbers: true, cutsites: false, cutsitesInSequence: true, orfs: false, cdsFeatureTranslations: true, orfTranslations: false, aminoAcidNumbers: false, aminoAcidColor: 'byHydrophobicity', sequenceColors: false, sequenceCase: 'raw', fivePrimeThreePrimeHints: true, featureTypesToHide: {}, featureLengthsToHide: { enabled: false, min: 0, max: 800 }, primerLengthsToHide: { enabled: false, min: 0, max: 40 }, hiddenFeatureIds: [], hiddenPrimerIds: [] } satisfies RowDisplay;
export const defaultRowDisplay: RowDisplay & typeof rowDisplayDefaults = rowDisplayDefaults;
export interface AlignmentDisplay {
  hiddenTrackIds?: readonly string[]; nameColumnWidth?: number;
  features: boolean; parts: boolean; labels: boolean; sequence: boolean; axis: boolean;
  reverseSequence: boolean; dnaColors: boolean; translations: boolean; cdsFeatureTranslations: boolean; chromatogram: boolean;
}
export const defaultAlignmentDisplay: AlignmentDisplay = {
  features: true, parts: true, labels: true, sequence: true, axis: true, reverseSequence: false, dnaColors: false,
  translations: true, cdsFeatureTranslations: false, chromatogram: true,
};
export interface SequencingDisplaySettings extends AlignmentDisplay { showChromQualScores: boolean }
export const defaultSequencingDisplay: SequencingDisplaySettings = Object.freeze({
  ...defaultAlignmentDisplay, labels: true, showChromQualScores: true,
});
export type AnnotationRef = { collection: 'features' | 'parts' | 'primers' | 'translations' | 'orfs' | 'cutsites'; annotation: Annotation; partIndex: number };
