import type { Candidate, Preview } from '@molbench/core/document/controller';
import { t } from '@molbench/i18n';
import type { Entry } from '@molbench/protocol/schema';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';
import { displayLabel } from '@molbench/core/document/historyLabel';
import { sourceDisplayName } from '@molbench/ui/components/sources/sourceDisplayName';

const METHODS = new Set(['gibson_assembly', 'restriction', 'ligation', 'restriction_and_ligation', 'pcr',
  'polymerase_extension', 'oligonucleotide_hybridization', 'simple_pair']);

export function methodDisplayName(method: unknown, translate = t) {
  return typeof method === 'string' && METHODS.has(method) ? translate(`collab:candidateTitles.methods.${method}`) : method;
}

const LABEL_KEYS = {
  INITIAL_PROJECT: 'collab:history.initial',
  MARK_DOWNSTREAM_PENDING: 'collab:scheme.markDownstream', KEEP_CURRENT_VERSION: 'collab:scheme.keepCurrentVersion',
  MANUAL_EDIT_COPY: 'collab:candidateTitles.edit', REPLAY_REPLACEMENT_VARIANT: 'collab:candidateTitles.replay',
  NEW_VARIANT_BRANCH: 'collab:candidateTitles.variant',
};

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

export function labelForDisplay(label: Candidate['label'] | Preview['label'], translate = t) {
  if (label == null || typeof label === 'string') return label;
  if (!isRecord(label) || typeof label.code !== 'string') return String(label);
  const code = label.code;
  const params = isRecord(label.params) ? label.params : undefined;
  if (code === 'SAVE_PROJECT_DETAILS' && !(typeof params?.name === 'string' && params.name.trim())) return translate('collab:business.SAVE_UNNAMED_PROJECT_DETAILS');
  if (code === 'NATIVE_OPERATION_LABEL') {
    if (params?.type === 'draft') return translate('collab:candidateTitles.confirmedEdit');
    return translate('collab:candidateTitles.native', { method: typeof params?.type === 'string' ? sourceDisplayName(params.type) : undefined });
  }
  if (code === 'DESIGNED_PRIMERS_LABEL') return translate('collab:candidateTitles.primers', { method: methodDisplayName(params && 'v0' in params ? params.v0 : undefined, translate), count: params && 'v1' in params ? params.v1 : undefined });
  return translate(Object.entries(LABEL_KEYS).find(([key]) => key === code)?.[1] || `collab:business.${code}`, params);
}

/** Localize only explicit system descriptors; user-supplied text remains byte-for-byte unchanged. */
export function historyEntryTitle(entry: Entry, project?: ValidatedProject, translate = t) {
  return displayLabel(entry, project, {
    system: label => labelForDisplay(label, translate),
    material: (name, recordIndex) => recordIndex === null ? name : translate('ui:materialRecord', { name, index: recordIndex }),
    combine: (operation, materials) => translate('collab:history.operationMaterial', { operation, material: materials.join(translate('collab:shared.listSeparator')) }),
  });
}

// Only the material-import constructor produces materialRecords and selectedRecords together.
export function hasMaterialImportRecords(candidate: Pick<Candidate, 'materialRecords' | 'selectedRecords'>): candidate is Pick<Extract<Candidate, { materialRecords: unknown }>, 'materialRecords' | 'selectedRecords'> {
  return Boolean(candidate.materialRecords);
}

/** System labels are descriptors; supplied text is user data, never a translation key. */
export function candidateDisplayPreview(preview: Preview | null | undefined) {
  if (!preview) return null;
  const nativeOperation = preview.candidates.length > 0 && preview.candidates.every(candidate => candidate.kind === 'operation' || candidate.kind === 'project' && candidate.addedPrimerIds?.length);
  const label = labelForDisplay(preview.label) ?? (nativeOperation
    ? t('collab:candidateTitles.native', { method: sourceDisplayName(preview.candidates[0].source?.type) })
    : preview.method === 'replay_project' ? t('collab:candidateTitles.replay') : null);
  const candidates = preview.candidates.map((candidate, index) => {
    let displayLabel = labelForDisplay(candidate.label);
    if (displayLabel == null) {
      if (candidate.kind === 'project' && hasMaterialImportRecords(candidate)) displayLabel = t(`collab:collabPanels.materialTitles.${preview.method}`, { count: candidate.selectedRecords.length });
      else displayLabel = candidate.name || t('collab:candidateTitles.candidate', { index: index + 1 });
    }
    return { ...candidate, id: candidate.candidateId, label: displayLabel };
  });
  return { ...preview, label: label === null && candidates.length === 1 ? candidates[0].label : label, candidates };
}
