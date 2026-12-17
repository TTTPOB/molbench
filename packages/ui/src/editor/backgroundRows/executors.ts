import { createRowTranslationFacts } from '@molbench/core/editor/analysis';
import { createCutsiteAnalysis, type CutsiteInput } from '@molbench/core/editor/cutsites';

type TranslationArguments = Parameters<ReturnType<typeof createRowTranslationFacts>>;

export function createTranslationExecutor() {
  const analyze = createRowTranslationFacts();
  return ({ molecule, settings, supplied, includeTranslations }: {
    molecule: TranslationArguments[0];
    settings: TranslationArguments[1];
    supplied: TranslationArguments[2];
    includeTranslations: boolean;
  }) => analyze(molecule, settings, supplied, includeTranslations);
}

export function createCutsiteExecutor() {
  const analyze = createCutsiteAnalysis();
  return ({ sequence, circular, catalog, names }: Pick<CutsiteInput['molecule'], 'sequence' | 'circular'> & Pick<CutsiteInput, 'catalog' | 'names'>) =>
    analyze({ molecule: { sequence, circular, extraLines: [] }, catalog, names });
}
