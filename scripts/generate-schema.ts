import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { parseSchemaCases } from '../packages/protocol/schemaCases.ts';
import { PRIMER_BINDING_DEFAULTS } from '../packages/protocol/primerBindingDefaults.ts';
import { EBIC_PRIMER_DEFAULTS } from '../packages/protocol/ebicPrimerDefaults.ts';
import type { Type as ProtobufType, Field as ProtobufField } from 'protobufjs';

// Use the codec's protobufjs dependency, including its keepCase reflection rules.
const require = createRequire(new URL('../packages/core/package.json', import.meta.url));
const protobuf: typeof import('protobufjs') = require('protobufjs');
const workspace = new URL('../', import.meta.url);
const root = protobuf.parse(await readFile(new URL('packages/protocol/molbench.proto', workspace), 'utf8'),
  new protobuf.Root(), { keepCase: true, alternateCommentMode: true }).root.resolveAll();
const nativeNamespace = root.lookup('molbench.native');
if (!(nativeNamespace instanceof protobuf.Namespace)) throw new Error('Missing molbench.native schema namespace');
const messages = nativeNamespace.nestedArray.filter(item => item instanceof protobuf.Type);
const lookup = (name: string) => root.lookupType('molbench.native.' + name);

// These are codec projections, not a second list of domain fields. See FORMAT.md.
// Ordinary fields and their types always come from reflection.
type Field = { name: string; ts: string; py: string; optional: boolean; nullable: boolean; repeated: boolean };
type RecordShape = { name: string; fields: Field[]; open: boolean; groups: string[][]; requiredGroups: boolean; cases: ReturnType<typeof parseSchemaCases> };
const internal = new Set(['extensions', 'null_fields']);
const wrappers = new Set(['Archive', 'ExtensionValue', 'ExtensionMap', 'ExtensionProperty', 'ExtensionList',
  'Identifier', 'Annotations', 'AnnotationProperty', 'PathSegment', 'Payload', 'PayloadList', 'ReplayRecipes', 'ReplayRecipeEntry', 'Op']);
const required: Record<string, string[]> = {
  Span: ['start', 'end'], Boundary: ['position'], Location: ['operator', 'parts'], LocationPart: ['strand'],
  SequenceEdit: ['events'], PrimerEdit: ['beforePrimerChanges', 'afterPrimerChanges'], Change: ['ops'],
};
function fieldTypes(field: ProtobufField): [string, string] {
  if (field.resolvedType instanceof protobuf.Enum) {
    return [field.resolvedType.name, field.resolvedType.name];
  }
  if (field.resolvedType instanceof protobuf.Type) return [field.resolvedType.name, field.resolvedType.name];
  if (field.type === 'string') return ['string', 'str'];
  if (field.type === 'bool') return ['boolean', 'bool'];
  if (field.type === 'bytes') return ['Uint8Array', 'bytes'];
  return ['number', field.type === 'double' || field.type === 'float' ? 'float' : 'int'];
}
// Only explicit schema markers opt into bare DTO values; structure validates that notation.
const arrayVariants = new Map<string, { field: ProtobufField; flag: ProtobufField }>();
const logicalAliases: [string, string, string][] = messages.flatMap((message: ProtobufType) => {
  const markers = new Set(message.comment?.split('\n').map(line => line.trim()));
  const list = markers.has('@molbench:list'), nullable = markers.has('@molbench:nullable');
  const variant = [...markers].find(line => line.startsWith('@molbench:list-variant'));
  if (Number(list) + Number(nullable) + Number(!!variant) > 1) throw new Error('Conflicting logical DTO markers: ' + message.name);
  if (variant) {
    const parts = variant.split(/\s+/), field = message.fields[parts[1]], flag = message.fields[parts[2]];
    if (parts[0] !== '@molbench:list-variant' || parts.length !== 3 || !field?.repeated || flag?.type !== 'bool' || flag.repeated) {
      throw new Error('@molbench:list-variant needs a repeated field and bool flag: ' + message.name);
    }
    arrayVariants.set(message.name, { field, flag });
    return [];
  }
  if (!list && !nullable) return [];
  const [field] = message.fieldsArray;
  if (list) {
    if (message.fieldsArray.length !== 1 || field.name !== 'values' || !field.repeated) {
      throw new Error('@molbench:list needs one repeated values field: ' + message.name);
    }
    const [ts, py] = fieldTypes(field);
    wrappers.add(message.name);
    return [[message.name, '(' + ts + ')[]', 'list[' + py + ']']];
  }
  const [group] = message.oneofsArray;
  if (message.fieldsArray.length !== 2 || message.oneofsArray.length !== 1
    || group.oneof.length !== 2 || !group.oneof.includes('value') || !group.oneof.includes('null_value')
    || message.fields.null_value?.type !== 'bool') {
    throw new Error('@molbench:nullable needs one value/null_value oneof: ' + message.name);
  }
  const [ts, py] = fieldTypes(message.fields.value);
  wrappers.add(message.name);
  return [[message.name, ts + ' | null', py + ' | None']];
});

function shape(message: ProtobufType): RecordShape {
  const name = message.name;
  const cases = parseSchemaCases(message.comment, message.fieldsArray);
  const fields: Field[] = message.fieldsArray.filter((f) => !internal.has(f.name)).map((f) => {
    let [ts, py] = fieldTypes(f);
    if (f.repeated) { ts = '(' + ts + ')[]'; py = 'list[' + py + ']'; }
    const markers: string[] = typeof f.comment === 'string' ? f.comment.split('\n').map((line: string) => line.trim()) : [];
    const requiredNullable = markers.includes('@molbench:required nullable');
    const explicitlyNullable = requiredNullable || markers.includes('@molbench:nullable');
    const explicitlyRequired = requiredNullable || markers.includes('@molbench:required');
    if (cases && f.name === cases.field) {
      const values = Object.keys(cases.required).map(value => JSON.stringify(value));
      ts = values.join(' | '); py = 'Literal[' + values.join(', ') + ']';
    }
    const mandatory = !!f.repeated || explicitlyRequired || f.name === cases?.field || (required[name]?.includes(f.name) ?? false);
    return { name: f.name, ts, py, optional: !mandatory, nullable: !f.repeated && explicitlyNullable && !!message.fields.null_fields, repeated: !!f.repeated };
  });
  const result: RecordShape = { name, fields, cases, open: !!message.fields.extensions,
    groups: (message.oneofsArray || []).map((group) => [...group.oneof]), requiredGroups: name === 'LocationPart' || name === 'ProjectReference' };
  const remove = (...names: string[]) => { result.fields = result.fields.filter(f => !names.includes(f.name)); };
  const add = (name: string, ts: string, py: string, optional = true, nullable = true) => result.fields.push({ name, ts, py, optional, nullable, repeated: false });
  if (name === 'FileReference') {
    const field = result.fields.find(f => f.name === 'legacy_sequence_id');
    if (!field) throw new Error('FileReference must declare legacy_sequence_id');
    field.name = 'sequence_id';
  }
  if (name === 'Attachment') {
    remove('content'); add('bytes', 'Uint8Array', 'bytes', false, false);
    add('nativeSegment', 'Omit<CompressedSegment, "data">', 'NativeSegment', true, false);
  }
  if (name === 'EditEvent') {
    const insertion = lookup(name).oneofs.insertion.oneof.map((key: string) => fieldTypes(message.fields[key]));
    remove(...message.oneofs.insertion.oneof);
    add('insert', insertion.map((pair: string[]) => pair[0]).join(' | '), insertion.map((pair: string[]) => pair[1]).join(' | '), true, false);
    result.groups = [['span', 'boundary', 'location']];
  }
  if (name === 'EditStep') { remove(...message.oneofs.body.oneof); result.groups = []; }
  const variant = arrayVariants.get(name);
  if (variant) remove(variant.flag.name);
  if (name === 'Envelope') { remove('historyContent', 'historyHeader'); add('history', 'History', 'History', false, false); }
  return result;
}
const records: RecordShape[] = messages.filter((m) => !wrappers.has(m.name)).map(shape);
const payloadTypes: string[] = lookup('Payload').fieldsArray.filter(f => f.name.startsWith('typed_')).map(field => {
  if (!field.resolvedType) throw new Error('Unresolved payload type: ' + field.fullName);
  return field.resolvedType.name;
});
const enumAliases: [string, string, string][] = nativeNamespace.nestedArray
  .filter((item) => item instanceof protobuf.Enum).map((item) => {
    const names = Object.entries(item.values).filter(([, id]) => Number(id) > 0).map(([name]) => JSON.stringify(name));
    return [item.name, names.join(' | '), 'Literal[' + names.join(', ') + ']'];
  });
const aliases: [string, string, string][] = [...enumAliases, ...logicalAliases,
  ['ExtensionValue', 'null | boolean | number | string | ExtensionValue[] | ExtensionMap', 'JsonValue'],
  ['ExtensionMap', '{ [key: string]: ExtensionValue }', 'dict[str, JsonValue]'],
  ['Identifier', 'number | string', 'int | float | str'],
  ['Annotations', 'Annotation[] | { [key: string]: Annotation }', 'list[Annotation] | dict[str, Annotation]'],
  ['PathSegment', 'string | number', 'str | int'],
  ['ReplayRecipes', '{ [id: string]: ReplayRecipe }', 'dict[str, ReplayRecipe]'],
  ['Payload', ['ExtensionValue', 'Payload[]', ...payloadTypes].filter(n => n !== 'Identifier').join(' | '),
    ['JsonValue', ...payloadTypes].filter(n => !['Identifier', 'Payload'].includes(n)).join(' | ')],
];
function tsField(f: Field): string {
  return '  ' + f.name + (f.optional ? '?' : '') + ': ' + f.ts + (f.nullable ? ' | null' : '') + ';';
}
function tsRecord(record: RecordShape): string {
  const grouped = new Set(record.groups.flat());
  const caseFields = new Set(record.cases ? [record.cases.field, ...Object.values(record.cases.required).flat()] : []);
  const fields = record.fields.filter(f => !grouped.has(f.name) && !caseFields.has(f.name));
  const name = arrayVariants.has(record.name) ? record.name + 'Record' : record.name;
  const base = '{\n' + (record.open ? '  [key: string]: unknown;\n' : '') + fields.map(tsField).join('\n') + '\n}';
  let body = base;
  if (record.cases) {
    const { field, required } = record.cases;
    const variants = Object.entries(required).map(([value, keys]) => '{ ' + record.fields.filter(f => caseFields.has(f.name)).map(f =>
      tsField(f.name === field ? { ...f, ts: JSON.stringify(value) } : keys.includes(f.name) ? { ...f, optional: false, nullable: false } : f).trim()).join(' ') + ' }');
    body += ' & (\n  ' + variants.join('\n  | ') + '\n)';
  }
  for (const group of record.groups) {
    const variants = group.map(key => '{ ' + group.map(other => {
      const f = record.fields.find(f => f.name === other);
      if (!f) throw new Error('Missing oneof field ' + record.name + '.' + other);
      return other === key ? key + ': ' + f.ts + (f.nullable && !record.requiredGroups ? ' | null' : '') : other + (record.name === 'EditEvent' ? '?: null' : '?: never');
    }).join('; ') + ' }');
    if (!record.requiredGroups) variants.push('{ ' + group.map(key => key + (record.name === 'EditEvent' ? '?: null' : '?: never')).join('; ') + ' }');
    body += ' & (\n  ' + variants.join('\n  | ') + '\n)';
  }
  if (record.name === 'EditStep') body += ' & (\n  { kind: "sequence"; events: SequenceEdit["events"]; beforePrimerChanges?: never; afterPrimerChanges?: never }\n  | { kind: "primer"; events?: never; beforePrimerChanges: PrimerEdit["beforePrimerChanges"]; afterPrimerChanges: PrimerEdit["afterPrimerChanges"] }\n)';
  let output = 'export type ' + name + ' = ' + body + ';\n';
  const variant = arrayVariants.get(record.name);
  if (variant) output += 'export type ' + record.name + ' = ' + fieldTypes(variant.field)[0] + '[] | ' + record.name + 'Record;\n';
  return output;
}
const molecule = records.find(record => record.name === 'Molecule');
if (!molecule) throw new Error('The protocol must declare Molecule');
const annotationCollections = molecule.fields.filter(field => field.ts === 'Annotations').map(field => field.name);
const project = records.find(record => record.name === 'Project');
if (!project) throw new Error('The protocol must declare Project');
const projectRepeatedFields = project.fields.filter(field => field.repeated).map(field => field.name);
const ts = '// Generated by scripts/generate-schema.ts from packages/protocol/molbench.proto. Do not edit.\n'
  + '// These are codec DTOs, not protobufjs messages. Repeated fields are arrays; scalar nullability is explicit in the schema.\n\n'
  + aliases.map(([name, type]) => 'export type ' + name + ' = ' + type + ';\n').join('')
  + '\nexport type Op =\n  | { o: "set"; p: PathSegment[]; v: Payload }\n  | { o: "del"; p: PathSegment[] }\n  | { o: "lsp"; p: PathSegment[]; at: number; del: number; ins: Payload[] }\n  | { o: "ssp"; p: PathSegment[]; at: number; del: number; ins: string };\n\n'
  + 'export const MOLECULE_ANNOTATION_COLLECTIONS = ' + JSON.stringify(annotationCollections) + ' as const;\n'
  + 'export const PROJECT_REPEATED_FIELDS = ' + JSON.stringify(projectRepeatedFields) + ' as const;\n\n'
  + records.map(tsRecord).join('\n')
  + '\nexport type NativeSegment = Omit<CompressedSegment, "data">;\n';

function pyField(f: Field): string {
  return '    ' + f.name + ': ' + f.py + (f.nullable ? ' | None' : '') + (f.repeated ? ' = Field(default_factory=list)' : f.optional ? ' = None' : '');
}
function pyRepeatedFields(fields: Field[]): string {
  const names = fields.filter(field => field.repeated).map(field => JSON.stringify(field.name));
  if (!names.length) return '';
  const prefix = '    _repeated_fields: ClassVar[tuple[str, ...]] = ';
  const line = prefix + '(' + names.join(', ') + (names.length === 1 ? ',' : '') + ')';
  return line.length <= 119 ? line + '\n' : prefix + '(\n' + names.map(name => '        ' + name + ',\n').join('') + '    )\n';
}
function pyRecord(record: RecordShape): string {
  const name = arrayVariants.has(record.name) ? record.name + 'Record' : record.name;
  let output = 'class ' + name + '(' + (record.open ? 'OpenDTO' : 'DTO') + '):\n';
  const fields = [...record.fields];
  output += pyRepeatedFields(record.fields);
  if (record.cases) output += '    _case_field: ClassVar[str] = ' + JSON.stringify(record.cases.field) + '\n'
    + '    _cases: ClassVar[dict[str, list[str]]] = {\n' + Object.entries(record.cases.required).map(([value, keys]) => '        ' + JSON.stringify(value) + ': ' + '[' + keys.map(key => JSON.stringify(key)).join(', ') + ']' + ',\n').join('') + '    }\n';
  if (record.name === 'EditStep') {
    fields.push({ name: 'kind', ts: '', py: 'Literal["sequence", "primer"]', optional: false, nullable: false, repeated: false });
    for (const key of ['events', 'beforePrimerChanges', 'afterPrimerChanges']) {
      const parent = lookup(key === 'events' ? 'SequenceEdit' : 'PrimerEdit');
      const [, py] = fieldTypes(parent.fields[key]);
      fields.push({ name: key, ts: '', py: 'list[' + py + ']', optional: true, nullable: false, repeated: false });
    }
    output += '    _transaction: ClassVar[bool] = True\n';
  }
  if (record.groups.length) output += '    _oneofs: ClassVar[tuple[tuple[str, ...], ...]] = ' + '(' + record.groups.map(group => '(' + group.map(key => JSON.stringify(key)).join(', ') + (group.length === 1 ? ',' : '') + ')').join(', ') + ',)' + '\n';
  if (record.requiredGroups) output += '    _require_oneof: ClassVar[bool] = True\n';
  if (record.name === 'EditEvent') output += '    _nullable_coordinates: ClassVar[bool] = True\n';
  output += fields.length ? fields.map(pyField).join('\n') + '\n' : '    pass\n';
  if (record.name === 'Span') output += '\n    @model_validator(mode="after")\n    def validate_span(self):\n        if self.start == self.end:\n            raise ValueError("COORDINATE_EMPTY_RANGE")\n        if self.start < 0 or self.end < self.start:\n            raise ValueError("COORDINATE_INVALID_SPAN")\n        return self\n';
  if (record.name === 'Molecule') {
    const collections = record.fields.filter(field => field.ts === 'Annotations').map(field => JSON.stringify(field.name));
    output += '\n    @model_validator(mode="after")\n    def validate_locations(self):\n        from .coordinates import native_location\n\n        if self.sequence is None:\n            return self\n        circular = self.circular is True\n';
    output += '        for collection in (\n' + collections.map(name => '            ' + name + ',\n').join('') + '        ):\n';
    output += '            annotations = getattr(self, collection)\n            items = annotations.values() if isinstance(annotations, dict) else annotations or []\n            for annotation in items:\n                if annotation.location is not None:\n                    native_location(annotation.location.model_dump(exclude_unset=True), len(self.sequence), circular)\n        return self\n';
  }
  return output;
}
const opFields = shape(lookup('Op')).fields;
const opPath = opFields.find(field => field.name === 'path');
const opInsert = opFields.find(field => field.name === 'insert_values');
if (!opPath || !opInsert) throw new Error('Op must declare path and insert_values');
const pathField = pyField({ ...opPath, name: 'p' });
const insertField = pyField({ ...opInsert, name: 'ins' });
const pathRepeated = pyRepeatedFields([{ ...opPath, name: 'p' }]);
const spliceRepeated = pyRepeatedFields([{ ...opPath, name: 'p' }, { ...opInsert, name: 'ins' }]);
const py = '# Generated by scripts/generate-schema.ts from packages/protocol/molbench.proto. Do not edit.\n'
  + '"""Codec DTO models. Use model_dump(exclude_unset=True) to retain absent versus null keys."""\n\n'
  + 'from __future__ import annotations\n\nfrom typing import ClassVar, Literal\n\n'
  + 'from pydantic import BaseModel, ConfigDict, JsonValue, model_validator\nfrom typing_extensions import TypeAliasType\n\n\n'
  + '# Request defaults generated from packages/protocol/primerBindingDefaults.ts.\n'
  + 'PRIMER_BINDING_DEFAULTS = {\n' + Object.entries(PRIMER_BINDING_DEFAULTS).map(([key, value]) =>
    '    ' + JSON.stringify(key) + ': ' + (typeof value === 'boolean' ? (value ? 'True' : 'False') : JSON.stringify(value)) + ',\n').join('') + '}\n\n'
  + '# Request defaults generated from packages/protocol/ebicPrimerDefaults.ts.\n'
  + 'EBIC_PRIMER_DEFAULTS = {\n' + Object.entries(EBIC_PRIMER_DEFAULTS).map(([key, value]) =>
    '    ' + JSON.stringify(key) + ': ' + (typeof value === 'boolean' ? (value ? 'True' : 'False') : JSON.stringify(value)) + ',\n').join('') + '}\n\n\n'
  + 'class DTO(BaseModel):\n    model_config = ConfigDict(extra="forbid", strict=True)\n'
  + '    _repeated_fields: ClassVar[tuple[str, ...]] = ()\n    _oneofs: ClassVar[tuple[tuple[str, ...], ...]] = ()\n    _require_oneof: ClassVar[bool] = False\n    _transaction: ClassVar[bool] = False\n    _nullable_coordinates: ClassVar[bool] = False\n\n'
  + '    _case_field: ClassVar[str | None] = None\n    _cases: ClassVar[dict[str, list[str]]] = {}\n\n'
  + '    def model_post_init(self, _context):\n        self.__pydantic_fields_set__.update(self._repeated_fields)\n\n'
  + '    @model_validator(mode="before")\n    @classmethod\n    def validate_shape(cls, value):\n        if not isinstance(value, dict):\n            return value\n'
  + '        for group in cls._oneofs:\n            count = sum(key in value and (not cls._nullable_coordinates or value[key] is not None) for key in group)\n            if count > 1 or (cls._require_oneof and count != 1):\n                raise ValueError("Mutually exclusive DTO fields: " + ", ".join(group))\n'
  + '            if cls._require_oneof and any(value.get(key) is None for key in group if key in value):\n                raise ValueError("A required oneof member cannot be null")\n'
  + "        if cls._case_field:\n            status = value.get(cls._case_field)\n            if not isinstance(status, str) or status not in cls._cases:\n                raise ValueError(\"Unknown DTO case: \" + cls._case_field)\n            if any(value.get(key) is None for key in cls._cases[status]):\n                raise ValueError(\"Missing required DTO case fields: \" + status)\n"
  + '        if cls._transaction:\n            sequence = value.get("kind") == "sequence"\n            required = ("events",) if sequence else ("beforePrimerChanges", "afterPrimerChanges")\n            forbidden = ("beforePrimerChanges", "afterPrimerChanges") if sequence else ("events",)\n            if any(key not in value or value[key] is None for key in required) or any(\n                key in value for key in forbidden\n            ):\n                raise ValueError("EditStep needs exactly one transaction body")\n        return value\n\n\n'
  + 'class OpenDTO(DTO):\n    model_config = ConfigDict(extra="allow", strict=True)\n    __pydantic_extra__: dict[str, JsonValue]\n\n\n'
  + aliases.map(([name, , type]) => {
    const line = name + ' = TypeAliasType("' + name + '", ' + JSON.stringify(type) + ')';
    return line.length <= 119 ? line + '\n' : name + ' = TypeAliasType(\n    "' + name + '",\n    ' + JSON.stringify(type) + ',\n)\n';
  }).join('')
  + [...arrayVariants].map(([name, variant]) => name + ' = TypeAliasType(' + JSON.stringify(name) + ', ' + JSON.stringify('list[' + fieldTypes(variant.field)[1] + '] | ' + name + 'Record') + ')\n').join('') + '\n\n'
  + 'class SetOp(DTO):\n' + pathRepeated + '    o: Literal["set"]\n' + pathField + '\n    v: Payload\n\n\n'
  + 'class DeleteOp(DTO):\n' + pathRepeated + '    o: Literal["del"]\n' + pathField + '\n\n\n'
  + 'class ListSpliceOp(DTO):\n' + spliceRepeated + '    o: Literal["lsp"]\n' + pathField + '\n    at: int\n    del_: int\n' + insertField + '\n\n\n'
  + 'class StringSpliceOp(DTO):\n' + pathRepeated + '    o: Literal["ssp"]\n' + pathField + '\n    at: int\n    del_: int\n    ins: str\n\n\n'
  + 'Op = TypeAliasType("Op", "SetOp | DeleteOp | ListSpliceOp | StringSpliceOp")\n\n\n'
  + records.map(pyRecord).join('\n\n')
  + '\n\nclass NativeSegment(DTO):\n' + shape(lookup('CompressedSegment')).fields.filter(f => f.name !== 'data').map(pyField).join('\n') + '\n\n\n'
  + '# Resolve recursive domain and wrapper references after all declarations exist.\n'
  + 'for _model in list(globals().values()):\n    if isinstance(_model, type) and issubclass(_model, DTO):\n        _model.model_rebuild()\n';
// Python reserves del; preserve the DTO key with an alias, not a wire rename.
const python = py.replace('ConfigDict, JsonValue,', 'ConfigDict, Field, JsonValue,').replaceAll('    del_: int\n', '    del_: int = Field(alias="del")\n');
export const generatedFiles = new Map([
  ['packages/protocol/schema.generated.ts', ts],
  ['services/algorithm-api/src/molbench_api/schema_generated.py', python],
]);
// Hash the new DTO projection rather than yesterday's on-disk generated types.
const protocolDirectory = new URL('packages/protocol/', workspace);
const protocolFiles = new Set(await readdir(protocolDirectory));
for (const path of generatedFiles.keys()) if (path.startsWith('packages/protocol/')) protocolFiles.add(path.slice('packages/protocol/'.length));
const protocolSources = [...protocolFiles].filter(name => /\.(ts|cts|proto)$/.test(name)
  && !/\.test\.ts$/.test(name) && name !== 'fingerprint.ts').sort();
const fingerprint = createHash('sha256');
for (const name of protocolSources) {
  const content = generatedFiles.get('packages/protocol/' + name) ?? await readFile(new URL(name, protocolDirectory), 'utf8');
  fingerprint.update(name + '\0').update(content).update('\0');
}
generatedFiles.set('packages/protocol/fingerprint.ts',
  '// Generated by scripts/generate-schema.ts from protocol sources. Do not edit.\n'
  + 'export const PROTOCOL_HEADER = "x-molbench-protocol";\n'
  + 'export const PROTOCOL_FINGERPRINT = ' + JSON.stringify(fingerprint.digest('hex').slice(0, 12)) + ';\n');
const check = process.argv.includes('--check');
let stale = false;
for (const [path, content] of generatedFiles) {
  if (check) {
    let current: string | undefined;
    try { current = await readFile(new URL(path, workspace), 'utf8'); }
    catch (error) {
      if (error === null || typeof error !== 'object' || !('code' in error) || error.code !== 'ENOENT') throw error;
    }
    if (current !== content) { console.error('Stale generated schema: ' + path); stale = true; }
  } else await writeFile(new URL(path, workspace), content);
}
if (stale) process.exitCode = 1;
else console.log(check ? 'Schema generated files are current.' : 'Generated schema DTO types and models.');
