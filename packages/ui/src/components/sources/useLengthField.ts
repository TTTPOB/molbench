import { useProjectSelector } from '../WorkbenchViewContext';
import { useTranslation } from '@molbench/i18n';
import { recordedLength } from '../processGraphDetails';
import { useTaskParameter } from './sourceParameters';

// The editable draft and the confirmed record have independent values.
export function useLengthField(id: number | undefined, key: 'minimalAnnealing' | 'minimalHomology', initial: number) {
  const { t } = useTranslation('ui');
  const [value, setValue] = useTaskParameter<number | string>(key, initial);
  const recorded = useProjectSelector(cloning => {
    if (id === undefined) return undefined;
    const source = cloning.sources.find(item => item.id === id);
    if (!source || !cloning.sequences.some(sequence => sequence.id === id && sequence.type !== 'TemplateSequence')) return undefined;
    return recordedLength(source, cloning.replayRecipes?.[id], key === 'minimalAnnealing' ? 'minimal_annealing' : 'minimal_homology');
  });
  const helperText = recorded === undefined ? undefined : [
    recorded === null ? t('missingLength') : t('recordedLength', { value: recorded }),
    t('formDefaultLength', { value: initial }),
  ].join('\n');
  return [value, setValue, helperText] as const;
}
