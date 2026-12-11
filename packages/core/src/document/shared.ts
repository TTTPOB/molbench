import { current, isDraft } from 'immer';
import type { ExtensionMap, ExtensionValue } from '@molbench/protocol/schema';

export class CoreError extends Error {
  declare code: string;
  declare details: Record<string, unknown>;

  constructor(code: string, message: string | undefined, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'CoreError';
    this.code = code;
    this.details = details;
  }
}

// Copies are for editable proposals/IO, never for published controller reads.
export const snapshot = <T>(value: T): T => isDraft(value) ? current(value) : value;
export const copy = <T>(value: T): T => structuredClone(snapshot(value));
export const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function sameContent(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => sameContent(item, b[index]));
  }
  if (a != null && b != null && typeof a === 'object' && typeof b === 'object') {
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return false;
    return keys.every(key => Object.hasOwn(b, key) && sameContent(Reflect.get(a, key), Reflect.get(b, key)));
  }
  return false;
}

export function requireCore(condition: unknown, code: string, message: string, details?: Record<string, unknown>): asserts condition {
  if (!condition) throw new CoreError(code, message, details);
}

export function assertJson<Value extends Record<string, unknown>>(value: Value, path?: string): asserts value is Value & ExtensionMap;
export function assertJson(value: unknown, path?: string): asserts value is ExtensionValue;
export function assertJson(value: unknown, path = 'project'): asserts value is ExtensionValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  requireCore(typeof value === 'object' && (Array.isArray(value)
    || Object.getPrototypeOf(value) === Object.prototype), 'NON_JSON_VALUE',
  `${path} is not a lossless JSON value`, { path });
  for (const [key, child] of Object.entries(value)) assertJson(child, `${path}.${key}`);
}
