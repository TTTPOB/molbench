export type PropertyCellValue = string | number | null;
export type ColumnFilterOperator = 'contains' | 'notContains' | 'startsWith' | 'endsWith' | 'equal' | 'notEqual' | 'empty' | 'notEmpty' | 'gt' | 'gte' | 'lt' | 'lte' | 'between' | 'inList' | 'notInList';
export interface PropertyColumnFilter { operator: ColumnFilterOperator; value: string; upper: string }

// Preserve the mature DataTable comma tokenizer: terms are OR-ed, including empty terms.
export interface PropertySearchTerm { text: string; numeric: number | null }
export const parsePropertySearch = (query: string): readonly PropertySearchTerm[] => query.split(',').map(term => {
  const text = term.trim().toLowerCase(), numeric = Number.isNaN(Number(text)) ? NaN : parseFloat(text);
  return { text, numeric: Number.isNaN(numeric) ? null : numeric };
});
export function matchesPropertySearch(value: PropertyCellValue, terms: readonly PropertySearchTerm[]): boolean {
  if (value === null) return false;
  return terms.some(term => typeof value === 'number' ? term.numeric !== null && term.numeric === value : value.toLowerCase().includes(term.text));
}
export function matchesPropertyFilter(value: PropertyCellValue, filter: PropertyColumnFilter): boolean {
  const text = String(value ?? '').toLowerCase(), wanted = filter.value.toLowerCase();
  switch (filter.operator) {
    case 'empty': return value === null || value === '';
    case 'notEmpty': return value !== null && value !== '';
    case 'contains': return text.includes(wanted);
    case 'notContains': return !text.includes(wanted);
    case 'startsWith': return text.startsWith(wanted);
    case 'endsWith': return text.endsWith(wanted);
    case 'equal': return typeof value === 'number' ? value === Number(filter.value) : text === wanted;
    case 'notEqual': return typeof value === 'number' ? value !== Number(filter.value) : text !== wanted;
    case 'inList': return wanted.split(';').some(term => typeof value === 'number' ? Number(term.trim()) === value : text === term.trim());
    case 'notInList': return !wanted.split(';').some(term => typeof value === 'number' ? Number(term.trim()) === value : text === term.trim());
    case 'gt': return typeof value === 'number' && value > Number(filter.value);
    case 'gte': return typeof value === 'number' && value >= Number(filter.value);
    case 'lt': return typeof value === 'number' && value < Number(filter.value);
    case 'lte': return typeof value === 'number' && value <= Number(filter.value);
    case 'between': return typeof value === 'number' && value >= Number(filter.value) && value <= Number(filter.upper);
  }
}
