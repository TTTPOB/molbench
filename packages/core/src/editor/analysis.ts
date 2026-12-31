import { currentPrimerCandidate } from '@molbench/utils/primerSelection';
import { createTranslationAnalysis, translationSettings } from './translations.ts';
import { createCutsiteAnalysis, type EnzymeRegistry, type RecordedMapCut, recordedMapSites } from './cutsites.ts';
import { createOrfAnalysis, type OrfSettings } from './orfs.ts';
import { annotations, type Analysis, type Content, type PrimerPaint, type PrimerPaints } from './types.ts';

export type AnalysisSettings = { orfs?: OrfSettings; frames?: readonly number[]; catalog?: EnzymeRegistry; enzymeNames?: readonly string[]; recorded?:{ cutsites:readonly RecordedMapCut[] } };

export function canComputeRowFacts(molecule: Content['molecule'] | undefined, recorded?: AnalysisSettings['recorded']) {
  return !!molecule && !molecule.isProtein && !molecule.noSequence && !recorded;
}

export function needsRowTranslationFacts(molecule: Content['molecule'], settings?: Pick<AnalysisSettings, 'orfs' | 'frames'>,
  includeTranslations = true) {
  if (settings?.orfs) return true;
  if (!includeTranslations) return false;
  if (settings?.frames?.length) return true;
  return annotations(molecule.translations).length > 0 || annotations(molecule.features).some(feature => feature.type === 'CDS');
}

export function createRowTranslationFacts() {
  const translate = createTranslationAnalysis(), findOrfs = createOrfAnalysis();
  return (molecule: Content['molecule'], settings: Pick<AnalysisSettings, 'orfs' | 'frames'> = {},
    includeTranslations = true): Pick<Analysis, 'translations' | 'orfs'> => ({
    translations: includeTranslations ? translate(molecule, translationSettings(settings.orfs, settings.frames)) : [],
    orfs: settings.orfs ? findOrfs(molecule, settings.orfs) : [],
  });
}

/** Attach caller-owned evidence to the current annotations without scanning the sequence. */
export function projectRowAppearance(content: Content, projections?: PrimerPaints, recorded?: AnalysisSettings['recorded']): Pick<Analysis, 'primerDisplayProjection' | 'recordedCutsites' | 'primers'> {
  if (content.molecule.isProtein) return { primers: [] };
  const recordedCutsites = recorded && recordedMapSites(recorded.cutsites, content.length);
  const primers = content.primers.map(annotation => {
    const projected = projections?.[String(annotation.id)];
    const search = annotation.bindingSearch;
    const candidate = currentPrimerCandidate(annotation);
    const paint: PrimerPaint = projected ?? (search?.stale ? { status: 'stale' } : candidate?.renderable && candidate.duplex?.columns?.length && candidate.templateLocation && candidate.strand != null
      ? { status: 'ready', columns: candidate.duplex.columns, templateLocation: candidate.templateLocation, strand: candidate.strand, thermodynamics:candidate.thermodynamics??undefined,threePrime:candidate.three_prime??undefined,structure_source:typeof candidate.duplex.structure_source==='string'?candidate.duplex.structure_source:undefined }
      : { status: search ? 'unavailable' : 'source-unresolved' });
    return { annotation, paint };
  });
  const included = new Set(primers.map(item => item.annotation.id));
  for (const projection of Object.values(projections ?? {})) if (projection.queryAnnotation && !projection.hidden && !included.has(projection.queryAnnotation.id)) {
    primers.push({ annotation: projection.queryAnnotation, paint: projection });
    included.add(projection.queryAnnotation.id);
  }
  return { primerDisplayProjection: projections, recordedCutsites, primers };
}

/** Synchronous analysis for non-interactive callers. Views request the same facts in workers. */
export function createRowAnalysis() {
  const translate = createRowTranslationFacts(), findCutsites = createCutsiteAnalysis();
  return (content: Content, projections?: PrimerPaints, settings?: AnalysisSettings): Analysis => {
    const canAnalyze = canComputeRowFacts(content.molecule, settings?.recorded);
    return { content, ...projectRowAppearance(content, projections, settings?.recorded),
      ...(canAnalyze && needsRowTranslationFacts(content.molecule, settings)
        ? translate(content.molecule, settings) : { translations: [], orfs: [] }),
      cutsites: canAnalyze && settings?.catalog ? findCutsites({ molecule: content.molecule, catalog: settings.catalog, names: settings.enzymeNames }) : [],
    };
  };
}
