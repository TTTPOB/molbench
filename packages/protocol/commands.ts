import type { CoordinateContext } from './coordinates.ts';
import type { MessageParameterValues, OperationName, ParameterSpec } from './operations.ts';
import { COMMON_PARAMS, OPERATIONS, forwardedParams, isOperation } from './operations.ts';
import { createMessageCodec } from './messageCodec.ts';
import { businessError, fail, failureContext, fieldPath } from './errors.ts';
import { editLeaseMs } from './session.ts';
import { fromAgentWire, validateSpanShape, validateBoundaryShape, validateLocationShape } from './coordinates.ts';

const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const geometryKeys = ['span', 'location', 'boundary'] as const;
const shapeChecks = { span: validateSpanShape, location: validateLocationShape, boundary: validateBoundaryShape };
export const COMMAND_ENVELOPE_KEYS = ['operation', 'baseRevision', 'viewport', 'browserId', 'roundTripMs'] as const;
const legacyCoordinates = ['range', 'segments', 'position', 'afterBase', 'start', 'end', 'locations'];

/** Visit declared coordinate-bearing payloads, not arbitrary user metadata or backend requests. */
export function validateCommandCoordinates(params: Record<string, unknown>, { operation, contextFor = () => null }: { operation?: OperationName; contextFor?: (id: unknown) => CoordinateContext | null | undefined } = {}) {
  const check = (value: unknown, context: CoordinateContext | null | undefined, path: string, identity: Record<string, unknown> = {}, allowGraphPosition = false) => failureContext(path, identity, () => {
    if (!object(value)) return;
    const unexpectedKeys = legacyCoordinates.filter(key => Object.hasOwn(value, key) && !(allowGraphPosition && key === 'position'));
    if (unexpectedKeys.length) fail('COORDINATE_INVALID_AGENT_RANGE', { path: '', unexpectedKeys, expectedKeys: geometryKeys });
    const keys = geometryKeys.filter(key => Object.hasOwn(value, key));
    if (keys.length > 1) fail('COORDINATE_INVALID_AGENT_RANGE', { path: '', exclusiveKeys: geometryKeys });
    for (const key of keys) failureContext(key, {}, () => shapeChecks[key](value[key]));
    if (keys.length && context) fromAgentWire(Object.fromEntries(keys.map(key => [key, value[key]])), context);
  });
  const annotations = (values: unknown, context: CoordinateContext | null | undefined, path: string, identity: Record<string, unknown> = {}) => {
    for (const [index, value] of Object.entries(values ?? {})) {
      const itemPath = Array.isArray(values) ? path + '[' + index + ']' : fieldPath(path, index);
      const annotationId = object(value) ? value.id : undefined;
      const ids = { ...identity, ...(annotationId === undefined ? {} : { annotationId }) };
      check(value, context, itemPath, ids);
      if (object(value)) {
        const unexpectedKeys = ['strand', 'forward'].filter(key => Object.hasOwn(value, key));
        if (unexpectedKeys.length) fail('COORDINATE_INVALID_LOCATION', { path: itemPath, ...ids, unexpectedKeys });
      }
    }
  };
  const molecule = (value: unknown, path: string) => {
    if (!object(value)) return;
    const context = typeof value.sequence === 'string' ? { length: value.sequence.length, circular: !!value.circular } : null;
    for (const collection of ['features', 'parts', 'primers', 'warnings', 'assemblyPieces', 'lineageAnnotations', 'translations']) annotations(value[collection], context, fieldPath(path, collection), { sequenceId: value.id });
  };
  const id = params.sequenceId ?? params.targetId;
  const context = contextFor(id);
  check(params, context, '', id === undefined ? {} : { sequenceId: id }, operation === 'previewInsertStep');
  if (Object.hasOwn(params, 'readSpan')) failureContext('readSpan', {}, () => validateSpanShape(params.readSpan));
  const events: unknown[] = Array.isArray(params.events) ? params.events : [];
  for (const [index, event] of events.entries()) {
    const path = 'events[' + index + ']';
    // Later event bounds belong to the preceding event result, never the initial snapshot.
    check(event, index === 0 ? context : null, path, { sequenceId: id });
    if (object(event)) { molecule(event.insert, path + '.insert'); annotations(event.add, null, path + '.add', { sequenceId: id }); annotations(event.update, null, path + '.update', { sequenceId: id }); }
  }
  const sequenceId = (value: unknown) => object(value) ? value.sequenceId : undefined;
  for (const key of ['left', 'right']) check(params[key], contextFor(sequenceId(params[key])), key, { sequenceId: sequenceId(params[key]) });
  for (const key of ['fragments', 'templates']) {
    const items: unknown[] = Array.isArray(params[key]) ? params[key] : [];
    for (const [index, item] of items.entries()) check(item, contextFor(sequenceId(item)), key + '[' + index + ']', { sequenceId: sequenceId(item) });
  }
  const changes: unknown[] = Array.isArray(params.changes) ? params.changes : [];
  for (const [index, item] of changes.entries()) if (object(item)) annotations(item.upsert, contextFor(item.sequenceId), 'changes[' + index + '].upsert', { sequenceId: item.sequenceId });
  for (const key of ['add', 'update']) {
    const primers: unknown[] = Array.isArray(params[key]) ? params[key] : [];
    for (const [index, primer] of primers.entries()) if (object(primer)) annotations(primer.oligoFeatures, null, key + '[' + index + '].oligoFeatures', { primerId: primer.id });
  }
  if (object(params.change)) annotations(params.change.oligoFeatures, null, 'change.oligoFeatures', { primerId: params.change.id });
  if (object(params.primerChange)) annotations(params.primerChange.oligoFeatures, null, 'primerChange.oligoFeatures', { primerId: params.primerChange.id });
}

/** Strict /commands boundary: operation parameters come only from the shared registry. */
const operationCommand = (value: Record<string, unknown>): value is Record<string, unknown> & { operation: OperationName } => isOperation(value.operation);
type ParameterValues = MessageParameterValues & { string: string; number: number; boolean: boolean; object: Record<string, unknown>; array: readonly unknown[]; 'number[]': readonly number[]; 'string[]': readonly string[] };
type ParameterValue<Spec extends ParameterSpec> = ParameterValues[Spec['kind']] | (Spec['nullable'] extends true ? null : never);
type SchemaValues<Schema extends Readonly<Record<string, ParameterSpec>>> = {
  [Key in keyof Schema as Schema[Key]['required'] extends true ? Key : never]: ParameterValue<Schema[Key]>
} & { [Key in keyof Schema as Schema[Key]['required'] extends true ? never : Key]?: ParameterValue<Schema[Key]> };
type OperationSchema<Name extends OperationName> = (typeof OPERATIONS)[Name] extends { params: infer Schema extends Readonly<Record<string, ParameterSpec>> } ? Schema : never;
type OperationFields = { [Name in OperationName]: keyof OperationSchema<Name> }[OperationName];
type RegisteredCommand = { [Name in OperationName]: Record<string, unknown> & { operation: Name }
  & SchemaValues<typeof COMMON_PARAMS & OperationSchema<Name>>
  & { [Key in Exclude<OperationFields, keyof typeof COMMON_PARAMS | keyof OperationSchema<Name>>]?: never }
}[OperationName];
function commandString(value: unknown) {
  if (typeof value === 'string') return value;
  fail('INVALID_REQUEST', { path: '' });
}
const messageCodec = createMessageCodec();
function validateParameter(value: unknown, spec: ParameterSpec) {
  switch (spec.kind) {
    case 'string': commandString(value); return;
    case 'number': if (typeof value === 'number' && Number.isFinite(value)) return; break;
    case 'boolean': if (typeof value === 'boolean') return; break;
    case 'object': if (object(value)) return; break;
    case 'array': if (Array.isArray(value)) return; break;
    case 'number[]':
    case 'string[]': {
      if (!Array.isArray(value)) break;
      const valid = spec.kind === 'number[]' ? Number.isSafeInteger : (item: unknown) => typeof item === 'string';
      const index = value.findIndex(item => !valid(item));
      if (index >= 0) fail('INVALID_REQUEST', { path: '[' + index + ']', expectedType: spec.kind === 'number[]' ? 'integer' : 'string' });
      return;
    }
    default: {
      if (!object(value)) break;
      if (spec.kind === 'Span') validateSpanShape(value);
      if (spec.kind === 'Boundary') validateBoundaryShape(value);
      if (spec.kind === 'Location') validateLocationShape(value);
      messageCodec.encodeRecord(messageCodec.type(spec.kind), value);
      return;
    }
  }
  fail('INVALID_REQUEST', { path: '' });
}
function validateParameters(command: Record<string, unknown> & { operation: OperationName }): asserts command is RegisteredCommand {
  for (const [field, spec] of Object.entries({ ...COMMON_PARAMS, ...OPERATIONS[command.operation].params })) {
    const value = command[field];
    if (value === undefined) {
      if (spec.required) throw businessError('INVALID_REQUEST', {}, { path: field, field, expectedType: spec.kind, missing: true });
    } else if (value !== null || !spec.nullable) {
      try { failureContext(field, {}, () => validateParameter(value, spec)); }
      catch (error) {
        if (object(error) && (error.code === 'INVALID_REQUEST' || error.code === 'INVALID_ARCHIVE_FIELD')) throw businessError('INVALID_REQUEST', {}, { ...(object(error.details) ? error.details : {}), field, expectedType: spec.kind });
        throw error;
      }
    }
  }
}
export function validateCommand(command: unknown) {
  if (!object(command)) fail('INVALID_REQUEST', { path: '' });
  if (!operationCommand(command)) fail('UNKNOWN_OPERATION', { path: 'operation' });
  const allowed = new Set<string>([...COMMAND_ENVELOPE_KEYS, ...forwardedParams(command.operation)]);
  const unknown = Object.keys(command).filter(key => !allowed.has(key));
  if (unknown.length) throw businessError('COMMAND_UNKNOWN_PARAMS', { operation: command.operation, fields: unknown.join(', ') }, { path: '', unexpectedKeys: unknown, expectedKeys: [...allowed] });
  if (Object.hasOwn(command, 'roundTripMs')) editLeaseMs(command.roundTripMs);
  validateCommandCoordinates(command, { operation: command.operation });
  validateParameters(command);
  if (command.operation === 'closeDocument' && command.save && command.discard) {
    fail('INVALID_REQUEST', { path: 'discard', exclusiveKeys: ['save', 'discard'] });
  }
  return command;
}

export type Command<Operation extends OperationName = OperationName> = ReturnType<typeof validateCommand> & { operation: Operation };
