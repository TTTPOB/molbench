import { t } from '@molbench/i18n';
import { primerTabularRows } from '@molbench/utils/primersToTabularFile';
import type { Annotation, Primer } from '@molbench/protocol/schema';

type ScientificRow = ReturnType<typeof primerTabularRows>[number];
type ExportRow = Partial<ScientificRow> & Pick<Primer, 'notes'> & {
  full5to3Sequence?: Primer['sequence'];
  annotationIds?: readonly Annotation['id'][];
};
type ExportColumn = { key: string; scopes?: readonly string[]; value: (row: ExportRow) => string | number };

const HUMAN_NOTE_FIELDS = ['note', 'description', 'comment'];

export function formatPrimerOtherMetadata(notes: unknown) {
  if (!notes || typeof notes !== 'object' || Array.isArray(notes)) return '';
  const entries: [string, unknown][] = Object.entries(notes);
  const metadata = Object.fromEntries(entries.filter(([key]) => !HUMAN_NOTE_FIELDS.includes(key)));
  return Object.keys(metadata).length ? JSON.stringify(metadata, null, 2) : '';
}

export function formatPrimerNotes(value: unknown): string {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(formatPrimerNotes).filter(Boolean).join('; ');
  if (typeof value === 'object') return HUMAN_NOTE_FIELDS
    .map(key => { const field: unknown = Reflect.get(value, key); return formatPrimerNotes(field); }).filter(Boolean).join('; ');
  return String(value);
}

const scientificFields: readonly (keyof ScientificRow)[] = ['id', 'melting_temperature', 'gc_content', 'homodimer_melting_temperature', 'homodimer_deltaG', 'hairpin_melting_temperature', 'hairpin_deltaG', 'pcr_source_id', 'binding_length', 'binding_melting_temperature', 'binding_gc_content', 'heterodimer_melting_temperature', 'heterodimer_deltaG'];
export const PRIMER_EXPORT_COLUMNS: readonly ExportColumn[] = [
  { key: 'name', value: row => row.name ?? '' },
  { key: 'sequence', value: row => row.full5to3Sequence ?? '' },
  { key: 'length', value: row => row.full5to3Sequence ? row.full5to3Sequence.length : '' },
  { key: 'notes', value: row => formatPrimerNotes(row.notes) },
  { key: 'bindingSiteCount', scopes: ['dna'], value: row => row.annotationIds?.length ?? '' },
  { key: 'otherMetadata', value: row => formatPrimerOtherMetadata(row.notes) },
  ...scientificFields.map(key => ({ key, scopes: ['project'], value: (row: ExportRow) => row[key] ?? '' })),
];

export function availablePrimerExportColumns(rows: readonly ExportRow[], scope: string) {
  return PRIMER_EXPORT_COLUMNS.filter(column => (!column.scopes || column.scopes.includes(scope))
    && rows.some(row => column.value(row) !== '' && column.value(row) != null));
}

export function projectPrimerExportRows<Entry extends Parameters<typeof primerTabularRows>[0][number]>(primers: readonly Entry[], pcrDetails: Parameters<typeof primerTabularRows>[1]) {
  const details = primerTabularRows(primers, pcrDetails);
  return primers.map((primer, index) => ({ ...primer, ...details[index], full5to3Sequence: primer.sequence }));
}

const escapeHtml = (value: unknown) => String(value).replace(/[&<>"']/g, char => {
  const escapes: Readonly<Record<string, string>> = {
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  };
  return escapes[char];
});

export function primerExportTable(rows: readonly ExportRow[], columnKeys: readonly string[]) {
  const columns = PRIMER_EXPORT_COLUMNS.filter(column => columnKeys.includes(column.key));
  return [columns.map(column => t('ui:primerExport.columns.' + column.key)), ...rows.map(row => columns.map(column => column.value(row)))];
}

export function serializePrimerDelimited(rows: readonly ExportRow[], columnKeys: readonly string[], delimiter = '\t') {
  const quote = (value: unknown) => {
    const text = String(value);
    return /["\r\n]/.test(text) || text.includes(delimiter) ? '"' + text.replaceAll('"', '""') + '"' : text;
  };
  return primerExportTable(rows, columnKeys).map(row => row.map(quote).join(delimiter)).join('\r\n');
}

export function serializePrimerHtml(rows: readonly ExportRow[], columnKeys: readonly string[]) {
  const [head, ...body] = primerExportTable(rows, columnKeys);
  const cells = (row: readonly (string | number)[], tag: string) => row.map(value => '<' + tag + ' style="white-space:pre-wrap">' + escapeHtml(value) + '</' + tag + '>').join('');
  return '<table><thead><tr>' + cells(head, 'th') + '</tr></thead><tbody>' + body.map(row => '<tr>' + cells(row, 'td') + '</tr>').join('') + '</tbody></table>';
}

export async function copyPrimerTable(rows: readonly ExportRow[], columnKeys: readonly string[]) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    throw new Error(t('ui:primerExport.clipboardUnavailable'));
  }
  await navigator.clipboard.write([new ClipboardItem({
    'text/html': new Blob([serializePrimerHtml(rows, columnKeys)], { type: 'text/html' }),
    'text/plain': new Blob([serializePrimerDelimited(rows, columnKeys)], { type: 'text/plain' }),
  })]);
}
