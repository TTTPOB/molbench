import type { Identifier, Molecule, Project } from '@molbench/protocol/schema';

export function uniqueMaterialName(baseName: string, existingNames: Iterable<string>): string {
  const used = new Set(existingNames);
  let name = baseName;
  for (let suffix = 1; used.has(name); suffix += 1) name = `${baseName}(${suffix})`;
  return name;
}

// Keep provenance lookup language-neutral; viewports format record suffixes and unnamed labels.
export function lookupMaterialName(sequenceId: Identifier | null | undefined, data: Pick<Molecule, 'name'>, project: Partial<Pick<Project, 'materialFiles'>> & { strategy: Pick<NonNullable<Project['strategy']>, 'sources'> }) {
  const source = project.strategy.sources.find(item => item.id === sequenceId);
  const name = source?.output_name?.trim() || data.name?.trim();
  if (name && !/^\.+$/.test(name) && name !== 'Untitled') return { name, recordIndex: null };
  const file = project.materialFiles?.find(item => item.sequenceIds?.some(id => id === sequenceId));
  const fileName = file?.name || source?.file_name;
  if (!fileName) return { name: null, recordIndex: null };
  const ids: readonly (Identifier | null | undefined)[] = file?.sequenceIds || project.strategy.sources.filter(item => item.file_name === fileName).map(item => item.id);
  return { name: fileName, recordIndex: ids.length > 1 ? ids.indexOf(sequenceId) + 1 : null };
}
