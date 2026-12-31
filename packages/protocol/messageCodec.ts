import protobuf from '#protobuf-runtime';
import { parseSchemaCases, type SchemaCases } from './schemaCases.ts';
import schema from '@molbench/protocol/schema-source';
import { validateSpanShape, validateLocation } from './coordinates.ts';
import { businessError, fail, failureContext } from './errors.ts';
import type { SystemTitle, BindingEvidence, EnzymeCatalog, Source, MoleculeRecord, Primer, MaterialFileOrigin, PrimerDesignTemplate, Annotation, PrimerChange, ReplayRecipe, Molecule, Project, State, Entry, History, CompressedSegment, Document, Draft, Change, PrimerDesignResponse, GatewaySitesResponse, AlignSangerResponse, PrimerDetailsResponse, ThermodynamicResult, SequenceReadResponse, SequenceExportResponse, MoleculeProductsResponse, DuplexEndsResponse, PrimerBindingsResponse, PrimerBindingsBatchResponse, VersionResponse, EditEvent, SequenceEdit } from './schema.generated.ts';

// Complete canonical inputs only; sparse requests and archive projections keep their own producers.
type CompleteDto = { TaskDraft: import('./schema.generated.ts').TaskDraft; SystemTitle: SystemTitle; BindingEvidence: BindingEvidence; EnzymeCatalog: EnzymeCatalog; Source: Source; MoleculeRecord: MoleculeRecord; Primer: Primer; MaterialFileOrigin: MaterialFileOrigin; PrimerDesignTemplate: PrimerDesignTemplate; Annotation: Annotation; PrimerChange: PrimerChange; ReplayRecipe: ReplayRecipe; Molecule: Molecule; Project: Project; State: State; Entry: Entry; History: History; CompressedSegment: CompressedSegment; Document: Document; Draft: Draft; PrimerDesignResponse: PrimerDesignResponse; GatewaySitesResponse: GatewaySitesResponse; AlignSangerResponse: AlignSangerResponse; PrimerDetailsResponse: PrimerDetailsResponse; ThermodynamicResult: ThermodynamicResult; SequenceReadResponse: SequenceReadResponse; SequenceExportResponse: SequenceExportResponse; MoleculeProductsResponse: MoleculeProductsResponse; DuplexEndsResponse: DuplexEndsResponse; PrimerBindingsResponse: PrimerBindingsResponse; PrimerBindingsBatchResponse: PrimerBindingsBatchResponse; VersionResponse: VersionResponse; EditEvent: EditEvent; SequenceEdit: SequenceEdit };
export type ChangeRoot = 'State' | 'Project' | 'Molecule';

type WireRecord = ReturnType<protobuf.Type['toObject']>;
type LogicalProjection = { kind: 'array'; field: protobuf.Field; flag?: protobuf.Field } | { kind: 'nullable'; field: protobuf.Field; nullField: protobuf.Field };
type CodecOptions = {
  encodeAttachment?: (record: WireRecord) => WireRecord;
  decodeAttachment?: (record: WireRecord) => WireRecord;
};
function requireCore(condition: unknown, code: import('./errors.ts').SimpleErrorCode, details: Record<string, unknown>): asserts condition {
  if (!condition) fail(code, details);
}
const root = protobuf.parse(schema, new protobuf.Root(), { keepCase: true, alternateCommentMode: true }).root.resolveAll();
export const messageType = (name: string) => root.lookupType('molbench.native.' + name);

export function createMessageCodec({ encodeAttachment, decodeAttachment }: CodecOptions = {}) {
  const type = messageType;
  const projections = new WeakMap<protobuf.Type, LogicalProjection | null>();
  function logicalProjection(message: protobuf.Type): LogicalProjection | null {
    if (projections.has(message)) return projections.get(message) ?? null;
    const markers = message.comment?.split('\n').map(line => line.trim()) || [];
    const list = markers.includes('@molbench:list'), nullable = markers.includes('@molbench:nullable');
    const variant = markers.find(line => line.startsWith('@molbench:list-variant'));
    requireCore(Number(list) + Number(nullable) + Number(!!variant) <= 1, 'INVALID_ARCHIVE_FIELD', { path: '', schema: message.name });
    let projection: LogicalProjection | null = null;
    if (list) {
      const [field] = message.fieldsArray;
      requireCore(message.fieldsArray.length === 1 && field.name === 'values' && field.repeated, 'INVALID_ARCHIVE_FIELD', { path: '', schema: message.name });
      projection = { kind: 'array', field };
    } else if (variant) {
      const parts = variant.split(/\s+/), field = message.fields[parts[1]], flag = message.fields[parts[2]];
      requireCore(parts[0] === '@molbench:list-variant' && parts.length === 3 && field?.repeated && flag?.type === 'bool' && !flag.repeated, 'INVALID_ARCHIVE_FIELD', { path: '', schema: message.name });
      projection = { kind: 'array', field, flag };
    } else if (nullable) {
      const [group] = message.oneofsArray;
      requireCore(message.fieldsArray.length === 2 && message.oneofsArray.length === 1 && group.oneof.length === 2
        && group.oneof.includes('value') && group.oneof.includes('null_value') && message.fields.null_value.type === 'bool', 'INVALID_ARCHIVE_FIELD', { path: '', schema: message.name });
      projection = { kind: 'nullable', field: message.fields.value, nullField: message.fields.null_value };
    }
    projections.set(message, projection);
    return projection;
  }
  const record = (value: unknown): value is WireRecord => value !== null && typeof value === 'object' && !Array.isArray(value);
  const has = (object: object, key: PropertyKey) => Object.hasOwn(object, key);
  const internal = new Set(['extensions', 'null_fields']);
  const requiredField = (field: protobuf.Field) => field.repeated || field.comment?.split('\n').some(line => line.trim() === '@molbench:required' || line.trim() === '@molbench:required nullable');
  const nullableField = (field: protobuf.Field) => !field.repeated && field.parent instanceof protobuf.Type && !!field.parent.fields.null_fields && field.comment?.split('\n').some(line => line.trim() === '@molbench:nullable' || line.trim() === '@molbench:required nullable');
  const invalid = (path: string) => requireCore(false, 'INVALID_PROJECT_ARCHIVE', { path });
  const caseRules = new Map<protobuf.Type, SchemaCases | undefined>();
  function assertCases(message: protobuf.Type, object: WireRecord) {
    if (!caseRules.has(message)) caseRules.set(message, parseSchemaCases(message.comment, message.fieldsArray));
    const cases = caseRules.get(message);
    if (!cases) return;
    const value: unknown = object[cases.field];
    if (!(typeof value === 'string' && Object.hasOwn(cases.required, value))) requireCore(false, 'INVALID_ARCHIVE_FIELD', { path: cases.field, expectedValues: Object.keys(cases.required) });
    for (const key of cases.required[value]) if (object[key] == null) requireCore(false, 'INVALID_ARCHIVE_FIELD', { path: key });
  }
  // Removed geometry and known derived tracks must not survive as open-ended domain metadata.
  const nonCanonicalFields: Record<string, readonly string[]> = {
    Annotation: ['start', 'end', 'locations', 'segments', 'strand', 'forward', 'aminoAcids', 'translationType'],
    PrimerFootprint: ['start', 'end', 'strand'],
    PrimerBinding: ['start', 'end', 'strand'],
    BindingCandidate: ['template_ranges', 'primer_range'],
    BindingDiscovery: ['template_ranges', 'primer_range'],
    Nick: ['position'], Cut: ['cut_watson'],
    EditEvent: ['start', 'end', 'range', 'position', 'afterBase', 'segments', 'events'],
    EditStep: ['start', 'end', 'range', 'position', 'afterBase', 'segments', 'span', 'boundary', 'location'],
  };
  function assertRecordShape(name: string, object: WireRecord) {
    if (name === 'Molecule' && typeof object.sequence === 'string') {
      const context = { length: object.sequence.length, circular: !!object.circular };
      for (const field of type(name).fieldsArray.filter(field => field.resolvedType?.name === 'Annotations')) {
        for (const [index, annotation] of Object.entries<WireRecord>(object[field.name] || {})) {
          const path = Array.isArray(object[field.name]) ? field.name + '[' + index + ']' : field.name + '.' + index;
          if (annotation.location != null) failureContext(path + '.location', { sequenceId: object.id, annotationId: annotation.id }, () => validateLocation(annotation.location, context));
        }
      }
    }
    if (name === 'Span') validateSpanShape(object);
    if (name === 'EditStep') {
      const sequence = object.kind === 'sequence' && Array.isArray(object.events) && object.events.length > 0
        && !has(object, 'beforePrimerChanges') && !has(object, 'afterPrimerChanges');
      const primer = object.kind === 'primer' && !has(object, 'events')
        && Array.isArray(object.beforePrimerChanges) && Array.isArray(object.afterPrimerChanges);
      requireCore(sequence || primer, 'INVALID_ARCHIVE_FIELD', { path: 'kind' });
    }
    if (name === 'SequenceEdit') requireCore(Array.isArray(object.events) && object.events.length > 0, 'INVALID_ARCHIVE_FIELD', { path: 'events' });
    if (name === 'PrimerEdit') requireCore(Array.isArray(object.beforePrimerChanges) && Array.isArray(object.afterPrimerChanges), 'INVALID_ARCHIVE_FIELD', { path: !Array.isArray(object.beforePrimerChanges) ? 'beforePrimerChanges' : 'afterPrimerChanges' });
    const removed = nonCanonicalFields[name]?.find(key => has(object, key));
    requireCore(!removed, 'INVALID_ARCHIVE_FIELD', { path: removed || '', unexpectedKeys: removed ? [removed] : [] });
    if (name === 'Span') requireCore(has(object, 'start') && has(object, 'end'), 'INVALID_ARCHIVE_FIELD', { path: !has(object, 'start') ? 'start' : 'end' });
    if (name === 'Boundary') requireCore(has(object, 'position'), 'INVALID_ARCHIVE_FIELD', { path: 'position' });
    if (name === 'Location') {
      requireCore(['join', 'order'].includes(object.operator), 'INVALID_ARCHIVE_FIELD', { path: 'operator', expectedValues: ['join', 'order'] });
      requireCore(Array.isArray(object.parts), 'INVALID_ARCHIVE_FIELD', { path: 'parts', expectedType: 'array' });
    }
    if (name === 'LocationPart') requireCore(has(object, 'span') !== has(object, 'boundary') && (object.span || object.boundary)
        && has(object, 'strand') && [1, -1, 0].includes(object.strand), 'INVALID_ARCHIVE_FIELD', { path: 'strand' });
    if (name === 'EditEvent') requireCore(['span', 'boundary', 'location'].filter(key => object[key] != null).length <= 1, 'INVALID_ARCHIVE_FIELD', { path: '' });
  }

  function encodeExtension(value: unknown): WireRecord {
    if (value === null) return { null_value: true };
    if (typeof value === 'number') return { number_value: value };
    if (typeof value === 'string') return { string_value: value };
    if (typeof value === 'boolean') return { bool_value: value };
    if (Array.isArray(value)) return { list_value: { values: value.map((item, index) => failureContext('[' + index + ']', {}, () => encodeExtension(item))) } };
    return { object_value: encodeExtensions(value) };
  }
  function encodeExtensions(value: unknown): WireRecord {
    requireCore(record(value), 'INVALID_ARCHIVE_FIELD', { path: '' });
    return { properties: Object.keys(value).sort().map(key => ({ key, value: failureContext(key, {}, () => encodeExtension(value[key])) })) };
  }
  function decodeExtension(value: WireRecord): unknown {
    switch (value.kind) {
      case 'null_value': return null;
      case 'number_value': return value.number_value;
      case 'string_value': return value.string_value;
      case 'bool_value': return value.bool_value;
      case 'list_value': return (value.list_value.values || []).map((item: WireRecord, index: number) => failureContext('[' + index + ']', {}, () => decodeExtension(item)));
      case 'object_value': return decodeExtensions(value.object_value);
      default: return invalid('kind');
    }
  }
  function decodeExtensions(value: WireRecord | null | undefined): WireRecord {
    return Object.fromEntries((value?.properties || []).map(({ key, value: child }: WireRecord) => [key, failureContext(key, {}, () => decodeExtension(child))]));
  }

  // The wire schema names the persisted DTO fields explicitly. Reflection only
  // walks that schema; unknown keys go to the dedicated extension slot, never
  // to a replacement object-tree encoding of a known domain record.
  function recordView(name: string, value: WireRecord): WireRecord {
    if (name === 'FileReference' && has(value, 'sequence_id')) {
      const { sequence_id, ...rest } = value;
      return { ...rest, legacy_sequence_id: sequence_id };
    }
    if (name === 'EditStep') {
      const { kind, events, beforePrimerChanges, afterPrimerChanges, ...summary } = value;
      return kind === 'sequence' ? { ...summary, sequence: { events } }
        : { ...summary, primer: { beforePrimerChanges, afterPrimerChanges } };
    }
    if (name === 'EditEvent' && has(value, 'insert')) {
      const { insert, ...event } = value;
      requireCore(typeof insert === 'string' || insert && typeof insert.sequence === 'string', 'INVALID_ARCHIVE_FIELD', { path: 'insert' });
      return { ...event, [typeof insert === 'string' ? 'inserted_bases' : 'inserted_molecule']: insert };
    }
    return value;
  }
  const recipeEntries = (value: WireRecord) => Object.entries(value).map(([id, recipe]) => ({ id: Number(id), recipe }));
  const changeRootFor = (name: string): ChangeRoot => name === 'ManualEdit' ? 'Molecule' : name === 'HistoryHeader' ? 'Project' : 'State';
  function identity(name: string, value: unknown): Record<string, unknown> {
    if (!record(value) || value.id === undefined) return {};
    const key = name === 'Molecule' ? 'sequenceId' : name === 'Annotation' ? 'annotationId' : name === 'Primer' ? 'primerId' : name === 'Source' ? 'sourceId' : null;
    return key ? { [key]: value.id } : {};
  }
  function encodeRecord(messageType: protobuf.Type, value: unknown): WireRecord {
    return failureContext('', identity(messageType.name, value), () => encodeRecordValue(messageType, value));
  }
  function encodeRecordValue(messageType: protobuf.Type, value: unknown): WireRecord {
    const name = messageType.name;
    if (name === 'ExtensionMap') return encodeExtensions(value);
    if (name === 'ExtensionValue') return encodeExtension(value);
    if (name === 'Identifier') {
      requireCore(typeof value === 'number' || typeof value === 'string', 'INVALID_ARCHIVE_FIELD', { path: '' });
      return typeof value === 'number' ? { number_value: value } : { string_value: value };
    }
    const projection = logicalProjection(messageType);
    if (projection?.kind === 'nullable') return value === null ? { [projection.nullField.name]: true } : { [projection.field.name]: encodeField(projection.field, value) };
    if (projection?.kind === 'array' && (!projection.flag || Array.isArray(value))) {
      requireCore(Array.isArray(value), 'INVALID_ARCHIVE_FIELD', { path: '' });
      return { [projection.field.name]: value.map((item, index) => encodeField(projection.field, item, '[' + index + ']')), ...(projection.flag ? { [projection.flag.name]: true } : {}) };
    }
    if (name === 'Annotations' && Array.isArray(value)) return { values: value.map((item, index) => failureContext('[' + index + ']', {}, () => encodeRecord(type('Annotation'), item))) };
    requireCore(record(value), 'INVALID_ARCHIVE_FIELD', { path: '' });
    let object: WireRecord = value;
    if (name === 'Attachment' && encodeAttachment) object = encodeAttachment(object);
    if (name === 'ReplayRecipes') return { entries: recipeEntries(object).map(({ id, recipe }) => ({ id, recipe: failureContext(String(id), {}, () => encodeRecord(type('ReplayRecipe'), recipe)) })) };
    if (name === 'Change') return encodeChange(object, 'State');
    if (name === 'Op') return encodeChange({ ops: [object] }, 'State').ops[0];
    if (name === 'Annotations') return { dictionary: true, properties: Object.keys(object).sort().map(key => ({ key, value: failureContext(key, {}, () => encodeRecord(type('Annotation'), object[key])) })) };
    assertRecordShape(name, object);
    assertCases(messageType, object);
    object = recordView(name, object);
    const wire: WireRecord & { null_fields: string[] } = { null_fields: [] }, extras: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(object)) {
      const field = messageType.fields[key];
      if (!field || internal.has(key)) { extras[key] = value; continue; }
      if (field.repeated) {
        requireCore(Array.isArray(value), 'INVALID_ARCHIVE_FIELD', { path: key });
        wire[key] = value.map((item, index) => encodeField(field, item, key + '[' + index + ']'));
      } else if (value === null && !(field.resolvedType instanceof protobuf.Type && logicalProjection(field.resolvedType)?.kind === 'nullable')) {
        requireCore(nullableField(field), 'INVALID_ARCHIVE_FIELD', { path: key });
        wire.null_fields.push(key); continue;
      }
      else if (field.resolvedType?.name === 'Change') {
        wire[key] = failureContext(key, {}, () => encodeChange(value, changeRootFor(name)));
      } else wire[key] = encodeField(field, value);
    }
    wire.null_fields.sort();
    const unexpectedKeys = Object.keys(extras);
    if (unexpectedKeys.length && !messageType.fields.extensions) fail('INVALID_ARCHIVE_FIELD', { path: '', unexpectedKeys, expectedKeys: messageType.fieldsArray.map(field => field.name) });
    wire.extensions = encodeExtensions(extras);
    return wire;
  }
  function encodeField(field: protobuf.Field, value: unknown, path = field.name): unknown {
    return failureContext(path, {}, () => encodeFieldValue(field, value));
  }
  function encodeFieldValue(field: protobuf.Field, value: unknown): unknown {
    if (field.resolvedType instanceof protobuf.Enum) {
      if (typeof value !== 'string') requireCore(false, 'INVALID_ARCHIVE_FIELD', { path: '' });
      const encoded = field.resolvedType.values[value];
      if (!(encoded > 0)) requireCore(false, 'INVALID_ARCHIVE_FIELD', { path: '' });
      return encoded;
    }
    if (field.resolvedType instanceof protobuf.Type) return encodeRecord(field.resolvedType, value);
    if (field.type === 'bytes') {
      requireCore(value instanceof Uint8Array, 'MISSING_ATTACHMENT_BYTES', { path: '' });
      return value;
    }
    // Resolve diagnostic fullName only on failure; it traverses the schema ancestry.
    const expected = field.type === 'string' ? 'string' : field.type === 'bool' ? 'boolean' : 'number';
    if (typeof value !== expected) requireCore(false, 'INVALID_ARCHIVE_FIELD', { ...{ field: field.fullName, expectedType: expected, actualType: typeof value }, path: '' });
    if (typeof value === 'number') {
      const valid = Number.isFinite(value) && (field.type === 'double' || Number.isInteger(value)
        && (['uint32', 'fixed32'].includes(field.type) ? value >= 0 && value <= 0xffffffff : value >= -0x80000000 && value <= 0x7fffffff));
      if (!valid) requireCore(false, 'INVALID_ARCHIVE_FIELD', { path: '' });
    }
    return value;
  }
  function decodeRecord(messageType: protobuf.Type, wire: WireRecord): unknown {
    const id = record(wire?.id) ? wire.id.number_value ?? wire.id.string_value : wire?.id;
    return failureContext('', identity(messageType.name, { id }), () => decodeRecordValue(messageType, wire));
  }
  function decodeRecordValue(messageType: protobuf.Type, wire: WireRecord): unknown {
    if (!wire) return invalid('');
    const name = messageType.name;
    if (name === 'ReplayRecipes') return Object.fromEntries((wire.entries || [])
      .map(({ id, recipe }: WireRecord) => [id, failureContext(String(id), {}, () => decodeRecord(type('ReplayRecipe'), recipe))]));
    if (name === 'ExtensionMap') return decodeExtensions(wire);
    if (name === 'ExtensionValue') return decodeExtension(wire);
    if (name === 'Identifier') {
      if (wire.kind === 'number_value') return wire.number_value;
      if (wire.kind === 'string_value') return wire.string_value;
      return invalid('kind');
    }
    const projection = logicalProjection(messageType);
    if (projection?.kind === 'nullable') {
      requireCore(has(wire, projection.field.name) !== has(wire, projection.nullField.name), 'INVALID_ARCHIVE_FIELD', { path: '' });
      return has(wire, projection.nullField.name) ? null : decodeField(projection.field, wire[projection.field.name], '');
    }
    if (projection?.kind === 'array' && (!projection.flag || wire[projection.flag.name])) return (wire[projection.field.name] || []).map((item: unknown, index: number) => decodeField(projection.field, item, '[' + index + ']'));
    if (name === 'Change') return decodeChange(wire);
    if (name === 'Op') return decodeChange({ ops: [wire] }).ops[0];
    if (name === 'Annotations') return wire.dictionary
      ? Object.fromEntries((wire.properties || []).map(({ key, value }: WireRecord) => [key, failureContext(key, {}, () => decodeRecord(type('Annotation'), value))]))
      : (wire.values || []).map((item: WireRecord, index: number) => failureContext('[' + index + ']', {}, () => decodeRecord(type('Annotation'), item)));
    const result = decodeExtensions(wire.extensions);
    for (const key of Object.keys(result)) if (messageType.fields[key] && !internal.has(key)) invalid(key);
    for (const field of messageType.fieldsArray) {
      if (internal.has(field.name)) continue;
      if (field.repeated) {
        result[field.name] = (wire[field.name] || []).map((item: unknown, index: number) => decodeField(field, item, field.name + '[' + index + ']'));
      } else if (has(wire, field.name)) result[field.name] = decodeField(field, wire[field.name]);
    }
    for (const key of wire.null_fields || []) {
      if (!messageType.fields[key] || internal.has(key) || has(result, key)) invalid(key);
      requireCore(nullableField(messageType.fields[key]), 'INVALID_ARCHIVE_FIELD', { path: key });
      Object.defineProperty(result, key, { value: null, enumerable: true, configurable: true, writable: true });
    }
    if (name === 'EditStep') {
      requireCore(has(result, 'sequence') !== has(result, 'primer'), 'INVALID_ARCHIVE_FIELD', { path: 'kind' });
      const sequence = has(result, 'sequence'), body = sequence ? result.sequence : result.primer;
      delete result.sequence; delete result.primer;
      Object.assign(result, { kind: sequence ? 'sequence' : 'primer', ...body });
    }
    if (name === 'EditEvent' && (has(result, 'inserted_bases') || has(result, 'inserted_molecule'))) {
      requireCore(has(result, 'inserted_bases') !== has(result, 'inserted_molecule'), 'INVALID_ARCHIVE_FIELD', { path: '' });
      result.insert = has(result, 'inserted_bases') ? result.inserted_bases : result.inserted_molecule;
      delete result.inserted_bases; delete result.inserted_molecule;
    }
    failureContext('', identity(name, result), () => assertRecordShape(name, result));
    assertCases(messageType, result);
    if (messageType.fieldsArray.some(field => !field.repeated && requiredField(field))) completeRecord(messageType, result);
    if (name === 'FileReference' && has(result, 'legacy_sequence_id')) {
      result.sequence_id = result.legacy_sequence_id;
      delete result.legacy_sequence_id;
    }
    if (name === 'Attachment' && decodeAttachment) return decodeAttachment(result);
    return result;
  }
  function decodeField(field: protobuf.Field, value: WireRecord[string], path = field.name): unknown {
    return failureContext(path, {}, () => decodeFieldValue(field, value));
  }
  function decodeFieldValue(field: protobuf.Field, value: WireRecord[string]): unknown {
    if (field.resolvedType instanceof protobuf.Enum) {
      const collection = field.resolvedType.valuesById[value];
      if (!(value > 0 && collection)) requireCore(false, 'INVALID_ARCHIVE_FIELD', { path: '' });
      return collection;
    }
    if (field.resolvedType instanceof protobuf.Type) return decodeRecord(field.resolvedType, value);
    if (field.type === 'bytes') return new Uint8Array(value);
    return value;
  }
  type Descriptor = { resolvedType?: protobuf.Type | protobuf.Enum | null; repeated?: boolean; changeRoot?: string };
  function pathType(path: (string | number)[], rootName: string): Descriptor | null {
    let descriptor: Descriptor | null = { resolvedType: type(rootName), repeated: false };
    let changeRoot = rootName;
    for (const part of path) {
      if (!descriptor) return null;
      if (descriptor.repeated) { descriptor = typeof part === 'number' ? { ...descriptor, repeated: false } : null; continue; }
      const current = descriptor.resolvedType;
      if (!(current instanceof protobuf.Type)) return null;
      if (current.name === 'ManualEdit' && part === 'change') changeRoot = 'Molecule';
      if (current.name === 'ReplayRecipes') descriptor = { resolvedType: type('ReplayRecipe'), repeated: false };
      else if (current.name === 'Annotations') descriptor = { resolvedType: type('Annotation'), repeated: false };
      else if (current.name === 'EditEvent' && part === 'insert') descriptor = { resolvedType: type('Molecule'), repeated: false };
      else if (current.name === 'EditStep' && part === 'events') descriptor = type('SequenceEdit').fields.events;
      else if (current.name === 'EditStep' && (part === 'beforePrimerChanges' || part === 'afterPrimerChanges')) descriptor = type('PrimerEdit').fields[part];
      else descriptor = current.fields[part];
    }
    return descriptor ? { ...descriptor, changeRoot } : null;
  }
  const payloadChild = (descriptor: Descriptor | null): Descriptor | null => descriptor?.repeated ? { ...descriptor, repeated: false }
    : descriptor?.resolvedType?.name === 'Annotations' ? { resolvedType: type('Annotation') } : null;
  function encodePayload(value: unknown, descriptor: Descriptor | null): WireRecord {
    if (value === null) return { null_value: true };
    if (typeof value === 'number') return { number_value: value };
    if (typeof value === 'string') return { string_value: value };
    if (typeof value === 'boolean') return { bool_value: value };
    if (Array.isArray(value)) {
      const child = payloadChild(descriptor);
      return { list: { values: value.map((item, index) => failureContext('[' + index + ']', {}, () => encodePayload(item, child))) } };
    }
    const objectType = descriptor?.resolvedType;
    const tag = 'typed_' + objectType?.name;
    if (objectType?.name === 'Change' || objectType?.name === 'Op') {
      requireCore(descriptor && typeof descriptor.changeRoot === 'string', 'INVALID_ARCHIVE_FIELD', { path: '' });
      return objectType.name === 'Change' ? { [tag]: encodeChange(value, descriptor.changeRoot) }
        : { [tag]: encodeChange({ ops: [value] }, descriptor.changeRoot).ops[0] };
    }
    if (objectType instanceof protobuf.Type && type('Payload').fields[tag]) return { [tag]: encodeRecord(objectType, value) };
    return { extension: encodeExtensions(value) };
  }
  function decodePayload(wire: WireRecord): unknown {
    if (!wire) return invalid('value');
    if (wire.kind === 'list') return (wire.list.values || []).map((item: WireRecord, index: number) => failureContext('[' + index + ']', {}, () => decodePayload(item)));
    if (wire.kind === 'extension') return decodeExtensions(wire.extension);
    if (wire.kind?.startsWith('typed_')) return decodeRecord(type(wire.kind.slice(6)), wire[wire.kind]);
    return decodeExtension(wire);
  }
  function encodeChange(change: unknown, rootName: string): WireRecord {
    requireCore(record(change) && Array.isArray(change.ops), 'INVALID_ARCHIVE_FIELD', { path: 'ops' });
    return { ops: change.ops.map((op: WireRecord, index: number) => failureContext('ops[' + index + ']', {}, () => {
      requireCore(record(op) && ['set', 'del', 'lsp', 'ssp'].includes(op.o) && Array.isArray(op.p)
        && op.p.every((part: unknown) => typeof part === 'string' || typeof part === 'number'), 'INVALID_ARCHIVE_FIELD', { path: 'p' });
      if (op.o === 'set') requireCore(has(op, 'v'), 'INVALID_ARCHIVE_FIELD', { path: 'v' });
      if (op.o === 'lsp' || op.o === 'ssp') requireCore(typeof op.at === 'number' && typeof op.del === 'number', 'INVALID_ARCHIVE_FIELD', { path: 'at' });
      if (op.o === 'lsp') requireCore(Array.isArray(op.ins), 'INVALID_ARCHIVE_FIELD', { path: 'ins' });
      if (op.o === 'ssp') requireCore(typeof op.ins === 'string', 'INVALID_ARCHIVE_FIELD', { path: 'ins' });
      const wire: WireRecord = { kind: op.o, path: op.p.map((part: string | number) => typeof part === 'string' ? { key: part } : { index: part }) };
      const descriptor = pathType(op.p, rootName);
      if (op.o === 'set') {
        try { wire.value = failureContext('v', {}, () => encodePayload(op.v, descriptor)); }
        catch (error) {
          if (record(error) && error.code === 'INVALID_ARCHIVE_FIELD') error.details = { ...(record(error.details) ? error.details : {}), changeRoot: rootName, changePath: op.p.map((part: string | number) => typeof part === 'number' ? '[' + part + ']' : part).join('.').replaceAll('.[', '[') };
          throw error;
        }
      }
      if (op.o === 'lsp' || op.o === 'ssp') { wire.at = op.at; wire.delete_count = op.del; }
      if (op.o === 'lsp') {
        const child = descriptor?.repeated ? { ...descriptor, repeated: false }
          : descriptor?.resolvedType?.name === 'Annotations' ? { resolvedType: type('Annotation') } : null;
        wire.insert_values = op.ins.map((item: unknown, index: number) => failureContext('ins[' + index + ']', {}, () => encodePayload(item, child)));
      }
      if (op.o === 'ssp') wire.insert_text = op.ins;
      return wire;
    })), extensions: encodeExtensions(Object.fromEntries(Object.entries(change).filter(([key]) => key !== 'ops'))) };
  }
  function decodeChange(wire: WireRecord): WireRecord {
    return { ...decodeExtensions(wire.extensions), ops: (wire.ops || []).map((op: WireRecord, index: number) => failureContext('ops[' + index + ']', {}, () => {
      const base: WireRecord = { o: op.kind, p: (op.path || []).map((part: WireRecord, index: number) => {
        if (part.kind === 'key') return part.key;
        if (part.kind === 'index') return part.index;
        return invalid('p[' + index + ']');
      }) };
      if (op.kind === 'set') base.v = failureContext('v', {}, () => decodePayload(op.value));
      if (op.kind === 'lsp' || op.kind === 'ssp') { base.at = op.at; base.del = op.delete_count; }
      if (op.kind === 'lsp') base.ins = (op.insert_values || []).map((item: WireRecord, index: number) => failureContext('ins[' + index + ']', {}, () => decodePayload(item)));
      if (op.kind === 'ssp') base.ins = op.insert_text;
      return base;
    })) };
  }


  function completePayload(value: unknown, descriptor: Descriptor | null) {
    if (Array.isArray(value)) {
      const child = payloadChild(descriptor);
      for (const [index, item] of value.entries()) failureContext('[' + index + ']', {}, () => completePayload(item, child));
      return;
    }
    if (value === null || typeof value !== 'object') return;
    const message = descriptor?.resolvedType;
    if (message instanceof protobuf.Type && type('Payload').fields['typed_' + message.name]) {
      completeRecord(message, value, descriptor?.changeRoot || 'State');
    }
  }
  function completeChange(value: unknown, rootName: string) {
    requireCore(record(value) && Array.isArray(value.ops), 'INVALID_ARCHIVE_FIELD', { path: 'ops' });
    for (const [index, op] of value.ops.entries()) failureContext('ops[' + index + ']', {}, () => {
      const descriptor = pathType(op.p, rootName);
      if (op.o === 'set') failureContext('v', {}, () => completePayload(op.v, descriptor));
      if (op.o === 'lsp') for (const [index, item] of op.ins.entries()) failureContext('ins[' + index + ']', {}, () => completePayload(item, payloadChild(descriptor)));
    });
  }
  function completeRecord(message: protobuf.Type, value: unknown, changeRoot = 'State', path = '') {
    return failureContext(path, identity(message.name, value), () => completeRecordValue(message, value, changeRoot));
  }
  function completeRecordValue(message: protobuf.Type, value: unknown, changeRoot = 'State') {
    if (message.name === 'Identifier' || message.name === 'ExtensionMap' || message.name === 'ExtensionValue') return;
    const projection = logicalProjection(message);
    if (projection?.kind === 'nullable') {
      if (value !== null && projection.field.resolvedType instanceof protobuf.Type) completeRecord(projection.field.resolvedType, value, changeRoot);
      return;
    }
    if (projection?.kind === 'array' && (!projection.flag || Array.isArray(value))) {
      requireCore(Array.isArray(value), 'INVALID_ARCHIVE_FIELD', { path: '', schema: message.name });
      if (projection.field.resolvedType instanceof protobuf.Type) for (const [index, child] of value.entries()) completeRecord(projection.field.resolvedType, child, changeRoot, '[' + index + ']');
      return;
    }
    if (message.name === 'Change') { completeChange(value, changeRoot); return; }
    if (message.name === 'Op') { completeChange({ ops: [value] }, changeRoot); return; }
    if (message.name === 'Annotations') {
      requireCore(Array.isArray(value) || record(value), 'INVALID_ARCHIVE_FIELD', { path: '' });
      for (const [index, annotation] of Object.entries(value)) completeRecord(type('Annotation'), annotation, changeRoot, Array.isArray(value) ? '[' + index + ']' : index);
      return;
    }
    requireCore(record(value), 'INVALID_ARCHIVE_FIELD', { path: '', schema: message.name });
    if (message.name === 'ReplayRecipes') {
      for (const entry of recipeEntries(value)) completeRecord(type('ReplayRecipe'), entry.recipe, changeRoot, String(entry.id));
      return;
    }
    const object = recordView(message.name, value);
    for (const field of message.fieldsArray) {
      if (internal.has(field.name)) continue;
      const required = requiredField(field);
      const item: unknown = object[field.name];
      if (item === undefined) {
        if (required) requireCore(false, 'INVALID_ARCHIVE_FIELD', { path: field.name });
        continue;
      }
      if (item === null) {
        if (!field.repeated && field.resolvedType instanceof protobuf.Type && logicalProjection(field.resolvedType)?.kind === 'nullable') continue;
        if (!nullableField(field)) requireCore(false, 'INVALID_ARCHIVE_FIELD', { path: field.name });
        continue;
      }
      if (field.resolvedType instanceof protobuf.Type) {
        const context = field.resolvedType.name === 'Change' ? changeRootFor(message.name) : changeRoot;
        if (field.repeated) {
          if (!Array.isArray(item)) requireCore(false, 'INVALID_ARCHIVE_FIELD', { path: field.name });
          for (const [index, child] of item.entries()) completeRecord(field.resolvedType, child, context, field.name + '[' + index + ']');
        } else completeRecord(field.resolvedType, item, context, field.name);
      }
    }
  }
  function verifyWire(message: protobuf.Type, wire: WireRecord) {
    const error = message.verify(wire);
    requireCore(!error, 'INVALID_ARCHIVE_FIELD', { path: error ? error.split(':')[0] : '', schema: message.name });
  }
  function assertChange(value: unknown, rootName: ChangeRoot): asserts value is Change {
    const wire = encodeChange(value, rootName);
    verifyWire(type('Change'), wire);
    completeChange(value, rootName);
  }
  function assertComplete<Name extends keyof CompleteDto>(name: Name, value: unknown): asserts value is CompleteDto[Name] {
    const message = type(name);
    verifyWire(message, encodeRecord(message, value));
    completeRecord(message, value);
  }
  function readRecord<Name extends keyof CompleteDto>(name: Name, value: unknown): CompleteDto[Name] {
    assertComplete(name, value);
    return value;
  }
  return { encodeRecord, decodeRecord, encodeExtensions, decodeExtensions, readRecord, assertChange, type };
}

const canonicalCodec: ReturnType<typeof createMessageCodec> = createMessageCodec();
export const readCanonicalDto: ReturnType<typeof createMessageCodec>['readRecord'] = canonicalCodec.readRecord;
/** Check original logical payloads against their actual history root without normalization. */
export const assertChangePayloads: (value: unknown, rootName: ChangeRoot) => asserts value is Change = canonicalCodec.assertChange;
/** Validate without decoding, defaults or changes to the supplied canonical DTO. */
export function readDto<Name extends keyof CompleteDto>(name: Name, value: unknown, field: string): CompleteDto[Name] {
  try { return readCanonicalDto(name, value); }
  catch (error) {
    if (error !== null && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
      && (error.code.startsWith('INVALID_') || error.code.startsWith('COORDINATE_'))) {
      return failureContext(field, {}, () => { throw businessError('INVALID_REQUEST', {}, { ...('details' in error && error.details && typeof error.details === 'object' ? error.details : {}), field, expectedType: name }); });
    }
    throw error;
  }
}
