import { t } from "@molbench/i18n";

// Only annotation category labels are localized; annotation names remain user data.
export function getAnnotationLabel(type: string) {
  return t(`ove:annotationTypes.${type}`);
}

export const userDefinedTypes = [
  "parts",
  "features",
  "translations",
  "primers"
];

export const derivedDataTypes = ["cutsites", "orfs"];

export function getSingular(type: `${Exclude<import('../CircularView/drawAnnotations').DrawProps['annotationType'], 'dnaSequences'>}s`): import('../CircularView/drawAnnotations').DrawProps['annotationType'];
export function getSingular(type: string): string;
export function getSingular(type: string) {
  return type.slice(0, -1);
}

export const allTypes = [...userDefinedTypes, ...derivedDataTypes];
