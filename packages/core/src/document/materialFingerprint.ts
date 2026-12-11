import type { Molecule, MoleculeRecord, Primer } from '@molbench/protocol/schema';
import { MOLECULE_ANNOTATION_COLLECTIONS } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';

export const MATERIAL_FINGERPRINT_VERSION = 1;

// Canonical DTO objects contain JSON values. Sort object keys by code unit, not locale;
// arrays (including Location.parts) preserve the supplied read order.
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(item => canonicalJson(item)).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    const record: Record<string, unknown> = Object(value);
    return '{' + Object.keys(record).sort().filter(key => record[key] !== undefined)
      .map(key => JSON.stringify(key) + ':' + canonicalJson(record[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

// Carry the bank model, not unrelated template-specific search results from its file.
export function carriedPrimerContent<BankPrimer extends Primer>(primer: BankPrimer) {
  const { id: _id, bindings: _bindings, bindingSearch: _bindingSearch, ...content } = primer;
  return content;
}

/** Copy only the selected molecule record, remapping known local relationships. */
export function projectReferenceMaterial<Material extends Molecule>(
  record: MoleculeRecord & { molecular_content: Material },
  localId: number,
  mapPrimer: (id: number) => number,
) {
  const { molecular_content: molecule, primerBindings } = structuredClone(record);
  const self = new Set([record.id, molecule.id]);
  const physicalId = (data: Record<string, unknown>, field: string) => {
    if (data[field] == null) return;
    // Other template identities are historical in this snapshot; do not make
    // them point at unrelated local materials that happen to reuse the ID.
    if (self.has(data[field] as MoleculeRecord['id'])) data[field] = localId;
    else delete data[field];
  };
  const templateBasis = (data: Record<string, unknown> | undefined) => {
    if (!data) return;
    physicalId(data, 'sequenceId');
    delete data.documentKey;
  };
  const search = (data: { templateBasis?: Record<string, unknown> } & Record<string, unknown> | undefined) => {
    if (!data) return;
    physicalId(data, 'template_sequence_id');
    templateBasis(data.templateBasis);
  };
  const annotations = (values: Molecule['primers']) => {
    const entries = Array.isArray(values) ? values : Object.entries(values ?? {}).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, value]) => value);
    for (const annotation of entries) {
      if (annotation.primerId != null) annotation.primerId = mapPrimer(annotation.primerId);
      search(annotation.bindingSearch);
      annotations(annotation.oligoFeatures);
    }
  };
  molecule.id = localId;
  for (const field of MOLECULE_ANNOTATION_COLLECTIONS) annotations(molecule[field]);
  for (const binding of primerBindings) {
    if (binding.primerId != null) binding.primerId = mapPrimer(binding.primerId);
    for (const field of ['templateId', 'template_sequence_id', 'sourceId']) physicalId(binding, field);
    templateBasis(binding.templateBasis);
    annotations(binding.oligoFeatures);
  }
  return { molecular_content: molecule, primerBindings };
}

export async function fingerprintReferenceMaterial<BankPrimer extends Primer>(record: MoleculeRecord & { molecular_content: Molecule }, bank: readonly BankPrimer[]) {
  const primerIds = new Map<number, number>();
  const primers: BankPrimer[] = [];
  const { molecular_content: molecule, primerBindings } = projectReferenceMaterial(record, 0, id => {
    const existing = primerIds.get(id);
    if (existing !== undefined) return existing;
    const primer = bank.find(value => value.id === id);
    if (!primer) throw businessError('REFERENCE_MISSING_PRIMER', { primerId: id });
    const index = primers.length;
    primerIds.set(id, index);
    primers.push(primer);
    return index;
  });
  delete molecule.id;
  const payload = canonicalJson({ algorithm: 'SHA-256', version: MATERIAL_FINGERPRINT_VERSION,
    molecule, primerBindings, primers: primers.map(carriedPrimerContent) });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return { digest: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join(''), primers };
}

/** Hash material content rather than the archive, its history or source graph. */
export async function materialFingerprint(record: MoleculeRecord & { molecular_content: Molecule }, bank: readonly Primer[] = []) {
  return (await fingerprintReferenceMaterial(record, bank)).digest;
}
