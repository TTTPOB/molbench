import type { DeepLinkRange, DeepLinkTarget } from '@molbench/protocol/deepLinks';
import { CoordinateError, fromDisplay, toDisplay } from '@molbench/protocol/coordinates';
import { MOLECULE_ANNOTATION_COLLECTIONS, type Document, type Location, type Molecule } from '@molbench/protocol/schema';
import { locationEnvelope } from '@molbench/utils/coordinates';
import { projectSequenceData } from '../sequenceProjection.ts';
import { materialFingerprint } from './materialFingerprint.ts';
import type { ValidatedDraft } from './draftModel.ts';
import type { ValidatedProject } from './projectModel.ts';
import { withDraftMolecule } from './materialStatus.ts';
import { annotationList } from './sequenceDataAnnotations.ts';

export function deepLinkMaterial(project: ValidatedProject, document: Pick<Document, 'kind' | 'rootMoleculeId'>, sequenceId?: number) {
  const id = document.kind === 'molecule' ? document.rootMoleculeId : sequenceId;
  const record = project.strategy.sequences.find(record => record.id === id);
  if (record?.molecular_content && record.molecular_content.sequence?.length && !record.molecular_content.noSequence) {
    return { ...record, molecular_content: record.molecular_content };
  }
}

type Material = NonNullable<ReturnType<typeof deepLinkMaterial>>;
export function deepLinkDigest(project: ValidatedProject, material: Material, draft?: ValidatedDraft | null) {
  const current = draft?.targetId === material.id ? { ...material, molecular_content: withDraftMolecule(material.molecular_content, draft) } : material;
  return materialFingerprint(current, project.strategy.primers);
}

const coordinates = (molecule: Molecule) => ({ length: molecule.sequence?.length ?? 0, circular: !!molecule.circular });
export function deepLinkRange(location: Location, molecule: Molecule): DeepLinkRange | null {
  const context = coordinates(molecule), span = locationEnvelope(location, context);
  return span && toDisplay(span, context);
}

function rangeLocation(range: DeepLinkRange, molecule: Molecule): Location | null {
  try { return { operator: 'join', parts: [{ span: fromDisplay(range, coordinates(molecule)), strand: 0 }] }; }
  catch (error) { if (error instanceof CoordinateError) return null; throw error; }
}

function namedMatch<T>(items: T[], name: string, identity: (item: T) => { name?: string | null; id?: string | number | null }) {
  const names = items.filter(item => identity(item).name === name);
  if (names.length === 1) return names[0];
  const ids = items.filter(item => identity(item).id != null && String(identity(item).id) === name);
  return ids.length === 1 ? ids[0] : undefined;
}

export function resolveDeepLinkTarget(project: ValidatedProject, material: Material, target: DeepLinkTarget, draftMolecule?: Molecule): { location: Location | null; sourceId?: number } | null {
  const molecule = draftMolecule ?? material.molecular_content;
  if (target.kind === 'step') {
    const source = namedMatch(project.strategy.sources, target.name, source => ({ id: source.id, name: source.output_name }));
    if (source) return { sourceId: source.id, location: rangeLocation(target.range ?? { start: 1, end: coordinates(molecule).length }, molecule) };
  } else if (target.kind !== 'range') {
    const annotations = target.kind === 'primer'
      ? annotationList((draftMolecule ?? projectSequenceData(project, material.id)).primers)
      : MOLECULE_ANNOTATION_COLLECTIONS.filter(collection => collection !== 'primers')
        .flatMap(collection => annotationList(molecule[collection] ?? []));
    const match = namedMatch(annotations, target.name, annotation => annotation);
    if (match?.location?.parts.length) return { location: match.location };
  }
  const location = target.range && rangeLocation(target.range, molecule);
  return location ? { location } : null;
}

export function deepLinkTargetWithFallback(project: ValidatedProject, material: Material, target: DeepLinkTarget, draft?: ValidatedDraft | null): DeepLinkTarget | null {
  const draftMolecule = draft?.targetId === material.id ? draft.sequenceData : undefined;
  const molecule = draftMolecule ?? material.molecular_content;
  const resolved = resolveDeepLinkTarget(project, material, target.kind === 'range' ? target : { ...target, range: undefined }, draftMolecule);
  if (!resolved || (target.range && !rangeLocation(target.range, molecule))) return null;
  if (target.kind === 'range' || target.range) return target;
  const range = resolved.location && deepLinkRange(resolved.location, molecule);
  return range ? { ...target, range } : target;
}
