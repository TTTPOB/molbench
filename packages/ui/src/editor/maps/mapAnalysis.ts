import type { AnnotationVisibility } from '@molbench/core/editor/viewTypes';
import type { Annotation } from '@molbench/protocol/schema';
import { defaultEnzymeDisplayFilter, selectEnzymeNames, type EnzymeDisplayFilter } from '@molbench/utils/enzymeDisplayFilter';
import { cutsiteCounts, type CanonicalCutsite, type EnzymeRegistry } from '@molbench/core/editor/cutsites';
import type { Orf } from '@molbench/core/editor/orfs';
import { isAnnotationVisible } from '@molbench/core/editor/rowLayout';
import type { Analysis, AnnotationLengthFilter } from '@molbench/core/editor/types';

export interface MapDisplay extends Readonly<Record<string, unknown>> {
  readonly preferredEnzymes?: readonly string[];
  readonly annotationVisibility?: AnnotationVisibility;
  readonly annotationLabelVisibility?: Readonly<Record<string, boolean>>;
  readonly overviewLabels?: boolean;
  readonly labelSize?: number;
  readonly labelLineIntensity?: number;
  readonly uppercaseSequenceMapFont?: string;
  readonly showCicularViewInternalLabels?: boolean;
  readonly restrictionEnzymes?: { readonly enzymeDisplayFilter?: EnzymeDisplayFilter };
  readonly minimumOrfSize?: number;
  readonly useAdditionalOrfStartCodons?: boolean;
  readonly frameTranslations?: Readonly<Record<string, boolean>>;
  readonly featureLengthsToHide?: AnnotationLengthFilter;
  readonly primerLengthsToHide?: AnnotationLengthFilter;
  readonly partLengthsToHide?: AnnotationLengthFilter;
}

export interface CircularMapAnalysis {
  readonly features: readonly Annotation[];
  readonly parts: readonly Annotation[];
  readonly primers: Analysis['primers'];
  readonly cutsites: readonly CanonicalCutsite[];
  readonly orfs: readonly Orf[];
}

/** Visibility projects the one fact model; it never matches DNA or translates. */
export function projectMapAnalysis(facts: Analysis, enzymeFilter: EnzymeDisplayFilter | undefined, rowDisplay: Parameters<typeof isAnnotationVisible>[2], catalog: EnzymeRegistry,
  groups: Readonly<Record<string, readonly string[]>>): CircularMapAnalysis {
  const names = new Set(selectEnzymeNames(catalog, cutsiteCounts(facts.cutsites), enzymeFilter ?? defaultEnzymeDisplayFilter, groups));
  return visibleMapAnalysis(facts, rowDisplay, facts.cutsites.filter(site => names.has(site.enzyme.name.toLowerCase())));
}

/** Static exports already carry the selected sites; apply the same annotation filters as the viewport. */
export function visibleMapAnalysis(facts: Analysis, rowDisplay: Parameters<typeof isAnnotationVisible>[2], cutsites = facts.cutsites): CircularMapAnalysis {
  const source = facts.content;
  const context = { length: source.length, circular: source.circular };
  return {
    features: source.features.filter(annotation => isAnnotationVisible(annotation, 'features', rowDisplay, context)),
    parts: source.parts.filter(annotation => isAnnotationVisible(annotation, 'parts', rowDisplay, context)),
    primers: facts.primers.filter(item => !item.paint.hidden && isAnnotationVisible(item.annotation, 'primers', rowDisplay, context)),
    cutsites,
    orfs: facts.orfs,
  };
}
