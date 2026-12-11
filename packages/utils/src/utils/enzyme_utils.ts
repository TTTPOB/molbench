import type { EnzymeDefinition } from '@molbench/protocol/schema';

export function getEnzymeRecognitionSequence(name: string | null | undefined, enzymesByName: Readonly<Record<string, Pick<EnzymeDefinition, 'site'>>>) {
  return name ? enzymesByName[name.toLowerCase()]?.site || '' : '';
}
