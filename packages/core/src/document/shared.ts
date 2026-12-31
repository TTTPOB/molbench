import { businessError, type SimpleErrorCode, type FailureDetails } from '@molbench/protocol/errors';
import { current, isDraft } from 'immer';
import type { ExtensionMap, ExtensionValue } from '@molbench/protocol/schema';

export type Refine<T, Fields> = { [Key in keyof T as Key extends keyof Fields ? never : Key]: T[Key] } & Fields;
export const integer = (value: unknown): value is number => Number.isInteger(value);

export const commandFields = (value: unknown): value is Record<string, unknown> => value !== null && (typeof value === 'object' || typeof value === 'function');
export const objectRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object';
export const field = (value: unknown, key: string): unknown => value == null ? undefined : Reflect.get(Object(value), key);

export class CoreError extends Error {
  declare code: SimpleErrorCode;
  declare params: Record<string, never>;
  declare details: FailureDetails;

  constructor(code: SimpleErrorCode, message: string | undefined, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'CoreError';
    Object.assign(this, businessError(code, {}, details));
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

export function requireCore(condition: unknown, code: SimpleErrorCode, message: string, details?: Record<string, unknown>): asserts condition {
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
