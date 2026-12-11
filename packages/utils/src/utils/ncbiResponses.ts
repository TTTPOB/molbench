import { t } from '@molbench/i18n/runtime';

// Third-party I/O shapes, sampled 2026-10-28. Unread fields remain opaque.
type Rule = 'string' | 'number' | 'object' | { fields: Fields } | { first: Rule } | { optional: Rule };
type Fields = { readonly [key: string]: Rule };
type Value<R> = R extends 'string' ? string : R extends 'number' ? number : R extends 'object' ? Record<string, unknown>
  : R extends { fields: infer F extends Fields } ? Row<F> : R extends { first: infer H } ? [Value<H>, ...unknown[]]
    : R extends { optional: infer O } ? Value<O> : never;
type Row<F extends Fields> = Record<string, unknown> & { [K in keyof F as F[K] extends { optional: Rule } ? never : K]: Value<F[K]> }
  & { [K in keyof F as F[K] extends { optional: Rule } ? K : never]?: Value<F[K]> };
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
export const ncbiFields = {
  taxon: { sci_name: 'string', tax_id: 'string', rank: { optional: 'string' } },
  reference: { accession: 'string' },
  assembly: { accession: 'string', current_accession: 'string', paired_accession: { optional: 'string' }, organism: { fields: { tax_id: 'number', organism_name: 'string' } }, assembly_info: { fields: { assembly_status: 'string' } }, annotation_info: { optional: 'object' } },
  gene: { annotation: { fields: { symbol: 'string', locus_tag: 'string', name: 'string', genomic_regions: { first: { fields: { gene_range: { fields: { accession_version: 'string', range: { first: { fields: { begin: 'string', end: 'string', orientation: 'string' } } } } } } } } } } },
  sequence: { chr_name: 'string', refseq_accession: 'string' },
  nuccore: { taxid: 'number', accessionversion: 'string' },
  taxonomy: { scientificname: 'string' },
} satisfies Record<string, Fields>;
export type NcbiRows = { [K in keyof typeof ncbiFields]: Row<typeof ncbiFields[K]>[] };
export type NcbiTaxon = NcbiRows['taxon'][number];
export type NcbiGeneReport = NcbiRows['gene'][number];
export type AssemblyReport = NcbiRows['assembly'][number];
export class NcbiResponseShapeError extends Error {
  constructor() { super(t('ui:ncbiResponseLoadFailed')); }
}
function matches(value: unknown, rule: Rule): boolean {
  if (typeof rule === 'string') return rule === 'object' ? object(value) : typeof value === rule && (rule !== 'number' || Number.isFinite(value));
  if ('optional' in rule) return matches(value, rule.optional);
  if ('first' in rule) return Array.isArray(value) && value.length > 0 && matches(value[0], rule.first);
  return object(value) && Object.entries(rule.fields).every(([key, field]) => Object.hasOwn(value, key) ? matches(value[key], field) : typeof field === 'object' && 'optional' in field);
}
function rows<F extends Fields>(value: unknown, fields: F): value is Row<F>[] {
  return Array.isArray(value) && value.every((item: unknown) => matches(item, { fields }));
}
export function readNcbiResponse<K extends keyof NcbiRows>(kind: K, raw: unknown): NcbiRows[K];
export function readNcbiResponse(kind: keyof NcbiRows, raw: unknown): unknown {
  if (!object(raw)) throw new NcbiResponseShapeError();
  // The public taxonomy/gene endpoints return exactly {} for no matches.
  if ((kind === 'taxon' || kind === 'gene') && Object.keys(raw).length === 0) return [];
  let entries: unknown;
  if (kind === 'nuccore' || kind === 'taxonomy') {
    if (!object(raw.result) || !Array.isArray(raw.result.uids)) throw new NcbiResponseShapeError();
    if (raw.result.uids.length === 0) return [];
    const uid: unknown = raw.result.uids[0];
    if (typeof uid !== 'string') throw new NcbiResponseShapeError();
    entries = [raw.result[uid]];
  } else {
    entries = raw[kind === 'taxon' ? 'sci_name_and_ids' : 'reports'];
    // Reference lookup reads only the first report; the other catalogue callers read all rows.
    if (kind === 'reference' && Array.isArray(entries)) entries = entries.slice(0, 1);
  }
  if (!rows(entries, ncbiFields[kind])) throw new NcbiResponseShapeError();
  return entries;
}
