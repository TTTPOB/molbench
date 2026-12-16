export function notesText(value: unknown, includeKey?: (key: string) => boolean): string {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(item => notesText(item, includeKey)).filter(Boolean).join('; ');
  if (typeof value === 'object') return Object.entries(value)
    .filter(([key]) => !includeKey || includeKey(key))
    .map(([key, child]) => {
      const text = notesText(child, includeKey);
      return text ? key + ': ' + text : '';
    }).filter(Boolean).join('; ');
  return String(value);
}
