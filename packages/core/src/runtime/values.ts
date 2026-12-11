import type { Strategy } from '@molbench/protocol/schema';

export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export const nextId = (strategy: {
  [Key in 'sources' | 'sequences' | 'primers']: Array<NonNullable<Strategy[Key]>[number] & { id: number }>
}) => Math.max(0, ...[...strategy.sources, ...strategy.sequences, ...strategy.primers].map(x => x.id)) + 1;
