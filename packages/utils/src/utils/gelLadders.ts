import useLocalStorageState from 'tg-use-local-storage-state';
import { t } from '@molbench/i18n';

export interface GelLadder { value: string; label: string; markings: readonly number[] }
export const defaultGelLadders: readonly GelLadder[] = [
  { value: 'geneRuler1KB', label: 'GeneRuler 1kb + DNA 75-20,000 bp', markings: [20000,10000,7000,5000,4000,3000,2000,1500,1000,700,500,400,300,200,75] },
  { value: 'geneRuler100BP', label: 'GeneRuler 100bp + DNA 100-3000 bp', markings: [3000,2000,1500,1200,1000,900,800,700,600,500,400,300,200,100] },
  { value: 'invitrogen1KbPlus', label: 'Invitrogen 1kb + DNA 100-15,000 bp', markings: [15000,10000,8000,7000,6000,5000,4000,3000,2000,1500,1000,850,650,500,400,300,200,100] },
];
// Keep the mature shared preference producer and key; the presentation receives controlled values.
export const useGelLadders = () => useLocalStorageState<GelLadder[]>('tg-additional-ladder', { defaultValue: [] });
export function validateGelLadder(value: unknown): GelLadder {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(t('ove:ladderMissing'));
  if (!('value' in value) || typeof value.value !== 'string' || !value.value.trim()) throw new Error(t('ove:ladderInvalidField', { field: 'value' }));
  if (!('label' in value) || typeof value.label !== 'string' || !value.label.trim()) throw new Error(t('ove:ladderInvalidField', { field: 'label' }));
  const markings = 'markings' in value ? value.markings : undefined;
  if (!Array.isArray(markings) || !markings.every((size: unknown): size is number => typeof size === 'number' && Number.isSafeInteger(size) && size > 0)
    || !markings.some(size => size > 1)) throw new Error(t('ove:ladderInvalidField', { field: 'markings' }));
  return { value: value.value, label: value.label, markings: [...markings] };
}

/** Preserve the mature logarithmic gel projection. Offset is measured from the gel bottom. */
export const gelBandOffset = (height: number, size: number, upperBoundary: number) => (height * Math.log(size)) / Math.log(upperBoundary) - 55;
