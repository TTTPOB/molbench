import { t } from '@molbench/i18n/runtime';
import type { BindingEvidence, PrimerBinding, PrimerCheck } from '@molbench/protocol/schema';

export const unknownText = () => t('collab:business.UNKNOWN_VALUE');
export const bindingStatusText = (status: BindingEvidence['status'] | PrimerCheck['bindingStatus']) => t(`collab:business.bindingStatus.${status}`);
export function provenanceText(provenance: PrimerBinding['provenance']) {
  if (provenance == null) return unknownText();
  const pcr = /^PCRSource (.+)$/.exec(provenance);
  if (pcr) return t('collab:business.bindingProvenance.pcr', { id: pcr[1] });
  return t(`collab:business.bindingProvenance.${provenance}`);
}
