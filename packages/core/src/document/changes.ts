import type { Change, Op, PathSegment } from '@molbench/protocol/schema';
import { assertChangePayloads } from '@molbench/protocol/messageCodec';
import type { Refine } from './projectEnvelope.ts';
import { CoreError } from './shared.ts';

type OpenValues<Operation> = Operation extends { o: 'set' } ? Refine<Operation, { v: unknown }> : Operation extends { o: 'lsp' } ? Refine<Operation, { ins: unknown[] }> : Operation;
type DeltaOp = OpenValues<Op>;
type RawDelta = Refine<Change, { ops: DeltaOp[] }>;
declare const deltaSource: unique symbol;
export type Delta<Value> = RawDelta & { readonly [deltaSource]: (value: Value) => Value };
type DeltaOps<Value> = DeltaOp[] & Pick<Delta<Value>, typeof deltaSource>;
type ChangeRoot = Parameters<typeof assertChangePayloads>[1];
const integer = (value: unknown): value is number => Number.isInteger(value);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';

// One change format for every stored history step, manual-edit projection and
// inverse: a flat op list. Paths are JSON arrays of object keys / array indexes.
//
//   {o:'set', p, v}                replace/assign the value at p
//   {o:'del', p}                   delete an object key (arrays use lsp)
//   {o:'lsp', p, at, del, ins}     list splice on the array at p
//   {o:'ssp', p, at, del, ins}     string splice on the string at p
//
// `ins` for lsp is an array of elements, for ssp a string. Diff is produced by
// structural comparison that short-circuits on reference equality, so COW
// shares unchanged subtrees with the ops. Apply is immutable: it copies only
// the nodes on each op path and shares everything else.
const isPlainObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.getPrototypeOf(value) === Object.prototype;

function invalid(message: string, details?: Record<string, unknown>): never {
  throw new CoreError('INVALID_CHANGE', message, details);
}

export function diff<Value>(prev: Value, next: Value): DeltaOps<Value>;
export function diff(prev: unknown, next: unknown): DeltaOp[] {
  return diffOps(prev, next);
}

function diffOps(prev: unknown, next: unknown, path: PathSegment[] = [], ops: DeltaOp[] = []): DeltaOp[] {
  if (prev === next) return ops;
  if (Array.isArray(prev) && Array.isArray(next)) return diffList(prev, next, path, ops);
  if (isPlainObject(prev) && isPlainObject(next)) {
    for (const key of Object.keys(next).sort()) {
      if (!Object.hasOwn(prev, key)) ops.push({ o: 'set', p: [...path, key], v: next[key] });
      else diffOps(prev[key], next[key], [...path, key], ops);
    }
    for (const key of Object.keys(prev).sort()) if (!Object.hasOwn(next, key)) ops.push({ o: 'del', p: [...path, key] });
    return ops;
  }
  if (typeof prev === 'string' && typeof next === 'string') return diffString(prev, next, path, ops);
  ops.push({ o: 'set', p: path, v: next });
  return ops;
}

export function invert<Value>(prev: Value, next: Value): Delta<Value>;
export function invert(prev: unknown, next: unknown): RawDelta {
  return { ops: diff(next, prev) };
}

export function diffState<Value>(prev: Value, next: Value, root: ChangeRoot): Delta<Value> & Change;
export function diffState<Value>(prev: Value, next: Value): Delta<Value>;
export function diffState(prev: unknown, next: unknown, root?: ChangeRoot): RawDelta {
  const change = { ops: diff(prev, next) };
  if (root !== undefined) assertChangePayloads(change, root);
  return change;
}

function diffString(prev: string, next: string, path: PathSegment[], ops: DeltaOp[]) {
  const max = Math.min(prev.length, next.length);
  let prefix = 0;
  while (prefix < max && prev[prefix] === next[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < max - prefix && prev[prev.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix += 1;
  ops.push({ o: 'ssp', p: path, at: prefix, del: prev.length - prefix - suffix, ins: next.slice(prefix, next.length - suffix) });
  return ops;
}

function elementKey(value: unknown) {
  if (!isPlainObject(value)) return undefined;
  if (Object.hasOwn(value, 'id') && (typeof value.id === 'string' || typeof value.id === 'number')) return value.id;
  if (Object.hasOwn(value, 'outputId') && (typeof value.outputId === 'number' || typeof value.outputId === 'string')) return value.outputId;
  return undefined;
}
function keyedArray(array: readonly unknown[]) {
  if (!array.length) return false;
  const keys = array.map(elementKey);
  if (keys.some(key => key === undefined)) return false;
  return new Set(keys).size === keys.length;
}
function commonKeyPrefix(prev: readonly unknown[], next: readonly unknown[]) {
  const max = Math.min(prev.length, next.length);
  let index = 0;
  while (index < max && elementKey(prev[index]) === elementKey(next[index])) index += 1;
  return index;
}
function commonKeySuffix(prev: readonly unknown[], next: readonly unknown[], prefix: number) {
  const max = Math.min(prev.length, next.length) - prefix;
  let suffix = 0;
  while (suffix < max && elementKey(prev[prev.length - 1 - suffix]) === elementKey(next[next.length - 1 - suffix])) suffix += 1;
  return suffix;
}
function commonPrefix(prev: readonly unknown[], next: readonly unknown[]) {
  const max = Math.min(prev.length, next.length);
  let index = 0;
  while (index < max && prev[index] === next[index]) index += 1;
  return index;
}
function commonSuffix(prev: readonly unknown[], next: readonly unknown[], prefix: number) {
  const max = Math.min(prev.length, next.length) - prefix;
  let suffix = 0;
  while (suffix < max && prev[prev.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix += 1;
  return suffix;
}

function diffList(prev: readonly unknown[], next: readonly unknown[], path: PathSegment[], ops: DeltaOp[]) {
  // Entity lists are aligned by stable identity so append/remove keep only the
  // touched elements and field edits stay field edits. Lists without identities
  // use reference equality, which COW already provides for unchanged elements.
  const keyed = keyedArray(prev) && keyedArray(next);
  const prefix = keyed ? commonKeyPrefix(prev, next) : commonPrefix(prev, next);
  const suffix = keyed ? commonKeySuffix(prev, next, prefix) : commonSuffix(prev, next, prefix);
  for (let index = 0; index < prefix; index += 1) diffOps(prev[index], next[index], [...path, index], ops);
  const prevMiddle = prev.slice(prefix, prev.length - suffix);
  const nextMiddle = next.slice(prefix, next.length - suffix);
  if (prevMiddle.length === nextMiddle.length
    && (!keyed || prevMiddle.every((item, index) => elementKey(item) === elementKey(nextMiddle[index])))) {
    for (let index = 0; index < prevMiddle.length; index += 1) {
      diffOps(prevMiddle[index], nextMiddle[index], [...path, prefix + index], ops);
    }
  } else {
    ops.push({ o: 'lsp', p: path, at: prefix, del: prevMiddle.length, ins: nextMiddle });
  }
  // Suffix paths address the final array, so establish their indices first.
  for (let index = 0; index < suffix; index += 1) {
    diffOps(prev[prev.length - 1 - index], next[next.length - 1 - index], [...path, next.length - 1 - index], ops);
  }
  return ops;
}

export function applyChange<Value>(state: Value, change: Delta<Value>): Value;
export function applyChange(state: unknown, change: unknown): unknown;
export function applyChange<Value>(state: Value, change: unknown): unknown {
  const ops: unknown = change ? Reflect.get(Object(change), 'ops') : undefined;
  if (!change || !Array.isArray(ops)) invalid('A change must be an object with an ops array');
  let result: unknown = state;
  for (const op of ops) result = applyOp(result, op);
  // The branded overload is owned here: apply(a, diff(a, b)) reconstructs b.
  // Readers may add the same provenance only after their existing full validation;
  // the untrusted-input overload deliberately still returns unknown.
  return result;
}

function requirePath(op: Record<string, unknown>): asserts op is Record<string, unknown> & { p: PathSegment[] } {
  if (!Array.isArray(op.p) || !op.p.every((segment: unknown): segment is PathSegment => typeof segment === 'string' || integer(segment))) {
    invalid('Change op needs a path of object keys and array indexes', { op });
  }
}
function requireIndex(value: unknown, name: string, op: Record<string, unknown>): asserts value is number {
  if (!integer(value) || value < 0) invalid(`Change op needs a non-negative integer ${name}`, { op });
}
function requireArray(node: unknown, op: Record<string, unknown>): asserts node is unknown[] {
  if (!Array.isArray(node)) invalid('Change op targets a value that is not an array', { op });
}
function requireString(node: unknown, op: Record<string, unknown>): asserts node is string {
  if (typeof node !== 'string') invalid('Change op targets a value that is not a string', { op });
}

function applyOp(root: unknown, op: unknown): unknown {
  if (!record(op)) invalid('Change op must be an object', { op });
  requirePath(op);
  switch (op.o) {
    case 'set':
      if (!Object.hasOwn(op, 'v')) invalid('Set op needs a value', { op });
      return update(root, op.p, () => op.v, op, true);
    case 'del':
      if (!op.p.length) invalid('Delete op cannot remove the root', { op });
      return update(root, op.p.slice(0, -1), node => {
        if (!isPlainObject(node)) invalid('Delete op targets a value that is not an object', { op });
        const next = { ...node };
        delete next[op.p[op.p.length - 1]];
        return next;
      }, op);
    case 'lsp': {
      requireIndex(op.at, 'at', op);
      requireIndex(op.del, 'del', op);
      if (!Array.isArray(op.ins)) invalid('List splice op needs an insert array', { op });
      const at = op.at, remove = op.del, insert: unknown[] = op.ins;
      return update(root, op.p, node => {
        requireArray(node, op);
        if (at > node.length || at + remove > node.length) invalid('List splice op is outside its target array', { op, length: node.length });
        const next = node.slice();
        next.splice(at, remove, ...insert);
        return next;
      }, op);
    }
    case 'ssp': {
      requireIndex(op.at, 'at', op);
      requireIndex(op.del, 'del', op);
      if (typeof op.ins !== 'string') invalid('String splice op needs an insert string', { op });
      const at = op.at, remove = op.del, insert = op.ins;
      return update(root, op.p, node => {
        requireString(node, op);
        if (at > node.length || at + remove > node.length) invalid('String splice op is outside its target string', { op, length: node.length });
        return node.slice(0, at) + insert + node.slice(at + remove);
      }, op);
    }
    default:
      invalid(`Unsupported change op ${String(op.o)}`, { op });
  }
}

function update(node: unknown, path: PathSegment[], replace: (value: unknown) => unknown, op: Record<string, unknown>, allowNewKey = false): unknown {
  if (!path.length) return replace(node);
  const key = path[0];
  if (Array.isArray(node)) {
    if (!integer(key) || key < 0 || key >= node.length) invalid('Change op path is outside its array', { op, key, length: node.length });
    const child = update(node[key], path.slice(1), replace, op, allowNewKey);
    if (child === node[key]) return node;
    const next = node.slice();
    next[key] = child;
    return next;
  }
  if (!isPlainObject(node)) invalid('Change op path crosses a non-object value', { op, key });
  if (!Object.hasOwn(node, key) && !(allowNewKey && path.length === 1)) invalid('Change op path addresses a missing key', { op, key });
  const current = node[key];
  const child = update(current, path.slice(1), replace, op, allowNewKey);
  if (child === current) return node;
  return { ...node, [key]: child };
}
