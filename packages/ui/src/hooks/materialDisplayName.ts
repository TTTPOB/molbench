import { t } from '@molbench/i18n';
import { lookupMaterialName } from '@molbench/utils/materialNames';

type NamingInputs = Parameters<typeof lookupMaterialName>;

// Labels are a projection. Original record bytes and backend source metadata remain unchanged.
export default function materialDisplayName(sequenceId: NamingInputs[0], data: NamingInputs[1], project: NamingInputs[2]) {
  return lookupMaterialName(sequenceId, data, project) ?? t('ui:materialUnnamed');
}
