import { fail } from './errors.ts';
export type SchemaCases = { field: string; required: Record<string, string[]> };

/** Parse explicit closed cases for generators and reflection codecs. */
export function parseSchemaCases(comment: string | null | undefined, fields: readonly { name: string; type: string; repeated?: boolean }[]): SchemaCases | undefined {
  const lines = (comment || '').split('\n').map(line => line.trim()).filter(line => line.startsWith('@molbench:cases '));
  if (!lines.length) return undefined;
  const [, field, ...variants] = lines[0].split(/\s+/);
  const discriminator = fields.find(item => item.name === field);
  if (lines.length !== 1 || !discriminator || discriminator.type !== 'string' || discriminator.repeated || !variants.length) {
    fail('INVALID_SCHEMA_CASES', { path: field || '', expectedKeys: fields.map(item => item.name) });
  }
  const required: Record<string, string[]> = {};
  for (const variant of variants) {
    const [value, names, ...extra] = variant.split(':');
    const keys = names === undefined ? [] : names.split(',');
    if (!value || Object.hasOwn(required, value) || extra.length || keys.some(key => key === field || !fields.some(item => item.name === key))) {
      fail('INVALID_SCHEMA_CASES', { path: field, variant, unexpectedKeys: keys.filter(key => !fields.some(item => item.name === key)), expectedKeys: fields.map(item => item.name) });
    }
    required[value] = keys;
  }
  return { field, required };
}
