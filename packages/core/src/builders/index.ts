import type { Molecule, MoleculeRecord, Primer, Source, Project, PrimerDesign } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { moleculeRecord } from '@molbench/utils/sequenceRecord';
import { normalizeSequenceData } from '../document/sequenceData.ts';
import { appendSourceSequence } from '../document/editAdapter.ts';
import { emptyProject } from '../document/projectConstruction.ts';
import { validateProject } from '../document/projectModel.ts';
import { normalizeEndChemistry } from '../endState.ts';

/** Construct a fresh design snapshot; saved records are validated, never repaired here. */
export function primerDesign({ sequenceIds = [], primerIds = [], templates = [], pairs = [], bindings = [], pairChecks = [], ...fields }: Partial<PrimerDesign> = {}): PrimerDesign {
  return { ...fields, sequenceIds, primerIds, templates, pairs, bindings, pairChecks };
}

type MoleculeInput = {
  bases: unknown; topology?: 'linear' | 'circular'; annotations?: Partial<Molecule>;
  ends?: { overhangCrick3prime?: Molecule['overhang_crick_3prime']; overhangWatson3prime?: Molecule['overhang_watson_3prime'];
    chemistry?: Parameters<typeof normalizeEndChemistry>[0] };
  name?: Molecule['name']; id?: NonNullable<Parameters<typeof moleculeRecord>[1]>['id'];
};
type PrimerInput = Record<string, unknown> & Pick<Primer, 'id' | 'name' | 'sequence' | 'notes' | 'endChemistry' | 'oligoFeatures'> & Partial<Pick<Primer, 'bindings'>>;
type MaterialInput = (
  | (MoleculeRecord & { molecule?: never; sequence?: never })
  | { molecule: MoleculeRecord; sequence?: never }
  | { molecule?: never; sequence: MoleculeRecord }
) & { source?: Source; id?: MoleculeRecord['id'] };

/** Construct DNA through the same boundary used by manual material input.
 * Callers describe biological content, never an exchange-cache/storage DTO.
 * Annotations are canonical, zero-based half-open, grouped by collection.
 */
export function molecule({ bases, topology = 'linear', annotations = {}, ends = {}, name = 'material', id = 1 }: MoleculeInput) {
  if (typeof bases !== 'string' || !dnaNonEmpty.test(bases)) throw businessError('INVALID_DNA_SEQUENCE');
  if (!['linear', 'circular'].includes(topology)) throw new TypeError('topology must be linear or circular');
  const data = normalizeSequenceData({ features: [], primers: [], extraLines: [], ...structuredClone(annotations), name, sequence: bases, circular: topology === 'circular',
    overhang_crick_3prime: ends.overhangCrick3prime ?? 0,
    overhang_watson_3prime: ends.overhangWatson3prime ?? 0,
    endChemistry: normalizeEndChemistry(ends.chemistry) } satisfies Molecule);
  return moleculeRecord(data, { id });
}

/** Build stored material from the public editor/inspection data contract.
 * This adapter owns representation fields; callers do not rebuild a storage DTO.
 */
export function moleculeFromSequenceData(sequenceData: Partial<Molecule>, { id = sequenceData.id ?? 1 }: { id?: MoleculeInput['id'] } = {}) {
  const { sequence, circular, name, overhang_crick_3prime, overhang_watson_3prime, endChemistry, ...annotations } = normalizeSequenceData(sequenceData);
  return molecule({ id, bases: sequence, name, topology: circular ? 'circular' : 'linear', annotations,
    ends: { overhangCrick3prime: overhang_crick_3prime, overhangWatson3prime: overhang_watson_3prime, chemistry: endChemistry } });
}

/** Construct a project with production ID/graph validation, preserving native import pairs.
 * materials: molecules, or { molecule, source }; imported { sequence, source } pairs also work.
 */
export function project({ materials = [], primers = [], description = '' }: {
  materials?: readonly MaterialInput[]; primers?: readonly PrimerInput[]; description?: string;
} = {}) {
  const initial = emptyProject();
  const constructed: Project = { ...initial, strategy: { ...initial.strategy,
    primers: primers.map(primer => ({ bindings: [], ...structuredClone(primer) } satisfies Primer)), description } };
  let result: Parameters<typeof appendSourceSequence>[0] = validateProject(constructed);
  for (const material of materials) {
    const sequence = material.molecule ?? material.sequence ?? material;
    const id = material.id ?? sequence.id;
    const source = material.source ?? { id, type: 'ManuallyTypedSource', input: [], restriction_enzymes: [], assembly: [], recombinases: [], options: [], output_name: sequence.molecular_content?.name ?? 'material' };
    result = appendSourceSequence(result, { source, sequence: { ...sequence, id } }).project;
  }
  return validateProject(result);
}
