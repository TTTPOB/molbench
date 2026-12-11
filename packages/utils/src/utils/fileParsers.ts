import { t } from '@molbench/i18n/runtime';
import { dnaNonEmpty } from './sequenceValidation.ts';
import { readSubmittedTextFile } from './browserFileReaders.ts';

async function readDelimitedRows(fileUploaded: File, requiredHeaders: readonly string[], ignoreHeaderCase: boolean) {

  const fileContent = await readSubmittedTextFile(fileUploaded);
  const allLines = fileContent.split(/\r\n|\r|\n/);

  let delimiter = null;
  if (fileUploaded.name.endsWith('.csv')) {
    delimiter = new RegExp('[,;]');
  } else if (fileUploaded.name.endsWith('.tsv')) {
    delimiter = /\t/;
  } else {
    throw Object.assign(new Error(t('ui:inputErrors.delimitedFormat')), { code: "INVALID_DELIMITED_FILE_FORMAT" });
  }
  // Remove empty lines
  const sourceLines = allLines.map((line, index) => ({ line, sourceLine: index + 1 })).filter(({ line }) => line.trim() !== '');
  const lines = sourceLines.map(({ line }) => line);

  // If any line contains , and ;, throw an error
  if (fileUploaded.name.endsWith('.csv') && fileContent.includes(',') && fileContent.includes(';')) {
    throw Object.assign(new Error(t('ui:inputErrors.mixedDelimiters')), { code: "MIXED_FILE_DELIMITERS" });
  }

  if (lines.length === 0) {
    throw Object.assign(new Error(t('ui:inputErrors.emptyFile')), { code: "EMPTY_FILE" });
  }

  let headers = lines[0].split(delimiter).map((header) => header.trim());
  if (ignoreHeaderCase) {
    headers = headers.map((header) => header.toLowerCase());
  }

  const missingHeaders = requiredHeaders.filter(
    (header) => !headers.includes(header),
  );

  if (missingHeaders.length > 0) {
    throw Object.assign(new Error(t('ui:inputErrors.headersMissing', { headers: missingHeaders.join(', ') })), { code: "FILE_HEADERS_MISSING" });
  }

  // All lines should have the same number of tabs
  if (lines.some((line) => line.split(delimiter).length !== headers.length)) {
    throw Object.assign(new Error(t('ui:inputErrors.columnsDiffer')), { code: "INCONSISTENT_FILE_COLUMNS" });
  }
  return sourceLines.slice(1).map(({ line, sourceLine }) => {
    const values = line.split(delimiter);
    const obj: Record<string, string> = {};
    headers.forEach((header, i) => {
      obj[header] = values[i];
    });
    return { record: obj, sourceLine };
  });
};

export async function delimitedFileToJson(fileUploaded: File, requiredHeaders: readonly string[] = [], ignoreHeaderCase = false) {
  const rows = await readDelimitedRows(fileUploaded, requiredHeaders, ignoreHeaderCase);
  return rows.map(({ record }) => record);
}

export const primersFromTextFile = async (fileUploaded: File, existingNames: readonly string[]) => {
  const rows = await readDelimitedRows(fileUploaded, ['name', 'sequence'], true);
  return rows.map(({ record, sourceLine }) => {
    const primer = record as Record<'name' | 'sequence', string> & Record<string, string>;
    if (existingNames.includes(primer.name)) {
      return { ...primer, error: 'existing' } satisfies { error: 'existing' };
    } else if (!dnaNonEmpty.test(primer.sequence)) {
      return { ...primer, error: 'PRIMER_SEQUENCE_REQUIRED', sourceLine } satisfies { error: 'PRIMER_SEQUENCE_REQUIRED'; sourceLine: number };
    }
    return { ...primer, error: '' } satisfies { error: '' };
  });
};
