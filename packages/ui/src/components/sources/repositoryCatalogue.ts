import { businessError } from '@molbench/protocol/errors';
// Third-party catalogue shapes observed at their JSON I/O boundary, not project DTOs.
// 2026-10-28: SnapGene 2818 rows; iGEM 536; SEVA 234; OpenDNA 384.
type FieldKind = 'string' | 'number' | 'nullableString';
type Fields = Record<string, FieldKind>;
type Value<Kind extends FieldKind> = Kind extends 'string' ? string : Kind extends 'number' ? number : string | null;
type Row<Schema extends Fields> = { [Key in keyof Schema]: Value<Schema[Key]> } & Record<string, unknown>;

export const catalogueFields = {
  snapgene: { name: 'string', subpath: 'string' },
  igem: { 'Short Desc / Name': 'string', 'Part Name': 'string', 'Plasmid Backbone': 'nullableString', 'Index ID': 'number', 'Part URL': 'string' },
  seva: { Name: 'string', Resistance: 'string', ORI: 'string', Cargo: 'string', Gadget: 'string', FunctionType: 'string' },
  opendna: { id: 'string', plasmid_name: 'nullableString', collection: 'string', path: 'string' },
} satisfies Record<string, Fields>;

export type CatalogueRows = { [Kind in keyof typeof catalogueFields]: Row<typeof catalogueFields[Kind]>[] };
export type SnapgeneCatalogue = Record<string, { name: string; plasmids: CatalogueRows['snapgene'] }>;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function rows<Schema extends Fields>(value: unknown, fields: Schema): value is Row<Schema>[] {
  return Array.isArray(value) && value.every((item: unknown) => record(item) && Object.entries(fields).every(([key, kind]) => {
    if (!Object.hasOwn(item, key)) return false;
    const field = item[key];
    return kind === 'nullableString' ? field === null || typeof field === 'string'
      : kind === 'number' ? typeof field === 'number' && Number.isFinite(field) : typeof field === 'string';
  }));
}
function snapgene(value: unknown): value is SnapgeneCatalogue {
  return record(value) && Object.values(value).every(set => record(set) && typeof set.name === 'string' && rows(set.plasmids, catalogueFields.snapgene));
}

export function readRepositoryCatalogue(kind: 'snapgene', value: unknown): SnapgeneCatalogue;
export function readRepositoryCatalogue(kind: 'igem', value: unknown): CatalogueRows['igem'];
export function readRepositoryCatalogue(kind: 'seva', value: unknown): CatalogueRows['seva'];
export function readRepositoryCatalogue(kind: 'opendna', value: unknown): CatalogueRows['opendna'];
export function readRepositoryCatalogue(kind: keyof typeof catalogueFields, value: unknown): SnapgeneCatalogue | CatalogueRows[keyof CatalogueRows] {
  switch (kind) {
    case 'snapgene': if (snapgene(value)) return value; break;
    case 'igem': if (rows(value, catalogueFields.igem)) return value; break;
    case 'seva': if (rows(value, catalogueFields.seva)) return value; break;
    case 'opendna': if (rows(value, catalogueFields.opendna)) return value; break;
  }
  throw businessError('REPOSITORY_CATALOGUE_INVALID');
}
