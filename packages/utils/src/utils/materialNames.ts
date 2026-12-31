import type { Identifier, Molecule, Project } from '@molbench/protocol/schema';

export function uniqueMaterialName(baseName: string, existingNames: Iterable<string>): string {
  const used = new Set(existingNames);
  let name = baseName;
  for (let suffix = 1; used.has(name); suffix += 1) name = `${baseName}(${suffix})`;
  return name;
}

// Imported records already have names. Never reinterpret a user's rename as a parser placeholder.
export function lookupMaterialName(sequenceId: Identifier | null | undefined, data: Pick<Molecule, 'name'>, project: { strategy: Pick<NonNullable<Project['strategy']>, 'sources'> }) {
  const source = project.strategy.sources.find(item => item.id === sequenceId);
  return source?.output_name || data.name || null;
}
