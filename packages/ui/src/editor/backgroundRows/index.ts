import { useMemo } from 'react';
import { canComputeRowFacts, needsRowTranslationFacts, projectRowAppearance, type AnalysisSettings } from '@molbench/core/editor/analysis';
import type { Analysis, Content, FrozenTranslations, PrimerPaints } from '@molbench/core/editor/types';
import { defineTask, useBackgroundTask } from '../../background/index.ts';
import type { RequestedFacts } from '../../background/index.ts';
import { createTranslationExecutor } from './executors.ts';
import { createCutsiteClient } from './cutsiteClient.ts';

const createTranslations = defineTask(() => new Worker(new URL('./translations.worker.ts', import.meta.url), { type: 'module' }), createTranslationExecutor);
const empty = [] as const;
const readyEmpty = { phase: 'ready', value: empty } as const;
const unrequested = { phase: 'unrequested' } as const;

type RowFacts = { translations: RequestedFacts<Analysis['translations']>; cutsites: RequestedFacts<Analysis['cutsites']>; orfs: RequestedFacts<Analysis['orfs']> };

/** Pending layers never block access to current content, recorded cuts or primer paint. */
export function useBackgroundRowAnalysis(content: Content, supplied?: FrozenTranslations, projections?: PrimerPaints,
  settings?: AnalysisSettings, includeTranslations?: boolean, resolved?: Analysis): RowFacts & { analysis: Analysis };
export function useBackgroundRowAnalysis(content: Content | null, supplied?: FrozenTranslations, projections?: PrimerPaints,
  settings?: AnalysisSettings, includeTranslations?: boolean, resolved?: Analysis): RowFacts & { analysis: Analysis | null };
export function useBackgroundRowAnalysis(content: Content | null, supplied?: FrozenTranslations, projections?: PrimerPaints,
  settings?: AnalysisSettings, includeTranslations = true, resolved?: Analysis) {
  const { orfs: orfSettings, frames, catalog, enzymeNames: names, recorded } = settings ?? {};
  const { sequence, circular } = content ?? {};
  const molecule = content?.molecule;
  const isOligo = molecule?.isOligo, features = molecule?.features, authoredTranslations = molecule?.translations;
  const eligible = !resolved && canComputeRowFacts(molecule, recorded);
  const translationInput = useMemo(() => {
    if (!eligible || sequence === undefined) return null;
    const source = { sequence, circular, isOligo, features, translations: authoredTranslations, extraLines: [] };
    const settings = { orfs: orfSettings, frames };
    return needsRowTranslationFacts(source, settings, supplied, includeTranslations)
      ? { molecule: source, settings, supplied, includeTranslations } : null;
  }, [eligible, sequence, circular, isOligo, features, authoredTranslations, includeTranslations, orfSettings, frames, supplied]);
  const cutsiteInput = useMemo(() => eligible && sequence !== undefined && catalog ? {
    sequence, circular, catalog, names,
  } : null, [eligible, sequence, circular, catalog, names]);
  const sequenceFacts = useBackgroundTask(createTranslations, translationInput);
  const cutsiteFacts = useBackgroundTask(createCutsiteClient, cutsiteInput);
  const translations: RequestedFacts<Analysis['translations']> = !includeTranslations ? unrequested : !translationInput ? readyEmpty
    : sequenceFacts.phase === 'ready' ? { phase: 'ready', value: sequenceFacts.value.translations } : sequenceFacts;
  const orfs: RequestedFacts<Analysis['orfs']> = !orfSettings ? unrequested : !translationInput ? readyEmpty
    : sequenceFacts.phase === 'ready' ? { phase: 'ready', value: sequenceFacts.value.orfs } : sequenceFacts;
  const cutsites: RequestedFacts<Analysis['cutsites']> = !catalog ? unrequested : !cutsiteInput ? readyEmpty : cutsiteFacts;
  const visibleTranslations = translations.phase === 'ready' ? translations.value : empty;
  const visibleOrfs = orfs.phase === 'ready' ? orfs.value : empty;
  const visibleCutsites = cutsites.phase === 'ready' ? cutsites.value : empty;
  const appearance = useMemo(() => !resolved && content ? projectRowAppearance(content, projections, recorded) : null, [content, projections, recorded, resolved]);
  const analysis = useMemo<Analysis | null>(() => resolved ?? (content && appearance ? { content, ...appearance,
    translations: visibleTranslations, orfs: visibleOrfs, cutsites: visibleCutsites } : null),
  [content, appearance, visibleTranslations, visibleOrfs, visibleCutsites, resolved]);
  return { analysis, translations, cutsites, orfs };
}
