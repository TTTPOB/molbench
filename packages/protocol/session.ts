import { businessError, failureContext, type FailureDetails } from './errors.ts';
import type { Attachment, Molecule } from './schema.generated.ts';
import type { CoordinateContext } from './coordinates.ts';
import { fragmentGeometry, validateFragmentShape, type FragmentSelection, type FragmentEndpoint } from './fragmentSelection.ts';
import { encodeBase64, decodeBase64 } from './bytes.ts';
import { normalizeRelPath, ROOT_ID_PATTERN } from './library.ts';
import { CoordinateError, validateContext, validateModelLocationShape, validateBoundaryShape, validateLocation, validateBoundary, rangeLength } from './coordinates.ts';

// Session transport DTOs. This module is pure and shared by both viewports.
// Native recovery/archive segments retain their byte type across JSON transports.
export function sessionWireReplacer(_key: string, value: unknown) {
  if (!(value instanceof Uint8Array)) return value;
  return { $molbenchBytes: encodeBase64(value) };
}
export function parseSessionWire(text: string) {
  let parsed: ReturnType<typeof JSON.parse>;
  try { parsed = JSON.parse(text); }
  catch (error) { if (error instanceof SyntaxError) throw new SessionProtocolError('INVALID_SESSION_WIRE', {}, { path: '', expectedType: 'JSON' }); throw error; }
  // Most state metadata and command replies contain no bytes. Avoid a reviver's
  // callback for every primitive, especially long history and alignment arrays.
  if (!text.includes('"$molbenchBytes"')) return parsed;
  const decode = (value: unknown): unknown => {
    if (value === null || typeof value !== 'object') return value;
    if (object(value) && typeof value.$molbenchBytes === 'string') return failureContext('$molbenchBytes', {}, () => decodeBase64(value.$molbenchBytes as string));
    for (const key of Object.keys(value)) {
      const child = Reflect.get(value, key);
      if (child !== null && typeof child === 'object') Reflect.set(value, key, failureContext(Array.isArray(value) ? '[' + key + ']' : key, {}, () => decode(child)));
    }
    return value;
  };
  return decode(parsed);
}
// Transport projections reuse the canonical schema-backed recovery without copying it.
type StateShape = { workspace: { openedDocuments: { documentKey: string; recovery: unknown }[] } };
export type SessionStateUpdate<State extends StateShape> = Omit<State, 'workspace'> & {
  workspace: Omit<State['workspace'], 'openedDocuments'> & {
    openedDocuments: (Omit<State['workspace']['openedDocuments'][number], 'recovery'> &
      Partial<Pick<State['workspace']['openedDocuments'][number], 'recovery'>>)[];
  };
};

export function sessionStateDelta<State extends StateShape>(state: State, previous?: State): SessionStateUpdate<State> {
  const before = new Map(previous?.workspace.openedDocuments.map(record => [record.documentKey, record.recovery]));
  return { ...state, workspace: { ...state.workspace, openedDocuments: state.workspace.openedDocuments.map(record => {
    if (before.get(record.documentKey) !== record.recovery) return record;
    const { recovery: _recovery, ...metadata } = record;
    return metadata;
  }) } } as SessionStateUpdate<State>;
}

export function mergeSessionState<State extends StateShape>(update: SessionStateUpdate<State>, previous?: State): State {
  const before = new Map(previous?.workspace.openedDocuments.map(record => [record.documentKey, record.recovery]));
  const openedDocuments = update.workspace.openedDocuments.map((record, index) => {
    const recovery = record.recovery ?? before.get(record.documentKey);
    if (recovery === undefined) throw new SessionProtocolError('SESSION_BASELINE_REQUIRED', {}, { path: 'workspace.openedDocuments[' + index + '].recovery', documentKey: record.documentKey });
    return { ...record, recovery };
  });
  // The projection changes only recovery presence; this restores that required field.
  return { ...update, workspace: { ...update.workspace, openedDocuments } } as State;
}

// Public preview projections do not duplicate the original attachment buffers.
type PreviewMetadataInput = { candidates: { attachments?: Partial<Attachment>[]; envelope?: { attachments: Partial<Attachment>[]; [key: string]: unknown }; [key: string]: unknown }[]; [key: string]: unknown };
type MetadataAttachments<Value> = Value extends (infer Item)[]
  ? { [Key in keyof Item as Key extends 'bytes' | 'nativeSegment' ? never : Key]: Item[Key] }[] : Value;
type MetadataEnvelope<Value> = Value extends object
  ? { [Key in keyof Value]: Key extends 'attachments' ? MetadataAttachments<Value[Key]> : Value[Key] } : Value;
type MetadataCandidate<Value> = { [Key in keyof Value]: Key extends 'attachments' ? MetadataAttachments<Value[Key]>
  : Key extends 'envelope' ? MetadataEnvelope<Value[Key]> : Value[Key] };
type PreviewMetadata<Preview> = Preview extends null | undefined ? Preview : { [Key in keyof Preview]: Key extends 'candidates'
  ? Preview[Key] extends (infer Candidate)[] ? MetadataCandidate<Candidate>[] : Preview[Key] : Preview[Key] };
export function sessionPreviewMetadata<Preview extends PreviewMetadataInput | null | undefined>(preview: Preview): PreviewMetadata<Preview> {
  const metadata = <Value extends Partial<Attachment>>({ bytes: _bytes, nativeSegment: _segment, ...rest }: Value) => rest;
  // Only payload keys are removed; TypeScript cannot prove this nested generic projection preserves other fields and nullish inputs.
  return (preview && { ...preview, candidates: preview.candidates.map(candidate => ({ ...candidate,
    ...(candidate.attachments ? { attachments: candidate.attachments.map(metadata) } : {}),
    ...(candidate.envelope ? { envelope: { ...candidate.envelope, attachments: candidate.envelope.attachments.map(metadata) } } : {}),
  })) }) as PreviewMetadata<Preview>;
}
export const VIEWPORTS = Object.freeze(['browser', 'agent'] as const);
export const EDIT_ACTIONS = Object.freeze(['beginDraft', 'recordEdit', 'recordPrimerEdit', 'cancelDraft', 'undo', 'redo', 'jump'] as const);
export const EDIT_FLUSH_WAIT_MS = 2000;
export const EDIT_LEASE_MARGIN_MS = 50;

// The link sample is transient. Zero is the explicit bootstrap sample before an HTTP reply.
export function editLeaseMs(roundTripMs: unknown) {
  if (typeof roundTripMs !== 'number' || !Number.isFinite(roundTripMs) || roundTripMs < 0) throw new SessionProtocolError('INVALID_EDIT_BATCH', {}, { path: 'roundTripMs' });
  return Math.min(EDIT_FLUSH_WAIT_MS, Math.ceil(2 * roundTripMs) + EDIT_LEASE_MARGIN_MS);
}

export class SessionProtocolError extends Error {
  code: string;
  params: Record<string, unknown>;
  status: number;
  details: FailureDetails;
  constructor(code: string, params: Record<string, unknown> = {}, details: FailureDetails = {}) { super(code); Object.assign(this, businessError(code, params, details)); this.code = code; this.params = params; this.details = details; this.status = 400; }
}
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
export function validateAcknowledgement(body: unknown) {
  if (!object(body) || typeof body.ok !== 'boolean') throw new SessionProtocolError('INVALID_ACK', {}, { path: 'ok', expectedType: 'boolean' });
  if (body.ok) return body as typeof body & { ok: true };
  if (typeof body.code !== 'string' || (body.params !== undefined && !object(body.params))) throw new SessionProtocolError('INVALID_ACK', {}, { path: typeof body.code !== 'string' ? 'code' : 'params' });
  if (body.details !== undefined && !object(body.details)) throw new SessionProtocolError('INVALID_ACK', {}, { path: 'details', expectedType: 'object' });
  return body as typeof body & { ok: false; code: string; params?: Record<string, unknown>; details?: Record<string, unknown> };
}
export type Viewport = typeof VIEWPORTS[number];
const isViewport = (value: unknown): value is Viewport => VIEWPORTS.some(viewport => viewport === value);

export function validateViewport(value: unknown = 'agent') {
  if (!isViewport(value)) throw new SessionProtocolError('INVALID_VIEWPORT', {}, { path: 'viewport', expectedValues: VIEWPORTS });
  return value;
}
type DiskState = { mtimeMs: number; size: number };

/** Browser File timestamps expose only whole milliseconds. */
export function sameFileDiskState(a: DiskState, b: DiskState) {
  return a.size === b.size && Math.floor(a.mtimeMs) === Math.floor(b.mtimeMs);
}

export function validateBinding(binding: unknown) {
  if (!object(binding) || typeof binding.bindingId !== 'string' || !binding.bindingId
    || (binding.owner !== 'browser' && binding.owner !== 'cli') || typeof binding.displayName !== 'string') {
    throw new SessionProtocolError('INVALID_FILE_BINDING', {}, { path: !object(binding) ? '' : typeof binding.bindingId !== 'string' || !binding.bindingId ? 'bindingId' : !['browser', 'cli'].includes(String(binding.owner)) ? 'owner' : 'displayName' });
  }
  if (!object(binding.diskState) || !finite(binding.diskState.mtimeMs) || !integer(binding.diskState.size) || binding.diskState.size < 0
    || (binding.owner === 'browser' && binding.cliPath !== undefined)) {
    throw new SessionProtocolError('INVALID_FILE_BINDING', {}, { path: binding.owner === 'browser' && binding.cliPath !== undefined ? 'cliPath' : !object(binding.diskState) ? 'diskState' : !finite(binding.diskState.mtimeMs) ? 'diskState.mtimeMs' : 'diskState.size' });
  }
  const expectedKeys = ['bindingId', 'owner', 'displayName', 'diskState', 'rootLocation', ...(binding.owner === 'cli' ? ['cliPath', 'cliEnvironment'] : [])];
  const unexpectedKeys = Object.keys(binding).filter(key => !expectedKeys.includes(key));
  if (unexpectedKeys.length) throw new SessionProtocolError('INVALID_FILE_BINDING', {}, { path: '', unexpectedKeys, expectedKeys });
  const diskKeys = Object.keys(binding.diskState).filter(key => !['mtimeMs', 'size'].includes(key));
  if (diskKeys.length) throw new SessionProtocolError('INVALID_FILE_BINDING', {}, { path: 'diskState', unexpectedKeys: diskKeys, expectedKeys: ['mtimeMs', 'size'] });
  let rootLocation: { rootId: string; relPath: string } | undefined;
  if (binding.rootLocation !== undefined) {
    const location = binding.rootLocation;
    if (!object(location) || typeof location.rootId !== 'string' || !ROOT_ID_PATTERN.test(location.rootId)) {
      throw new SessionProtocolError('INVALID_FILE_BINDING', {}, { path: 'rootLocation.rootId' });
    }
    const { rootId, relPath } = location;
    if (typeof relPath !== 'string' || failureContext('rootLocation', {}, () => normalizeRelPath(relPath)) !== relPath) {
      throw new SessionProtocolError('INVALID_FILE_BINDING', {}, { path: 'rootLocation.relPath' });
    }
    rootLocation = { rootId, relPath };
  }
  const value = { bindingId: binding.bindingId, displayName: binding.displayName,
    diskState: { mtimeMs: binding.diskState.mtimeMs, size: binding.diskState.size }, ...(rootLocation && { rootLocation }) };
  if (binding.owner === 'cli') {
    if (typeof binding.cliPath !== 'string' || !binding.cliPath.startsWith('/')) throw new SessionProtocolError('INVALID_FILE_BINDING', {}, { path: 'cliPath', expectedType: 'absolute path' });
    const environment = binding.cliEnvironment;
    if (!object(environment) || (environment.id !== null && (typeof environment.id !== 'string' || !/^[a-f0-9]{32}$/.test(environment.id))) || typeof environment.label !== 'string' || !environment.label) {
      throw new SessionProtocolError('INVALID_FILE_BINDING', {}, { path: 'cliEnvironment' });
    }
    return { ...value, owner: 'cli' as const, cliPath: binding.cliPath, cliEnvironment: { id: environment.id as string | null, label: environment.label } };
  }
  const browserBinding: typeof value & { owner: 'browser'; cliPath?: never } = { ...value, owner: 'browser' };
  return browserBinding;
}
type GuardValue<Guard> = Guard extends (value: unknown) => value is infer Value ? Value : never;
type GuardFields<Fields> = { [Key in keyof Fields as undefined extends GuardValue<Fields[Key]> ? never : Key]: GuardValue<Fields[Key]> }
  & { [Key in keyof Fields as undefined extends GuardValue<Fields[Key]> ? Key : never]?: Exclude<GuardValue<Fields[Key]>, undefined> };
const integer = (value: unknown): value is number => Number.isSafeInteger(value);
const finite = (value: unknown): value is number => Number.isFinite(value);
const string = (value: unknown): value is string => typeof value === 'string';
const nonemptyString = (value: unknown): value is string => string(value) && !!value;
type EditAction = typeof EDIT_ACTIONS[number];
const editStep = (value: unknown): value is Record<string, unknown> & { type: EditAction } => object(value) && EDIT_ACTIONS.some(action => action === value.type);
const batchFields = {
  baseRevision: (value: unknown): value is number => integer(value) && value >= 0,
  browserId: string,
  batchId: nonemptyString,
  steps: (value: unknown): value is (Record<string, unknown> & { type: EditAction })[] => Array.isArray(value) && value.every(editStep),
  roundTripMs: (value: unknown): value is number => { editLeaseMs(value); return true; },
} as const;
export type EditBatch = GuardFields<typeof batchFields> & Record<string, unknown>;
function isEditBatch(body: unknown): body is EditBatch {
  if (!object(body)) return false;
  for (const [key, check] of Object.entries(batchFields)) {
    if (!check(body[key])) throw new SessionProtocolError('INVALID_EDIT_BATCH', {}, { path: key === 'steps' && Array.isArray(body.steps) ? 'steps[' + body.steps.findIndex(step => !editStep(step)) + '].type' : key });
  }
  return true;
}
export function validateEditBatch(body: unknown) {
  if (!isEditBatch(body)) throw new SessionProtocolError('INVALID_EDIT_BATCH', {}, { path: '', expectedKeys: Object.keys(batchFields) });
  return body;
}

// Coordinate errors at this wire boundary use the existing selection rejection.
function selectionCoordinate<Arguments extends unknown[], Value>(validate: (...args: Arguments) => Value, ...args: Arguments) {
  try { return validate(...args); }
  catch (error) {
    if (error instanceof CoordinateError) throw new SessionProtocolError('INVALID_SELECTION', {}, error.details);
    throw error;
  }
}

// Coordinates are viewport overlays. Content changes bound them, never restore history coordinates.
const selectionFields = {
  sequenceId: (value: unknown): value is number => integer(value) && value >= 1,
  location: (value: unknown): value is ReturnType<typeof validateModelLocationShape> | null | undefined => {
    if (value != null) failureContext('location', {}, () => selectionCoordinate(validateModelLocationShape, value));
    return true;
  },
  boundary: (value: unknown): value is ReturnType<typeof validateBoundaryShape> | null | undefined => {
    if (value != null) failureContext('boundary', {}, () => selectionCoordinate(validateBoundaryShape, value));
    return true;
  },
  cleavage: (value: unknown): value is FragmentEndpoint | undefined => {
    if(value!==undefined)failureContext('cleavage',{},()=>selectionCoordinate(validateFragmentShape,{left:value,right:value}));
    return true;
  },
  fragment: (value: unknown): value is FragmentSelection | undefined => {
    if (value !== undefined) failureContext('fragment', {}, () => selectionCoordinate(validateFragmentShape, value));
    return true;
  },
  activeEnd: (value: unknown): value is 'start' | 'end' | undefined => value === undefined || value === 'start' || value === 'end',
} as const;
export type ViewportSelection = GuardFields<typeof selectionFields>;
function assertSelection(selection: unknown): asserts selection is ViewportSelection | null | undefined {
  if (selection == null) return;
  if (object(selection) && Object.getPrototypeOf(selection) !== Object.prototype)
    throw new SessionProtocolError('INVALID_SELECTION', {}, { path: '', expectedType: 'plain object' });
  if (!object(selection) || !selectionFields.sequenceId(selection.sequenceId)
    || Object.keys(selection).some(key => !Object.hasOwn(selectionFields, key))
    || selection.cleavage !== undefined && (selection.boundary == null || selection.fragment !== undefined)
    || selection.fragment !== undefined && (selection.location == null || selection.boundary != null)
    || selection.location != null && selection.boundary != null
    || selection.activeEnd !== undefined && (!selectionFields.activeEnd(selection.activeEnd) || selection.location == null)) {
    const unexpectedKeys = object(selection) ? Object.keys(selection).filter(key => !Object.hasOwn(selectionFields, key)) : [];
    throw new SessionProtocolError('INVALID_SELECTION', {}, { path: !object(selection) ? '' : !selectionFields.sequenceId(selection.sequenceId) ? 'sequenceId' : unexpectedKeys.length ? '' : selection.location != null && selection.boundary != null ? 'boundary' : 'activeEnd', unexpectedKeys, expectedKeys: Object.keys(selectionFields) });
  }
  failureContext('', { sequenceId: selection.sequenceId }, () => { selectionFields.location(selection.location); selectionFields.boundary(selection.boundary); selectionFields.fragment(selection.fragment); selectionFields.cleavage(selection.cleavage); });
}

/** A physical cleavage loses its meaning after sequence or terminal-state changes, even at the same length. */
export function selectionAfterMoleculeChange(selection:ViewportSelection|null,before:Molecule|null|undefined,after:Molecule|null|undefined):ViewportSelection|null {
  if(!selection||!selection.fragment&&!selection.cleavage||!before||!after)return selection;
  const changed=before.sequence!==after.sequence||!!before.circular!==!!after.circular
    ||(before.overhang_crick_3prime??0)!==(after.overhang_crick_3prime??0)||(before.overhang_watson_3prime??0)!==(after.overhang_watson_3prime??0)
    ||before.endChemistry?.watson5Prime!==after.endChemistry?.watson5Prime||before.endChemistry?.crick5Prime!==after.endChemistry?.crick5Prime;
  if(!changed)return selection;
  const {fragment:_fragment,cleavage:_cleavage,...ordinary}=selection;return ordinary;
}
/** Canonicalize optional fields without changing coordinates or nested object identities. */
export function normalizeViewportSelectionFields(input: unknown): ViewportSelection | null {
  assertSelection(input);
  if (input == null) return null;
  // Shape validation rejects unknown fields. Do not serialize: invalid JSON must still fail.
  const entries = Object.entries(input);
  return entries.some(([, value]) => value === undefined)
    ? Object.fromEntries(entries.filter(([, value]) => value !== undefined)) as ViewportSelection : input;
}

export function normalizeViewportSelection(input: unknown, geometry: CoordinateContext | null | undefined, previousGeometry = geometry) {
  const selection = normalizeViewportSelectionFields(input);
  if (selection == null || !geometry || geometry.length < 1) return null;
  const { length, circular } = geometry;
  if (selection.fragment) {
    const projected = selectionCoordinate(fragmentGeometry, selection.fragment, previousGeometry ?? geometry);
    const span = selection.location?.parts[0]?.span;
    if (!span || span.start !== projected.union.start || span.end !== projected.union.end || selection.location?.parts.length !== 1) throw new SessionProtocolError('INVALID_SELECTION', {}, { path: 'location', expected: projected.union });
    if (previousGeometry?.length !== length || previousGeometry?.circular !== circular) return normalizeViewportSelection({ sequenceId: selection.sequenceId, location: selection.location, boundary: null, activeEnd: selection.activeEnd }, geometry, previousGeometry);
    return selection;
  }
  if(selection.cleavage){
    const endpoint=selection.cleavage,context=previousGeometry??geometry;
    selectionCoordinate(validateBoundary,endpoint.top,context);selectionCoordinate(validateBoundary,endpoint.bottom,context);
    if(!selection.boundary||![endpoint.top.position,endpoint.bottom.position].includes(selection.boundary.position))throw new SessionProtocolError('INVALID_SELECTION',{}, {path:'cleavage'});
    if(previousGeometry?.length!==length||previousGeometry?.circular!==circular)return normalizeViewportSelection({sequenceId:selection.sequenceId,location:null,boundary:selection.boundary},geometry,previousGeometry);
  }
  let location = selection.location ?? null, boundary = selection.boundary ?? null;
  const previousContext = location || boundary ? selectionCoordinate(validateContext, previousGeometry) : geometry;
  if (boundary) {
    failureContext('boundary', { sequenceId: selection.sequenceId }, () => selectionCoordinate(validateBoundary, boundary, previousContext));
    if (boundary.position > length) boundary = { position: length };
  }
  if (location) {
    failureContext('location', { sequenceId: selection.sequenceId }, () => selectionCoordinate(validateLocation, location, previousContext));
    if (location.parts.length !== 1 || !location.parts[0].span || rangeLength(location, previousContext) === 0) {
      throw new SessionProtocolError('INVALID_SELECTION', {}, { path: 'location.parts', sequenceId: selection.sequenceId, expectedLength: 1 });
    }
    const part = location.parts[0], span = part.span, previousLength = previousContext.length;
    if (!circular && span.end > previousLength) location = null;
    else {
      const start = Math.min(span.start, length - 1);
      const fullTurn = circular && previousContext.circular && rangeLength(span, previousContext) === previousLength;
      const endpoint = span.end > previousLength ? span.end - previousLength : span.end;
      let end = fullTurn ? start + length : Math.min(endpoint, length);
      if (circular && end <= start) end += length;
      if (start !== span.start || end !== span.end) location = { ...location, parts: [{ ...part, span: { start, end } }] };
      selectionCoordinate(validateLocation, location, geometry);
    }
  }
  const activeEnd = location ? selection.activeEnd : undefined;
  if (location === selection.location && boundary === selection.boundary && activeEnd === selection.activeEnd) return selection;
  return { sequenceId: selection.sequenceId, location, boundary, ...(activeEnd === undefined ? {} : { activeEnd }) };
}

const selectionRequestFields = {
  documentKey: string,
  selection: (value: unknown): value is ViewportSelection | null => {
    if (!(value === null || object(value))) return false;
    failureContext('selection', {}, () => assertSelection(value)); return true;
  },
  viewport: (value: unknown): value is Viewport | undefined => { validateViewport(value); return true; },
} as const;
export type SelectionRequest = GuardFields<typeof selectionRequestFields> & Record<string, unknown>;
function isSelectionRequest(body: unknown): body is SelectionRequest {
  if (!object(body) || !selectionRequestFields.documentKey(body.documentKey) || !(body.selection === null || object(body.selection))) return false;
  selectionRequestFields.viewport(body.viewport);
  if (!selectionRequestFields.selection(body.selection)) return false;
  if ((body.viewport ?? 'agent') === 'agent' && body.selection?.activeEnd !== undefined) return false;
  return true;
}
export function validateSelection(body: unknown) {
  if (!isSelectionRequest(body)) throw new SessionProtocolError('INVALID_SELECTION', {}, { path: !object(body) ? '' : typeof body.documentKey !== 'string' ? 'documentKey' : object(body.selection) && body.selection.activeEnd !== undefined ? 'selection.activeEnd' : 'selection' });
  return body;
}
export type FileBinding = ReturnType<typeof validateBinding>;
