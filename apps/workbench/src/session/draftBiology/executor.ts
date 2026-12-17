import { analyzeEditBiology } from '@molbench/core/biologicalChecks';

export type DraftCheckFacts = Required<Parameters<typeof analyzeEditBiology>>;
type DraftCheckInput = { facts: DraftCheckFacts; language: string };

export const createDraftCheckExecutor = (setLanguage?: (language: string) => Promise<unknown>) =>
  async ({ facts, language }: DraftCheckInput) => {
    // Only the worker needs to align its private translation runtime with the viewport.
    if (setLanguage) await setLanguage(language);
    return analyzeEditBiology(...facts);
  };
