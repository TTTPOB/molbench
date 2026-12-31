export const tsvCell = (value: string | number | null): string => {
  const text = String(value ?? '');
  return /[\t\r\n"]/u.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
};
