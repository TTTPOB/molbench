import type { Identifier, Molecule } from '@molbench/protocol/schema';
import type { EditEventInput } from '../document/editAdapter.ts';
import type { ViewportSelection } from '@molbench/protocol/session';
import type { RowCamera, RowDisplay } from './types.ts';
import type { SearchOptions } from './search.ts';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import type { EnzymeDisplayFilter } from '@molbench/utils/enzymeDisplayFilter';
import type { SequencingDisplaySettings } from './alignmentLayout.ts';

export interface FindState extends Pick<SearchOptions,'searchText'|'dnaOrAA'|'ambiguousOrLiteral'|'mismatchesAllowed'> {
  readonly searchAllEnzymes?:boolean; readonly isOpen:boolean; readonly focusInput:boolean; readonly isInline:boolean; readonly highlightAll:boolean; readonly matchNumber:number;
}
export const defaultFindState:FindState={searchAllEnzymes:false,isOpen:false,focusInput:false,isInline:true,searchText:'',dnaOrAA:'DNA',ambiguousOrLiteral:'LITERAL',highlightAll:false,mismatchesAllowed:0,matchNumber:0};

/** Shared annotation display defaults; content and analysis facts remain document-owned. */
export const annotationViewDefaults = {
  annotationVisibility: {
    featureTypesToHide: {},
    features: true,
    warnings: true,
    assemblyPieces: true,
    chromatogram: true,
    lineageAnnotations: true,
    translations: true,
    parts: true,
    orfs: false,
    orfTranslations: false,
    cdsFeatureTranslations: true,
    axis: true,
    cutsites: true,
    cutsitesInSequence: true,
    primers: true,
    dnaColors: false,
    sequence: true,
    reverseSequence: true,
    fivePrimeThreePrimeHints: true,
    axisNumbers: true
  },
  annotationLabelVisibility: {
    features: true,
    parts: true,
    primers: true,
    cutsites: true,
    assemblyPieces: true,
    lineageAnnotations: true,
    warnings: true
  },
  featureLengthsToHide: { enabled: false, min: 0, max: 800 },
  primerLengthsToHide: { enabled: false, min: 0, max: 40 },
  partLengthsToHide: { enabled: false, min: 0, max: 800 },
};



export type ViewKey = string;
export type ViewIntent = 'user' | 'restore' | 'projection' | 'correction' | 'replica';
export type ViewSelection = Readonly<Omit<ViewportSelection, 'sequenceId'>> & { readonly sequenceId: Identifier };
export interface ViewNavigation { readonly request:number; readonly selection:ViewSelection; readonly edge:'start'|'active'; readonly sourcePaneId?:string|null; readonly heldSourceViewKind?:'sequence'|'linear'|'circular' }
export interface Camera extends Readonly<Partial<RowCamera>> {
  readonly zoom?: number;
  readonly rotation?: number;
  readonly traceScale?: number;
}
export type AAColorType = NonNullable<RowDisplay['aminoAcidColor']>;
/** Document-owned panel layout, shared by restoration and controlled UI. */
export interface EditorViewPanel {
  id: string;
  name?: string;
  type?: string;
  mapLayout?: 'linear' | 'circular';
  active?: boolean;
  fullScreen?: boolean;
  canClose?: boolean;
  flex?: number;
}
/** One guard for restored and explicitly imported panel preferences. */
export function isEditorViewPanels(value: unknown): value is EditorViewPanel[][] {
  return Array.isArray(value) && value.every((group: unknown) => Array.isArray(group) && group.every((panel: unknown) => {
    if (!panel || typeof panel !== 'object' || Array.isArray(panel)) return false;
    const id: unknown = Reflect.get(panel, 'id'), layout: unknown = Reflect.get(panel, 'mapLayout');
    if (typeof id !== 'string' || !['sequence', 'map', 'properties', 'sequencing', 'digestTool', 'physicalPrimers'].includes(id)
      || (layout !== undefined && layout !== 'linear' && layout !== 'circular')) return false;
    for (const key of ['name', 'type']) { const field: unknown = Reflect.get(panel, key); if (field !== undefined && typeof field !== 'string') return false; }
    for (const key of ['active', 'fullScreen', 'canClose']) { const field: unknown = Reflect.get(panel, key); if (field !== undefined && typeof field !== 'boolean') return false; }
    const flex: unknown = Reflect.get(panel, 'flex');
    return flex === undefined || (typeof flex === 'number' && Number.isFinite(flex));
  }));
}
export type AnnotationVisibility = Readonly<Partial<Omit<typeof annotationViewDefaults.annotationVisibility, 'featureTypesToHide'>>>
  & Readonly<Record<string, boolean | Readonly<Record<string, boolean>>>>
  & { readonly featureTypesToHide?: Readonly<Record<string, boolean>> };
/** Complete annotation controls installed by controllerPort's document defaults. */
export type AnnotationViewSettings = Omit<typeof annotationViewDefaults, 'annotationVisibility'> & {
  annotationVisibility: Omit<typeof annotationViewDefaults.annotationVisibility, 'featureTypesToHide'> & {
    featureTypesToHide: Readonly<Record<string, boolean>>;
  };
};
export type ConfiguredDisplaySettings = DisplaySettings & AnnotationViewSettings & { panelsShown: NonNullable<DisplaySettings['panelsShown']> };

export type DisplaySettings = Readonly<Record<string, unknown>> & {
  readonly preferredEnzymes?: readonly string[];
  readonly annotationVisibility?: AnnotationVisibility;
  readonly annotationLabelVisibility?: Readonly<Record<string, boolean>>;
  readonly featureLengthsToHide?: import('./types.ts').AnnotationLengthFilter;
  readonly primerLengthsToHide?: import('./types.ts').AnnotationLengthFilter;
  readonly partLengthsToHide?: import('./types.ts').AnnotationLengthFilter;
  readonly aaColorType?: AAColorType;
  readonly uppercaseSequenceMapFont?: string;

  readonly panelsShown?: readonly (readonly EditorViewPanel[])[];
  readonly sequencingDisplay?: SequencingDisplaySettings;
  readonly showSourceColors?: boolean;
  readonly digestTool?: { readonly computePartialDigest?: boolean };
  readonly copyOptions?: Readonly<Record<string,boolean>>;
  readonly minBasesPerRow?: number|null; readonly maxBasesPerRow?: number|null;
  readonly restrictionEnzymes?: Readonly<Record<string,unknown>> & { readonly enzymeDisplayFilter?: EnzymeDisplayFilter };
};
export interface AnnotationFocusTarget { readonly sequenceId: Identifier; readonly collection: string | null; readonly id: Identifier }
export interface AnnotationFocusItem extends AnnotationFocusTarget { readonly stored: boolean }
export interface AnnotationFocus { readonly items: readonly AnnotationFocusItem[] }
export interface FocusOptions { readonly selection?: ViewSelection; readonly previous?: AnnotationFocus | null }
export interface ViewSnapshot {
  readonly selection?: ViewSelection | null;
  readonly focus?: AnnotationFocus | null;
  readonly display: DisplaySettings;
  readonly panes: Readonly<Record<string, Camera>>;
  readonly fields: Readonly<Record<string, unknown>> & { readonly navigation?:ViewNavigation|null; readonly findTool?:FindState; readonly propertiesTool?:{ readonly tabId?:string } };
}
export interface EditorPreferencePort {
  writeDefaults(value: DisplaySettings): void;
  writeView(key: ViewKey, patch: Partial<ViewSnapshot>): void;
}
export interface RestoreTicket { readonly key: ViewKey; readonly generation: number }
export interface EditorSource { readonly sequenceId: Identifier; readonly molecule: Readonly<SequencedMolecule> }
export interface EditorEditRequest {
  readonly targetId: Identifier; readonly baseSequenceData: Readonly<Molecule>;
  readonly events: readonly EditEventInput[]; readonly observedSequence?: string;
}

/** The actual document-scoped owner port. Native and canonical panes share it. */
export interface DocumentViewState {
  readonly documentKey: string;
  readonly sceneKey: string;
  interactionVersion(): number;
  subscribe(listener: () => void): () => void;
  getSnapshot(): number;
  read(field: 'selection'): ViewSelection | null;
  read(field: 'navigation'): ViewNavigation | null;
  read(field: 'findTool'): FindState | undefined;
  read(field: 'propertiesTool'): ViewSnapshot['fields']['propertiesTool'];
  read(field: 'focus'): AnnotationFocus | null;
  read(field: 'display', pane?: string, materialId?: Identifier): ConfiguredDisplaySettings;
  read(field: 'camera', pane?: string, materialId?: Identifier): Camera | undefined;
  read(field: string, pane?: string, materialId?: Identifier): unknown;
  select(selection: ViewSelection | null, intent?: ViewIntent): unknown;
  navigate(selection: ViewSelection, options: Pick<ViewNavigation,'edge'|'sourcePaneId'|'heldSourceViewKind'>): void;
  pendingNavigation(paneId: string): ViewNavigation | null;
  consumeNavigation(paneId: string, requestId: number): void;
  focusAnnotation(target: AnnotationFocusTarget | null, options?: FocusOptions): void;
  deleteFocusedAnnotations(deleteSequence?: boolean): Promise<boolean>;
  prepareMaterial(id: Identifier): void;
  beginInteraction(materialId?: Identifier): void;
  write(field: string, value: unknown, intent: ViewIntent, pane?: string, materialId?: Identifier): unknown;
}
