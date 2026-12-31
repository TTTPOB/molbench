// Shared operation metadata for the browser runtime and the local bridge.
// Pure data only: apps/bridge/server.ts imports this file from Node, so it must not
// import runtime code or reference browser/Node globals. Dependency-free constants
// are allowed so help and requests share defaults. Operation-specific wire
// validation uses these declarations in commands.ts; semantic combinations stay
// with their existing business preparers.
//
// Policy fields:
// - readOnly: the operation declares that it does not write project content (clients classify commands by it); the content revision itself comes from the published baseState.
// - waitsForHumanEdits: session gates this candidate/content/history command while human edit batches are pending.
// - flushHumanEdits: only file writes may request and await batches: always for save, save for close --save.
// - inspection: the command does not set the canvas busy/inert while running.
// - publishesAgentAnalysis: session publishes the latest Agent result to its document viewport until content revision changes.
// - timeout: 'command' is ordinary work, 'calculation' allows algorithms, 'interaction' allows a human file choice.
// - projectChange: prepared as one ordinary kind:'project' candidate.
// - molecule: false rejects the operation inside an independent DNA document.
// - skipsDescriptionGate: may run while the project description draft is uncommitted.
// - compositionRead: may run while native IME composition is active.
// - documentScoped: may explicitly read a non-active opened document.
// - documentFree: needs no documentKey at all.
// - workspaceScoped: its baseRevision is the workspace revision (open/close/activate/cross-document reads), not one document's content revision.
// - params: operation-specific raw kinds, presence and nullability, in addition to COMMON_PARAMS.
// - deletion: the command can remove current content or history; the CLI accepts --dry-run only for these.
// - dryRun: how a dry run reports it: 'preview' (run this preview, print the candidate impact, discard it),
//   'previewDraft' (preview the draft confirmation it would commit), 'field' (send the declared dryRun
//   field; the command prepares nothing to discard).
//
// Help fields (display only: no client classifies or validates by them):
// - summary: one sentence for the grouped command list and the command help.
// - group: one of COMMAND_GROUPS ids.
// - oneOf: at-least-one semantic hints; required options derive from params declarations.
// - params: per-field help that overrides PARAM_HELP for this command.
// - notes: extra short lines a caller needs (limits, conventions, side effects).
// - coordinates: base-coordinate convention when the command takes a range.
// - examples: 1-2 complete invocations.
// - result: shape of the default (non---json) output.
// - errors: stable codes worth handling by name, with the next step.
// - candidates: true when the result carries commitCandidate ids; 'workspace' for
//   open/new previews, whose candidates are confirmed by id alone.

import { PRIMER_BINDING_DEFAULTS } from './primerBindingDefaults.ts';
import type { Boundary, Location, PrimerSettings, ReferencePosition, ReferenceReadPackage, Revision, Span } from './schema.generated.ts';

export type MessageParameterValues = { Boundary: Boundary; Location: Location; PrimerSettings: PrimerSettings; ReferencePosition: ReferencePosition; ReferenceReadPackage: ReferenceReadPackage; Revision: Revision; Span: Span };
export type ParameterKind = 'string' | 'number' | 'boolean' | 'object' | 'array' | 'number[]' | 'string[]' | keyof MessageParameterValues;
export type ParameterSpec = Readonly<{ kind: ParameterKind; required: boolean; nullable: boolean; format?: 'path' }>;
const optional = <const Kind extends ParameterKind>(kind: Kind) => Object.freeze({ kind, required: false, nullable: false } as const);
const required = <const Kind extends ParameterKind>(kind: Kind) => Object.freeze({ kind, required: true, nullable: false } as const);
const nullableOptional = <const Kind extends ParameterKind>(kind: Kind) => Object.freeze({ kind, required: false, nullable: true } as const);
export const COMMON_PARAMS = Object.freeze({ label: optional('string'), actor: optional('string'), baseState: nullableOptional('Revision'), documentKey: optional('string') });

/** Shared option help. Operations may override a field in record.help.params. */
export const PARAM_HELP = Object.freeze({
  detachReference: { example: 'true', description: 'Detach the reference in the same history step as the edit.' },
  label: { example: 'assembly A', description: 'Label kept with the preview/candidate (optional).' },
  actor: { example: 'human', description: 'Actor recorded in history; defaults to agent.' },
  baseState: { description: 'Optional. Pins the command to a specific document version (baseState); the CLI fills it in automatically.' },
  documentKey: { example: 'project', description: 'Opened document key; the CLI fills it from --doc or "molbench use".' },
  sequenceId: { example: '1', description: 'Material/sequence id in the addressed document.' },
  sequenceIds: { example: '1,2', description: 'Several sequence ids; one request returns one item per sequence.' },
  candidateId: { example: 'candidate-42', description: 'Candidate id returned by a preview.' },
  content: { example: 'full', description: 'How much to return. inspectSequence: meta (identity, length, topology, ends) | annotations (default: meta + features, parts, primers; no bases) | bases (meta + bases) | full (everything, including sequenceData). inspectWorkspace: meta (default) | full. Previews and inspectPreview: meta (default compact candidates) | full (complete business result). Omitted fields are listed in result.omitted with a fetch call.' },
  all: { example: 'true', description: 'Read every material of the addressed document (--doc, or the active document); works for non-active documents without switching the human tab.' },
  previewId: { example: 'preview-7', description: 'previewId returned by a preview that is still retained (not committed or discarded).' },
  targetSourceId: { example: '4', description: 'Fill this unfinished step/material at its existing id instead of branching.' },
  sourceId: { example: '4', description: 'Id of the step/source to read or change.' },
  inputIds: { example: '1,2', description: 'Input material ids, in the order the step lists them.' },
  inputIndex: { example: '0', description: 'Index of the input edge (0-based) to insert before.' },
  primerIds: { example: '4,5', description: 'Primer-library ids used by the operation.' },
  options: { description: 'Backend request options/overrides (query names and values).' },
  formValues: { description: 'Mature form values for the method; field names differ per method (see core API).' },
  params: { description: 'Step parameters recorded on the step.' },
  type: { example: 'PCRSource', description: 'Step type recorded on the new/updated step.' },
  replace: { example: 'false', description: 'Clear old source fields instead of retaining them.' },
  records: { description: 'Native {source,sequence} record pairs to import (inline JSON or @file).' },
  selectedRecords: { example: '0,1', description: 'Indices (0-based) of the records to import; defaults to all.' },
  file: { example: '{"name":"x.gb","contentBase64":"..."}', description: 'File bytes as a JSON descriptor (inline or @file).' },
  files: { description: 'Array of {name,contentBase64} file descriptors.' },
  unsavedContent: { description: 'True for a parsed foreign-format import converted into a new native document; native file opens are clean even without a binding.' },
  name: { example: 'pUC19', description: 'New name.' },
  description: { example: 'Gibson assembly of the insert', description: 'Project description text.' },
  globalPrimerSettings: { description: 'Global primer settings object.' },
  deleteIds: { example: '7', description: 'Primer-library ids to delete.' },
  add: { example: '[{"name":"F","sequence":"ACGT","notes":{"note":["design note"]}}]', description: 'Array of {name:string,sequence:IUPAC-DNA,notes?:text|qualifier-object,oligoFeatures?,endChemistry?:{watson5Prime:"P"|"OH"|"unknown",crick5Prime:"P"|"OH"|"unknown"}}. Names must be unique after trimming; ids are allocated on add.' },
  update: { example: '[{"id":7,"name":"F2"}]', description: 'Array of {id:int,name?,sequence?,notes?,oligoFeatures?,endChemistry?}; omitted fields retain their values. Same field shapes as add. Physical sequence and endChemistry update the same id; committing changes to used inputs requires confirmAffectedSteps and marks consumers pending.' },
  templates: { description: 'Design templates: [{sequenceId, span?|location?, strand?, amplify?}]; omit both to use the complete template.' },
  spacers: { description: 'Design spacers/overhang inputs.' },
  request: { description: 'Explicit algorithm request payload instead of the convenient fields.' },
  primerId: { example: '7', description: 'Primer-bank id of the candidate being edited.' },
  change: { example: '{"name":"F2","sequence":"ACGT"}', description: 'Candidate edit: {name, sequence, notes?, oligoFeatures?}.' },
  primerChange: { description: 'Primer edit payload for a draft edit.' },
  sequence: { example: 'ACGT', description: 'Bases to insert/replace, or a complete sequence for a manual material.' },
  span: { example: '{"start":4,"end":14}', description: 'Unrolled 0-based half-open Span {start,end}. At N=10, 4..14 is one full turn; start>end is invalid.' },
  boundary: { example: '{"position":0}', description: 'Interbase Boundary {position}; 0 is before the first base, N is after the last on linear DNA.' },
  location: { example: '{"operator":"join","parts":[{"span":{"start":0,"end":4},"strand":1}]}', description: 'Ordered Location {operator:"join"|"order",parts:[{span|boundary,strand:1|-1|0}]}; no sorting or deduplication; losslessly mergeable origin-adjacent join parts must use one unrolled Span. Empty parts means an empty Location.' },
  events: { example: '[{"kind":"splice","boundary":{"position":5},"insert":"NNNN"}]', description: 'Nonempty ordered edit events. Each event uses coordinates in the preceding result. Event kinds: splice {span:nonempty Span|boundary:Boundary,insert:string|canonicalMolecule,strand?}; extract {span,strand?,options?:{excludeCollections?:AnnotationCollection[],excludePartialAnnotations?:AnnotationCollection[]}}; reverseComplement {}; rotate {boundary}; topology {circular}; annotations {collection,add?:Annotation[],update?:Annotation[],remove?:id[]} is browser-draft-only and rejected for Agent commands (use previewAnnotationChange); ends {endChemistry?,overhang_crick_3prime?,overhang_watson_3prime?}; properties {description:string} is browser-draft-only and rejected for Agent commands. Annotations are complete {id,location,...metadata}; insertions require boundary, never an empty Span. One events group records one fine Undo step.' },
  strand: { example: '-1', description: '1 forward (default) or -1 reverse complement.' },
  query: { example: 'GAATTC', description: 'Search text: a DNA motif or an annotation name.' },
  mode: { example: 'literal', description: 'Search mode: literal | ambiguous | names (default literal).' },
  strands: { example: 'both', description: 'both (default) | forward | reverse.' },
  includeAnnotations: { example: 'features,primers', description: 'Collections: parts | features | primers. Default: all three in mode=names, otherwise []; [] disables annotation-name matching.' },
  left: { example: '{"sequenceId":1}', description: 'Comparison side: {sequenceId, documentKey?, span?, strand?}.' },
  right: { example: '{"sequenceId":2,"strand":-1}', description: 'Comparison side: {sequenceId, documentKey?, span?, strand?}.' },
  fileName: { example: 'read1.ab1', description: 'One attached sequencing-read file name.' },
  fileNames: { example: '["read1.ab1"]', description: 'Several attached file names.' },
  attachmentId: { example: 'att-3', description: 'Attachment id (alternative to a file name).' },
  readSpan: { example: '{"start":0,"end":50}', description: 'Half-open Span on the sequencing read own base axis, not the template axis or raw trace sample index.' },
  includeTrace: { example: 'true', description: 'Include chromatogram/trace values.' },
  kind: { example: 'project', description: 'project | molecule.' },
  envelope: { example: '@project.json', description: 'In-memory project envelope JSON (inline or @file).' },
  cursor: { example: '2', description: 'History cursor index (0 = baseline).' },
  changes: { example: '[{"sequenceId":1,"upsert":[{"id":"f-new","collection":"features","name":"insert","location":{"operator":"join","parts":[{"span":{"start":0,"end":10},"strand":1}]}}]}]', description: 'Array of {sequenceId, removeIds?:string[], upsert?:Annotation[], select?:{collection?,type?,primerId?:"none"|"any"|<library id>}}. Annotation:{id:string,location:Location,collection?,name?,type?,notes?,primerId?}; direction belongs only to location.parts[].strand. Collections: features | parts | primers | warnings | assemblyPieces | lineageAnnotations. New ids require collection; existing ids replace the whole annotation in its current collection. select removes matching stored annotations and cannot accompany upsert. Primer ids must already exist.' },
  fragments: { example: '[{"sequenceId":1,"span":{"start":0,"end":50},"strand":1},{"sequenceId":2,"strand":-1}]', description: 'At least two opened-material references: [{sequenceId:int,span?:{start,end},strand?:1|-1}]. Default span is the complete sequence; default strand is 1. Ranges are 0-based half-open (a circular span may cross the origin with end>N). DNA is resolved from sequenceId, never from an inline sequence field.' },
  inputSequenceIds: { example: '1,2', description: 'Material ids whose ends should be joined in order.' },
  primers: { example: '[{"name":"F","sequence":"ACGT"}]', description: 'Primer inputs: [{name?, sequence}].' },
  minimum3PrimeMatch: { example: String(PRIMER_BINDING_DEFAULTS.minimum3PrimeMatch), description: `Minimum 3-prime match length (default ${PRIMER_BINDING_DEFAULTS.minimum3PrimeMatch}).` },
  minimum5PrimeMatch: { example: 'null', description: `Minimum 5-prime match length (default ${PRIMER_BINDING_DEFAULTS.minimum5PrimeMatch}); null disables this end constraint.` },
  allowIsolatedMismatch: { example: 'false', description: `Allow an isolated mismatch in the annealed region (default ${PRIMER_BINDING_DEFAULTS.allowIsolatedMismatch}).` },
  minTm: { example: '58', description: `Minimum melting temperature in degrees Celsius (default ${PRIMER_BINDING_DEFAULTS.minTm}).` },
  settings: { description: 'Thermodynamic settings: {primer_dna_conc?:nM, primer_salt_monovalent?:mM, primer_salt_divalent?:mM, primer_dntp_conc?:mM}. Defaults to the project globalPrimerSettings; omitted settings fields use algorithm defaults.' },
  hiddenFeatureTypes: { example: 'CDS,ori', description: 'Feature types to hide; pass [] to show everything.' },
  replacements: { description: 'Replacement map keyed by source id (templates and new material); see core API.' },
  targetSequenceId: { example: '4', description: 'Material whose ancestry defines the rebuild target.' },
  allowTruncate: { example: 'true', description: 'Agent commit only: consent to discard committed redo at a clean save point (CLI: --allow-truncate).' },
  allowTrim: { example: 'true', description: 'Agent commit only: consent to trim the oldest history steps at a clean save point (CLI: --allow-trim).' },
});

/** Workflow groups in display order; operations name their group in help.group. */
export const COMMAND_GROUPS = Object.freeze([
  Object.freeze({ id: 'read', title: 'Read', summary: 'Read workspace facts, sequences, verification reads and comparisons. No content changes.' }),
  Object.freeze({ id: 'draft', title: 'Shared draft edits', summary: 'Edit the addressed document through its shared draft: beginDraft, applyEdit, then confirmDraft or cancelDraft.' }),
  Object.freeze({ id: 'preview', title: 'Preview a change, then commit', summary: 'Each preview prepares candidates and changes nothing; commitCandidate confirms one, discardPreview drops it.' }),
  Object.freeze({ id: 'project', title: 'Steps and project', summary: 'Shape the construction graph, primer bank and project metadata; each command is a project-candidate preview.' }),
  Object.freeze({ id: 'files', title: 'Files', summary: 'Convert sequence files, open native projects/molecules or export them; open previews are workspace-level.' }),
]);

/** Authoritative documents the help links to instead of copying. */
export const HELP_DOCS = Object.freeze({
  api: 'packages/core/API.md',
  bridge: 'apps/bridge/README.md',
  format: 'packages/core/FORMAT.md',
});

const defaults = { readsProjectReferences: false, publishesAgentAnalysis: false, waitsForHumanEdits: false, readOnly: false, inspection: false, timeout: 'command', projectChange: false, molecule: true, skipsDescriptionGate: false, compositionRead: false, documentScoped: false, documentFree: false, workspaceScoped: false, deletion: false, dryRun: 'preview', params: {}, help: null } as const;

export const OPERATIONS = Object.freeze({
  convert: Object.freeze({ ...defaults, readOnly: true, documentFree: true, workspaceScoped: true, timeout: 'calculation', params: {
    path: { ...optional('string'), format: 'path' }, out: { ...optional('string'), format: 'path' }, force: optional('boolean'),
    file: required('object'), kind: required('string'), record: optional('number'),
  }, help: {
    summary: 'Convert a GenBank, FASTA, SnapGene or other supported sequence file to .mbmol or .mbproj.', group: 'files',
    params: { path: { description: 'Input sequence file on the CLI host.' }, out: { description: 'New .mbmol (one record) or .mbproj (all records as starting materials) file.' },
      record: { description: 'Convert only this record, numbered from 1. Required for multi-record input to .mbmol.' },
      force: { description: 'Replace an existing output unless bound to an open document.' },
      file: { description: 'Wire input {name,contentBase64} read from --path.' }, kind: { description: 'Wire output kind: molecule or project, from --out.' } },
    notes: ['Requires a workspace connection but no open document or browser. Does not open or modify any document.'],
    examples: ['molbench convert --path ./sample.gb --out ./sample.mbmol', 'molbench convert --path ./records.fasta --out ./records.mbproj',
      'molbench convert --path ./records.fasta --record 2 --out ./second.mbmol'],
    result: 'Output path, kind, bytes, input record count, selected record (if specified) and any import warnings.',
  } } as const),
  open: Object.freeze({ ...defaults, readOnly: true, documentFree: true, workspaceScoped: true, params: { path: { ...optional('string'), format: 'path' }, file: optional('object'), envelope: optional('object'), binding: optional('object'), name: optional('string'), unsavedContent: optional('boolean') }, help: {
    summary: 'Open a native file from the CLI host, reusing an already opened file.', group: 'files',
     params: { path: { example: './build.mbproj', description: 'Native .mbproj/.mbmol path, read by the CLI and sent with its absolute source path.' }, file: { description: 'Wire payload {name,path,contentBase64,diskState:{mtimeMs,size}}; the CLI reads the file and its disk state from --path.' } },
    examples: ['molbench open --path ./build.mbproj'], result: '--json result: {documentKey, reused}. reused is true when switching to an already open document with its unsaved work intact.',
    notes: ['CLI open requires --path; HTTP callers supply file or envelope instead. For other sequence files, run molbench convert first.', 'If the file is already open, Open switches to that document instead of opening a copy.'],
  } } as const),
  save: Object.freeze({ ...defaults, waitsForHumanEdits: true, flushHumanEdits: 'always', timeout: 'interaction', params: { saveAs: optional('boolean'), path: { ...optional('string'), format: 'path' }, force: optional('boolean'), cliPathSave: optional('boolean'), descriptionHistoryCandidateId: optional('string') }, help: {
    summary: 'Save the document to its bound file or choose a new destination.', group: 'files',
    params: { saveAs: { example: 'true', description: 'Open a save-as in the browser, where the user chooses the new location.' },
      path: { example: './build.mbproj', description: 'Save an unbound or CLI-bound document on this CLI host: .mbproj for a project, .mbmol for a standalone molecule.' },
      force: { example: 'true', description: 'Allow replacing an existing --path destination, other than a file bound to another open document.' } },
    notes: ['An in-place CLI save checks for disk changes. Pass --overwrite-changed to overwrite for this save only. An unbound document without --path needs the browser online to choose its first save location.', 'No download fallback. Pending DNA/description drafts must be resolved first. A successful save only marks the exported history entry saved; edits received meanwhile remain dirty.'],
    examples: ['molbench save --doc <documentKey> --json', 'molbench save --doc <documentKey> --path ./build.mbproj'], result: 'Returns documentKey, fileName, savedBaseState, savedHistoryEntryId and the current dirty state.',
    errors: {
      DOCUMENT_FILE_NOT_BOUND: 'Use a browser with File System Access and choose a save path there; export remains an unbound copy.',
      DOCUMENT_FIRST_SAVE_CANCELLED: 'the human cancelled; the document remains open and unsaved. Retry save when ready.',
      DOCUMENT_FIRST_SAVE_TIMEOUT: 'no save path was chosen within 270 s; retry save when the human is ready.',
      DOCUMENT_SAVE_NOT_CURRENT: 'new input arrived during saving; resolve/save it before closing.',
      BROWSER_REQUIRED: 'open the workbench page to save browser-owned or unbound files.',
      CLI_SAVE_WRITE_FAILED: 'the CLI could not write its bound path; fix filesystem access and retry. The save point is unchanged.',
    },
  } } as const),
  export: Object.freeze({ ...defaults, readOnly: true, skipsDescriptionGate: true, params: { format: optional('string'), out: { ...optional('string'), format: 'path' }, force: optional('boolean'), kind: optional('string'), sequenceId: optional('number'),
    textMode: optional('string'), width: optional('number'), language: optional('string') }, help: {
    summary: 'Write an export copy on the CLI host without changing save state or file binding.', group: 'files',
    params: { format: { example: 'native', description: 'native | genbank | fasta | primers | svg. SVG exports a full map without a browser.' },
      out: { example: './copy.mbproj', description: 'Destination on the CLI host; not forwarded to the browser.' },
      force: { example: 'true', description: 'Allow replacing an existing destination file (default false).' },
      kind: { example: 'linear', description: 'SVG: linear | circular (required). Native: project | molecule (defaults to document kind).' },
      textMode: { example: 'paths', description: 'SVG only, required. text: searchable, editable text with an embedded font subset; readers may substitute fonts. paths: fixed outlines, not editable as text.' },
      width: { example: '1000', description: 'SVG width in whole CSS pixels (minimum 160, default 1000). Height includes the full legend.' },
      language: { example: 'zh', description: 'SVG captions: zh (default) | en. Material and annotation names are unchanged.' } },
    notes: ['CLI export requires --out and --format; HTTP callers may omit format for native output.', 'GenBank/FASTA, SVG and native molecule exports require --sequenceId.',
      'SVG uses confirmed session content including unsaved edits. Resolve drafts first. Uses default map layers, not browser filters, cut sites, source colors or selection.', 'GenBank exports strip internal molbench_ qualifiers. Export never marks saved.'],
    examples: ['molbench export --doc <documentKey> --out ./copy.mbproj --format native', 'molbench export --doc <documentKey> --out ./dna.gb --format genbank --sequenceId 1',
      'molbench export --doc <documentKey> --sequenceId 1 --format svg --kind linear --textMode text --out ./linear.svg',
      'molbench export --doc <documentKey> --sequenceId 1 --format svg --kind circular --textMode paths --width 800 --out ./circle.svg'],
    result: 'local output path, format and bytes written; the CLI does not print base64.',
    errors: {
      CLI_EXPORT_EXISTS: 'choose another --out or explicitly pass --force.',
      EXPORT_FORMAT_REQUIRED: 'use native, genbank, fasta, primers or svg.',
      ANALYSIS_SEQUENCE_REQUIRED: 'pass sequenceId for sequence exports.',
    },
  } } as const),
  closeDocument: Object.freeze({ ...defaults, waitsForHumanEdits: true, flushHumanEdits: 'save', timeout: 'interaction', workspaceScoped: true, deletion: true, dryRun: 'field', params: { viewKey: optional('string'), save: optional('boolean'), discard: optional('boolean'), dryRun: optional('boolean') }, help: {
    summary: 'Close an explicitly addressed document or view; never default to the visible tab.', group: 'files',
    params: { viewKey: { example: 'project:sequence:1', description: 'Close this exact view. A root view closes its whole document; a material view closes only that view. Optional --doc must name its owner.' }, save: { example: 'true', description: 'Save (asking the human for a first browser path if needed), then close only after a successful receipt.' },
      discard: { example: 'true', description: 'Drop unsaved changes and close; --dry-run reports what would be lost.' } },
    notes: ['Pass --doc <owner> (or molbench use) to close the whole document, or --viewKey to close one explicit view. Neither target means rejection, not the current view.', 'CLI spelling: close-document. Clean documents need neither flag; --save and --discard are mutually exclusive.', 'No binding: --save asks the human to choose a native path; cancellation or failure keeps the document open.'],
    examples: ['molbench close-document --doc <documentKey>', 'molbench close-document --doc <documentKey> --save', 'molbench close-document --doc <documentKey> --discard --dry-run'],
    result: 'closed documentKey and viewKey; dry run returns deletionImpact/historyImpact without closing.',
    errors: {
      DOCUMENT_CLOSE_TARGET_REQUIRED: 'pass --doc <owner> or --viewKey <viewKey>; the visible view is never an implicit close target.',
      DOCUMENT_VIEW_MISMATCH: 'the view must belong to the owner named by --doc.',
      DOCUMENT_HAS_UNSAVED_INPUT: 'choose --save or --discard after reviewing the listed input.',
      DOCUMENT_FILE_NOT_BOUND: 'Use a browser with File System Access and choose a save path there; export remains an unbound copy.',
      DOCUMENT_FIRST_SAVE_CANCELLED: 'the human cancelled; the document remains open and unsaved. Retry save when ready.',
      DOCUMENT_FIRST_SAVE_TIMEOUT: 'no save path was chosen within 270 s; retry save when the human is ready.',
    },
  } } as const),
  activateDocument: Object.freeze({ ...defaults, readOnly: true, workspaceScoped: true, params: { viewKey: optional('string'), sequenceId: optional('number') }, help: {
    params: { viewKey: { example: 'project:sequence:1', description: 'Optional view tab key; if combined with sequenceId it must address that material in this document.' },
      sequenceId: { example: '1', description: 'Activate this project material at its current version. Without viewKey, reuse its tab or create one.' } },
    summary: 'Activate an opened document or a material view in the browser.',
    group: 'project',
    notes: ['With neither viewKey nor sequenceId, activate the addressed document tab.', 'A nonexistent sequenceId or a viewKey/owner/material mismatch is rejected without changing the active view.'],
    examples: ['molbench activateDocument --doc dna:1', 'molbench activateDocument --doc <documentKey> --sequenceId 1'],
    result: 'Returns the activated documentKey and viewKey; --json also includes the full command response.',
    errors: {
      DOCUMENT_SESSIONS_NO_DOCUMENT: 'choose an opened document from /state.',
      DOCUMENT_VIEW_MISMATCH: 'read /state and choose a matching document, viewKey and sequenceId.',
      SEQUENCE_NOT_FOUND: 'choose a sequenceId present in the addressed document.',
      ANALYSIS_SEQUENCE_REQUIRED: 'pass sequenceId to create a material view.',
    },
  } } as const),
  analyzeJunctions: Object.freeze({ ...defaults, publishesAgentAnalysis: true, readOnly: true, skipsDescriptionGate: true, compositionRead: true, params: { fragments: optional('array'), inputSequenceIds: optional('number[]'), options: optional('object') }, help: {
    summary: 'Check how fragments would join (terminal overlaps and junction chemistry).',
    group: 'read', oneOf: [['fragments', 'inputSequenceIds']],
    examples: ['molbench analyzeJunctions --fragments \'[{"sequenceId":1},{"sequenceId":2}]\''],
    result: 'junction candidates with overlap length/type; --json returns the complete result.',
    errors: {
      OVERLAP_FRAGMENTS_REQUIRED: 'provide at least two fragments.',
      INVALID_MINIMAL_HOMOLOGY: 'options.minimal_homology must be a positive integer.',
      INVALID_RANGE: 'give nonempty 0-based half-open ranges within each material.',
      INVALID_STRAND: 'use 1 or -1.',
      ANALYSIS_SEQUENCE_REQUIRED: 'pass --fragments or --inputSequenceIds with explicit ids.',
    },
  } } as const),
  applyEdit: Object.freeze({ ...defaults, waitsForHumanEdits: true, params: { sequenceId: required('number'), events: optional('array'), primerChange: optional('object') }, help: {
    summary: 'Record one effective edit in the shared draft (one fine Undo step).',
    group: 'draft',  oneOf: [['events', 'primerChange']],
    notes: ['Opens the shared draft automatically when none is open.', 'Each document keeps its own shared draft when you switch documents; resolve the draft before committing project candidates.'],
    examples: ['molbench applyEdit --doc dna:1 --sequenceId 1 --events \'[{"kind":"splice","boundary":{"position":5},"insert":"NNNN"}]\'', 'molbench applyEdit --doc dna:1 --sequenceId 1 --events \'[{"kind":"splice","boundary":{"position":0},"insert":"N"},{"kind":"splice","span":{"start":2,"end":3},"insert":""}]\''],
    result: 'the addressed document summary after the edit; --json returns the complete state.',
    errors: {
      WORKBENCH_COMMANDS_INVALID_COMBINED_PRIMER_CHANGE: 'pass either events or primerChange, not both.',
      COORDINATE_INVALID_BOUNDARY: 'pass a Boundary with an integer position from 0 through N.',
      FEATURE_EDIT_UNSUPPORTED: 'use previewAnnotationChange to edit annotations.',
    },
  } } as const),
  beginDraft: Object.freeze({ ...defaults, waitsForHumanEdits: true, params: { sequenceId: required('number') }, help: {
    summary: 'Open the shared draft on the addressed document.',
    group: 'draft',
    notes: ['Changes content, so it needs --doc or a document recorded with "molbench use".'],
    examples: ['molbench beginDraft --doc dna:1 --sequenceId 1'],
    result: 'document summary with mode "draft".',
    errors: {
      DRAFT_ACTIVE: 'continue or resolve the existing draft.',
      ANALYSIS_SEQUENCE_REQUIRED: 'pass an existing --sequenceId.',
    },
  } } as const),
  cancelDraft: Object.freeze({ ...defaults, waitsForHumanEdits: true, skipsDescriptionGate: true, deletion: true, dryRun: 'field', params: { dryRun: optional('boolean') }, help: {
    summary: 'Discard the shared draft; the document content stays unchanged.',
    group: 'draft',
    notes: ['--dry-run reports which edits would be discarded (titles and counts) and leaves the draft unchanged.'],
    examples: ['molbench cancelDraft --doc <documentKey>', 'molbench cancelDraft --doc <documentKey> --dry-run'],
    result: 'the document summary (baseState); a dry run returns the discarded-step report instead.',
    errors: {
      NO_DRAFT: 'there is no draft to discard.',
    },
  } } as const),
  checkDesign: Object.freeze({ ...defaults, publishesAgentAnalysis: true, readOnly: true, timeout: 'calculation', skipsDescriptionGate: true, compositionRead: true, params: { sequenceId: required('number'), primers: optional('array'), primerIds: optional('number[]'), minimum3PrimeMatch: optional('number'), allowIsolatedMismatch: optional('boolean'), minimum5PrimeMatch: nullableOptional('number'), minTm: optional('number'), settings: optional('PrimerSettings'), request: optional('object'), options: optional('object') }, help: {
    summary: 'Check primers against a template: binding, Tm and heterodimer.',
    group: 'read',  oneOf: [['primers', 'primerIds']],
    examples: ['molbench checkDesign --sequenceId 1 --primerIds 4,5', 'molbench checkDesign --sequenceId 1 --primers \'[{"name":"F","sequence":"ACGT"}]\''],
    result: 'one row per primer with binding status and search-site count.',
    errors: {
      WORKBENCH_COMMANDS_INVALID_PRIMERS: 'pass nonempty primers or existing primerIds.',
      INVALID_TERMINAL_MATCH_LENGTH: 'terminal match lengths must be positive integers; minimum5PrimeMatch may be null.',
      INVALID_BINDING_MIN_TM: 'minTm must be a finite number.',
      BINDING_COMPLETE_TEMPLATE_REQUIRED: 'choose a material with complete DNA.',
      PRIMER_TEMPLATE_IDENTITY_MISMATCH: 'check against the template recorded by the primer footprint.',
      PRIMER_SEGMENTATION_MISMATCH: 'the recorded footprint does not match the full oligo; inspect the primer.',
      WORKBENCH_COMMANDS_TEMPLATE_CHANGED: 'the template changed during calculation; run the check again.',
      ANALYSIS_SEQUENCE_REQUIRED: 'pass --sequenceId.',
    },
  } } as const),
  commitCandidate: Object.freeze({ ...defaults, waitsForHumanEdits: true, params: { candidateId: required('string'), confirmAffectedSteps: optional('boolean'), allowTruncate: optional('boolean'), allowTrim: optional('boolean') }, help: {
    summary: 'Confirm a candidate from the current preview and make it current.',
    group: 'preview',
    params: {
      allowTruncate: { example: 'true', description: 'Agent commit only: consent to discard committed redo at a clean save point. CLI: --allow-truncate.' },
      allowTrim: { example: 'true', description: 'Agent commit only: consent to trim the oldest history steps at a clean save point. CLI: --allow-trim.' },
    },
    notes: ['Use the positional form "molbench commit <candidateId>" or --candidateId.', 'The CLI sends the addressed document baseState; if the document changed after the preview the commit fails instead of guessing.', 'For workspace open and new-project candidates, pass the candidate id without --doc.', 'An Agent commit never prompts a human. If it would discard redo or trim history, it fails immediately and states the cost; it proceeds only with the matching flag (--allow-truncate / --allow-trim) on a saved project with no unsaved input. The browser page shows its own confirmation dialog instead.'],
    examples: ['molbench commit candidate-42 --doc <documentKey>'],
    result: '--json result includes {documentKey, baseState, outputIds}. documentKey identifies the destination document, which may differ from the preview source. outputIds lists created or replaced DNA IDs in production order (file record order for imports), or [] for annotation-only, library-only and workspace open/new commits.',
    errors: {
      REPLAY_EXPORT_SEPARATE_FILE: 'export the replay candidate as a separate native file instead of committing it.',
      WORKBENCH_COMMANDS_STALE_CANDIDATES: 'the preview is stale; preview again and commit the new candidateId.',
      MATERIAL_RECORD_REQUIRED: 'select at least one imported record before committing.',
      REDO_TRUNCATION_REQUIRED: 'redo to the newest entry, or save the project and retry with --allow-truncate if discarding redo is approved.',
      HISTORY_CAPACITY_REQUIRED: 'save the project with molbench save, then retry with --allow-trim if trimming the oldest steps is approved.',
      HISTORY_CONSENT_REQUIRES_SAVED_PROJECT: 'save the project (molbench save) and clear pending input, then retry.',
    },
  } } as const),
  compareSequences: Object.freeze({ ...defaults, readOnly: true, timeout: 'calculation', documentFree: true, workspaceScoped: true, params: { left: required('object'), right: required('object') }, help: {
    summary: 'Align two sequences or ranges and report differences in their original coordinates.',
    group: 'read',
    notes: ['Each side names its own sequence and document; the CLI never guesses one side.'],
    examples: ['molbench compareSequences --left \'{"sequenceId":1}\' --right \'{"sequenceId":2,"strand":-1}\''],
    result: 'equivalent flag, difference count/groups and alignment column count; --json returns the diff.',
    errors: {
      DOCUMENT_NOT_OPEN: 'open the named side document first.',
      ANALYSIS_SEQUENCE_REQUIRED: 'both sides need existing sequenceIds.',
      INVALID_RANGE: 'use valid 0-based half-open ranges.',
      COMPARISON_INVALID_STRAND: 'use 1 or -1.',
      COMPARISON_DNA_REQUIRED: 'choose complete nonempty IUPAC DNA.',
      COMPARISON_PROTEIN_UNSUPPORTED: 'protein comparison is not supported.',
      COMPARISON_ALIGNMENT_INVALID: 'the alignment response is malformed; inspect the service.',
      COMPARISON_SOURCES_REQUIRED: 'pass both --left and --right.',
    },
  } } as const),
  confirmDraft: Object.freeze({ ...defaults, params: { confirmAffectedSteps: optional('boolean'), detachReference: optional('boolean') }, waitsForHumanEdits: true, deletion: true, dryRun: 'previewDraft', help: {
    summary: 'Confirm the shared draft\'s changes into the document.',
    group: 'draft',
    notes: ['--dry-run previews the same candidate and reports what it would remove, then discards it.'],
    examples: ['molbench confirmDraft --doc <documentKey>', 'molbench confirmDraft --doc <documentKey> --dry-run'],
    result: '{baseState, outputIds}: actual DNA outputs after confirmation, including the same ID for an in-place DNA edit; annotation/library-only changes return [].',
    errors: {
      NO_DRAFT: 'begin a draft first.',
      EMPTY_DRAFT: 'make an effective edit before confirming.',
    },
  } } as const),
  updateTaskDraft: Object.freeze({ ...defaults, readOnly: true, inspection: true, skipsDescriptionGate: true, params: { method: optional('string'), targetSourceId: nullableOptional('number'), inputIds: optional('number[]'), parameters: optional('object') }, help: {
    summary: 'Update the document task input and invalidate its current candidates.', group: 'draft',
  } } as const),
  discardTaskDraft: Object.freeze({ ...defaults, readOnly: true, inspection: true, skipsDescriptionGate: true, help: {
    summary: 'Explicitly abandon the document task and its candidates without changing the graph.', group: 'draft',
  } } as const),
  previewTaskDraft: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, skipsDescriptionGate: true, params: { content: optional('string') }, help: {
    summary: 'Compute candidates from the current task draft without creating a node.', group: 'preview', candidates: true,
  } } as const),
  discardPreview: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, skipsDescriptionGate: true, help: {
    summary: 'Drop the pending preview/candidate without changing content.',
    group: 'preview',
    examples: ['molbench discardPreview --doc <documentKey>'],
    result: 'no result (nothing changed).',
  } } as const),
  duplicateProject: Object.freeze({ ...defaults, waitsForHumanEdits: true, workspaceScoped: true, help: {
    summary: 'Copy the current project into a new unsaved tab, with the current scheme as baseline.',
    group: 'project',
    notes: ['Needs the current project tab as --doc; the source project history is untouched.'],
    examples: ['molbench duplicateProject --doc <documentKey>'],
    result: 'the new document key and the workspace summary.',
    errors: {
      DOCUMENT_SESSIONS_RESOLVE_BEFORE_COPY: 'resolve the shared draft before copying.',
      WORKBENCH_CREATE_RUNTIME_UNCOMMITTED_DESCRIPTION: 'save or clear the description draft first.',
    },
  } } as const),
  exportNativeFile: Object.freeze({ ...defaults, readOnly: true, params: { kind: optional('string'), name: optional('string'), sequenceId: optional('number'), candidateId: optional('string') }, help: {
    summary: 'Export a native .mbproj/.mbmol file as base64 content.',
    group: 'files',
    params: { kind: { example: 'project', description: 'project | molecule.' }, sequenceId: { example: '1', description: 'Molecule export: the material to export.' }, candidateId: { example: 'candidate-42', description: 'Export that replay candidate instead of the current project.' }, name: { example: 'build.mbproj', description: 'Exported file name.' } },
    notes: ['The default summary hides the bytes; use --json and pipe .contentBase64 to base64 -d.', 'A molecule export needs an explicit --sequenceId (or --candidateId).'],
    examples: ['molbench exportNativeFile --doc <documentKey> --kind project --json', 'molbench exportNativeFile --doc dna:1 --kind molecule --sequenceId 1 --json'],
    result: 'file name, MIME type and contentBase64.',
    errors: {
      WORKBENCH_FILES_MOLECULE_REQUIRED: 'pass --sequenceId for a molecule export.',
    },
  } } as const),
  inspectSequence: Object.freeze({ ...defaults, readOnly: true, inspection: true, skipsDescriptionGate: true, compositionRead: true, documentScoped: true, params: { sequenceId: optional('number'), sequenceIds: optional('number[]'), span: optional('Span'), strand: optional('number'), content: optional('string'), all: optional('boolean'), annotationIds: optional('string[]') }, help: {
    summary: 'Read one, several or all sequences of an opened document.',
    group: 'read', oneOf: [['sequenceId', 'sequenceIds', 'all']],
    params: {
      span: { example: '{"start":0,"end":20}', description: 'Unrolled half-open Span {start,end}; end may exceed N on circular DNA. Keeps only annotations overlapping the span (template coordinates, not clipped); bases, when requested by content bases|full, cover only the span.' },
      strand: { example: '-1', description: '1 forward (default) or -1 to read the reverse complement.' },
      annotationIds: { example: '["f1","p2"]', description: 'Keep only these ids across features, parts and primers (intersected with --span). Unknown ids are rejected; not allowed with --content meta|bases.' },
    },
    notes: ['Default content is annotations: no bases. Add --content bases or --content full when the bases are needed.', 'List the materials of any opened document with --doc <documentKey> --all --content meta.'],
    coordinates: 'canonical Span/Boundary/Location: unrolled 0-based half-open spans; insertion and cut positions are interbase Boundaries',
    examples: ['molbench inspectSequence --sequenceId 1', 'molbench inspectSequence --doc <documentKey> --all --content meta --json', 'molbench inspectSequence --sequenceId 1 --span \'{"start":0,"end":60}\' --content bases --json'],
    result: 'Default: sequence summary text/table and the human selection (none when absent). JSON with --sequenceId: flat {id, name, length, topology, ends, superseded, selections: {browser, agent}, mode, coordinateConvention, coordinateSystem, ...} plus features/parts/primers (content annotations|full), bases (content bases|full) and sequenceData (content full). JSON with --sequenceIds/--all: {documentKey, sequences: [same flat objects], selections, mode, coordinateConvention, coordinateSystem}. Every content mode includes verificationFiles: [{fileName, attachmentId}] on each sequence. Fields left out by content are listed in omitted: [{path, size, fetch}], where fetch is the call that returns them. Each viewport selection is the current selection or null, not a query range.',
    errors: {
      ANALYSIS_SEQUENCE_REQUIRED: 'pass --sequenceId; the message hint lists this document\'s ids.',
      INSPECT_SEQUENCE_IDS_INVALID: 'pass a nonempty list of integer ids.',
      INVALID_STRAND: 'use 1 or -1.',
    },
  } } as const),
  inspectPreview: Object.freeze({ ...defaults, readOnly: true, inspection: true, skipsDescriptionGate: true, compositionRead: true, documentScoped: true, workspaceScoped: true, params: { previewId: required('string'), candidateId: optional('string'), content: optional('string') }, help: {
    summary: 'Read a retained preview again, e.g. the full content a compact preview omitted.', group: 'read',
    notes: ['Previews are not re-run: candidate ids stay the same. A preview is gone once it is committed or discarded.'],
    examples: ['molbench inspectPreview --doc <inactiveDocumentKey> --previewId <previewId> --json', 'molbench inspectPreview --previewId <previewId> --content full --json', 'molbench inspectPreview --previewId <previewId> --candidateId <candidateId> --content full --json'],
    result: 'The same shape as the preview result at the requested content (default meta); --candidateId keeps only that candidate.',
    errors: {
      PREVIEW_NOT_FOUND: 'first check molbench inspectWorkspace --content full --json for the matching documentKey and previewId. Use --doc for a document preview, or omit it for a pending workspace document.',
      CANDIDATE_NOT_FOUND: 'use a candidateId listed in that preview.',
    },
  } } as const),
  inspectVerification: Object.freeze({ ...defaults, readOnly: true, inspection: true, skipsDescriptionGate: true, compositionRead: true, documentScoped: true, params: { sequenceId: required('number'), fileName: optional('string'), fileNames: optional('string[]'), span: optional('Span'), readSpan: optional('Span'), includeTrace: optional('boolean') }, help: {
    summary: 'Read sequencing-read attachments and their alignment/trace summary.',
    group: 'read',
    coordinates: 'canonical Span/Boundary/Location: unrolled 0-based half-open spans; insertion and cut positions are interbase Boundaries',
    examples: ['molbench inspectVerification --sequenceId 1', 'molbench inspectVerification --sequenceId 1 --fileName read1.ab1 --includeTrace --json'],
    result: '--json result: {sequenceId, referenceLength, topology, results, warnings}. Each results[] item includes fileName, attachmentId, format, metadataLosses, readLength, basecalls, quality (array or null), direction (1, -1 or null), mappingStatus.{reference,read}, referenceMappings, readMappings, msa.{reference,read,columns}, differences, coverage, uncovered, coverageMsaRanges, uncoveredMsaRanges, traceAvailable and limitations.',
    notes: ['coverage and uncovered describe the whole alignment as {operator:"join", parts:[{span,strand}]}, or null without a unique reference mapping. coverageMsaRanges and uncoveredMsaRanges use alignment columns instead.',
      'span filters msa.columns and differences, not the alignment strings or coverage. Columns include msaColumn, kind, referenceIndex and readIndex; indices can be null.',
      'Only includeTrace adds trace.{available,reason,bases}. readSpan selects original read indices for trace only. Without readSpan, trace bases follow the selected columns when the read mapping is unique.'],
    errors: {
      VERIFICATION_SEQUENCE_MISSING: 'choose an existing sequenceId.',
      INVALID_VERIFICATION_FILE_NAMES: 'fileNames must be an array of names.',
      VERIFICATION_FILE_NOT_ASSOCIATED: 'use a file name attached to that sequence.',
      VERIFICATION_ATTACHMENT_MISSING: 'the registry bytes are missing (damaged file).',
    },
  } } as const),
  inspectWorkspace: Object.freeze({ ...defaults, params: { content: optional('string') }, readOnly: true, inspection: true, skipsDescriptionGate: true, compositionRead: true, documentFree: true, workspaceScoped: true, help: {
    summary: 'Read the workspace overview: opened documents, active tab, sequences and primers.',
    group: 'read',
    notes: ['With --content full --json, find retained preview IDs in result.workspace.openedDocuments[].preview.previewId (use that document’s --doc) or result.workspace.pendingDocument.previewId (no --doc).'],
    examples: ['molbench inspectWorkspace --content meta --json', 'molbench inspectWorkspace --content full --json'],
    result: 'Default text: mode, active document, counts and one row per opened document. --json result (default meta): {mode, activeDocument: {documentKey, viewKey, kind, name, sequenceId?} or null, selections, documents: [{documentKey, kind, name, dirty, hasDraft, selections}], views: [{viewKey, documentKey, kind, name, sequenceId?}], sequences: [{id, name, length, topology, superseded}], primers: [{id, name, length}], scheme, omitted?}; sequences and primers belong to the active document — list another document with inspectSequence --doc <documentKey> --all --content meta. --content full uses result.workspace.openedDocuments[] instead of result.documents[] and includes baseState, binding, fileStatus and history.entries per document; result.workspace.sequences and result.workspace.primers describe the active document. Each project entry includes projectDetails: {name, description, scheme} for the committed project, including inactive projects. Its target is projectDetails.scheme.target. The sibling flag hasDescriptionDraft indicates an unsaved description draft without returning its text. No recovery data or content patches are included. Read sequence content with inspectSequence, or exportNativeFile for the whole document.',
  } } as const),
  jump: Object.freeze({ ...defaults, waitsForHumanEdits: true, params: { cursor: required('number') }, help: {
    summary: 'Move the addressed document history cursor (Undo/Redo navigation).',
    group: 'draft',
    notes: ['An unresolved draft may require confirmDraft/cancelDraft before leaving its steps.'],
    examples: ['molbench jump --doc <documentKey> --cursor 3'],
    result: 'the document summary at that history position.',
    errors: {
      INVALID_HISTORY_CURSOR: 'use an available history cursor from inspectWorkspace.',
      DRAFT_RESOLUTION_REQUIRED: 'confirm or cancel newly edited draft content before leaving it.',
    },
  } } as const),
  previewAnnotationChange: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, molecule: false, deletion: true, params: { content: optional('string'), changes: required('array') }, help: {
    summary: 'Preview an in-place annotation edit (remove/upsert) on project nodes.',
    group: 'preview',
    params: { changes: PARAM_HELP.changes },
    notes: ['Feature coordinates are canonical Location parts with unrolled 0-based half-open Spans or interbase Boundaries.', 'Only annotations change: DNA, topology, ends, name and recorded primers are untouched.', 'primerId selection reads stored references only: a binding is "linked" only when it carries an explicit primerId.'],
    coordinates: 'canonical Span/Boundary/Location: unrolled 0-based half-open spans; insertion and cut positions are interbase Boundaries',
    examples: [`molbench previewAnnotationChange --doc <documentKey> --changes '${PARAM_HELP.changes.example}'`, 'molbench previewAnnotationChange --doc <documentKey> --changes \'[{"sequenceId":1,"removeIds":["f1"]}]\''],
    result: 'Candidate table; status "empty" means no effective annotation change and no candidate.',
    errors: {
      ANNOTATION_CHANGE_SEQUENCE_ID_REQUIRED: 'each change needs a positive integer sequenceId.',
      ANNOTATION_CHANGE_DUPLICATE_SEQUENCE: 'combine changes to the same sequence into one item.',
      ANNOTATION_CHANGE_SEQUENCE_NOT_FOUND: 'use an existing sequenceId.',
      ANNOTATION_CHANGE_UNFINISHED: 'finish the material before annotating it.',
      ANNOTATION_CHANGE_REMOVE_IDS_INVALID: 'removeIds must contain unique nonempty strings.',
      ANNOTATION_CHANGE_UNSUPPORTED_COLLECTION: 'use one of the six documented collections.',
      ANNOTATION_CHANGE_COLLECTION_REQUIRED: 'new annotation ids need a collection.',
      ANNOTATION_CHANGE_COLLECTION_MISMATCH: 'existing annotation ids cannot move to a different collection.',
      ANNOTATION_CHANGE_INVALID_ANNOTATION: 'upsert must be an array of annotations with nonempty string ids.',
      ANNOTATION_CHANGE_DUPLICATE_ID: 'upsert each id only once.',
      ANNOTATION_CHANGE_UNKNOWN_PRIMER: 'primerId must already exist in the bank.',
      ANNOTATION_CHANGE_SELECT_CONFLICT: 'split selection removal and upsert into separate change requests.',
      INVALID_NOTES: 'notes must be text or a qualifier-object map.',
      ANNOTATION_CHANGE_REQUIRED: 'pass a nonempty --changes array.',
      ANNOTATION_CHANGE_SELECT_INVALID: 'select accepts only collection, type and primerId ("none", "any" or a library primer id).',
      ANNOTATION_CHANGE_UNKNOWN_ID: 'the id is not a current annotation of that sequence; read it with inspectSequence.',
      INVALID_ANNOTATION_GEOMETRY: 'use location.parts with validated span/boundary and strand; circular Spans may end beyond N.',
      ANNOTATION_CHANGE_NOT_ANNOTATION_ONLY: 'this command cannot change DNA, topology or ends.',
    },
    candidates: true,
  } } as const),
  previewCopyBranch: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, molecule: false, deletion: true, params: { content: optional('string'), sequenceId: required('number'), replaceSourceId: optional('number') }, help: {
    summary: 'Preview copying a material\'s ancestor branch with fresh ids.',
    group: 'project',
    params: { sequenceId: { example: '3', description: 'Material whose ancestor branch is copied.' }, replaceSourceId: { example: '4', description: 'Unfinished step to replace instead of branching.' } },
    examples: ['molbench previewCopyBranch --doc <documentKey> --sequenceId 3'],
    result: 'Candidate table; copied ids are in --json.',
    candidates: true,
    errors: {
      PROJECT_STEP_NOT_FOUND: 'use an existing sequenceId or replacement source id.',
      COMPLETED_MATERIAL_REQUIRED: 'copy a material with a completed DNA result.',
      COMPLETED_STEP_IMMUTABLE: 'replaceSourceId must be unfinished.',
    },
  } } as const),
  previewCreateStep: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, molecule: false, params: { content: optional('string'), inputIds: optional('number[]'), type: optional('string'), params: optional('object') }, help: {
    summary: 'Preview a new unfinished step fed by existing materials.',
    group: 'project',
    params: { inputIds: { example: '1,2', description: 'Materials that feed the new step, in order.' } },
    examples: ['molbench previewCreateStep --doc <documentKey> --inputIds 1,2 --type PCRSource'],
    result: 'Candidate table; the new source id is in --json.',
    candidates: true,
    errors: {
      DANGLING_SOURCE_INPUT: 'inputIds must name existing DNA or primer ids.',
      DANGLING_PRIMER: 'primer references in params must name existing bank entries.',
    },
  } } as const),
  previewDeleteBranch: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, molecule: false, deletion: true, params: { content: optional('string'), sourceId: required('number') }, help: {
    summary: 'Preview deleting a step/material and everything that depends on it.',
    group: 'project',
    notes: ['Only real input edges cascade; independent manual copies stay.'],
    examples: ['molbench previewDeleteBranch --doc <documentKey> --sourceId 4'],
    result: 'Candidate table; affected ids are in --json.',
    candidates: true,
    errors: {
      PROJECT_STEP_NOT_FOUND: 'use an existing sourceId from inspectWorkspace.',
    },
  } } as const),
  previewMarkDownstreamPending: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, molecule: false, params: { content: optional('string'), sequenceId: required('number') }, help: {
    summary: 'Preview marking all downstream steps pending for explicit recomputation.',
    group: 'project',
    params: { sequenceId: { example: '1', description: 'Upstream material whose downstream steps should be rebuilt.' } },
    notes: ['Annotation/name-only edits do not invalidate downstream automatically. This action keeps the named material current and does not rebuild products. After commit, use previewRecompute and confirm its candidate.'],
    examples: ['molbench previewMarkDownstreamPending --doc <documentKey> --sequenceId 1'],
    result: 'One project candidate with downstream.pendingIds; commitCandidate records one undoable transaction.',
    candidates: true,
    errors: { PROJECT_STEP_NOT_FOUND: 'Choose an existing material.', NO_DOWNSTREAM_STEPS: 'This material has no downstream executable steps.' },
  } } as const),
  previewKeepCurrentVersion: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, molecule: false, params: { content: optional('string'), sequenceId: required('number') }, help: {
    summary: 'Preview keeping one pending material as-is and clearing its recompute status.',
    group: 'project',
    params: { sequenceId: { example: '8', description: 'Current visible pending material to accept without rebuilding.' } },
    notes: ['Keeps DNA, annotations, target and downstream pending work unchanged. Clears only this material and the raw older-version pending ids represented by it. Preview changes nothing; commit the exact candidate to record one Undo step.'],
    examples: ['molbench previewKeepCurrentVersion --doc <documentKey> --sequenceId 8'],
    result: 'One project candidate with keptCurrentVersion:{sequenceId,clearedPendingIds}; confirm with commitCandidate.',
    candidates: true,
    errors: { PROJECT_STEP_NOT_FOUND: 'Choose an existing material.', MATERIAL_NOT_PENDING_RECOMPUTE: 'Choose a current visible material marked pending.', KEEP_CURRENT_VERSION_UNAVAILABLE: 'Finish the step and obtain a material before keeping its current version.', KEEP_CURRENT_VERSION_INPUT_CHANGED: 'Inputs changed; recompute is the only way to refresh this material.' },
  } } as const),
  previewDesignateTarget: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, molecule: false, params: { content: optional('string'), sequenceId: nullableOptional('number') }, help: {
    summary: 'Preview setting or clearing the project\'s final product.',
    group: 'project',
    params: { sequenceId: { example: '9', description: 'Material id; omit it or pass null to clear the target.' } },
    examples: ['molbench previewDesignateTarget --doc <documentKey> --sequenceId 9', 'molbench previewDesignateTarget --doc <documentKey> --sequenceId null'],
    result: 'Candidate table with candidateId and warnings.',
    candidates: true,
    errors: {
      TARGET_STEP_MISSING: 'choose an existing material.',
      TARGET_NOT_COMPLETED: 'finish the material before designating it as the product.',
      TARGET_SEQUENCE_REQUIRED: 'pass a material id (or null to clear).',
    },
  } } as const),
  previewDraft: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, params: { content: optional('string'), detachReference: optional('boolean') }, help: {
    summary: 'Preview committing the shared draft; nothing changes until commitCandidate.',
    group: 'draft',
    notes: ['Returns the kind "draft" candidate for the current draft target and version; commit it with commitCandidate.', 'A pure annotation change or an oligo-only edit updates the node in place and adds no DNA node.'],
    examples: ['molbench previewDraft --doc <documentKey>', 'molbench commit <candidateId> --doc <documentKey>'],
    result: 'Candidate table; use --content full --json for the proposed change.',
    candidates: true,
    errors: {
      NO_DRAFT: 'open a draft with beginDraft or applyEdit first.',
      EMPTY_DRAFT: 'the draft has no effective edit yet.',
      STALE_PREVIEW: 'the draft changed; preview again.',
    },
  } } as const),
  previewEdit: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, skipsDescriptionGate: true, params: { content: optional('string'), sequenceId: required('number'), events: required('array'), detachReference: optional('boolean') }, help: {
    summary: 'Preview one DNA edit on the addressed document (no content change).',
    group: 'draft',
    params: { events: PARAM_HELP.events },
    notes: ['Targets the document the human is viewing; record it with applyEdit, or preview a project candidate with previewOperation.'],
    coordinates: 'canonical Span/Boundary/Location: unrolled 0-based half-open spans; insertion and cut positions are interbase Boundaries',
    examples: ['molbench previewEdit --doc dna:1 --sequenceId 1 --events \'[{"kind":"splice","boundary":{"position":5},"insert":"NNNN"}]\'', 'molbench previewEdit --doc dna:1 --sequenceId 1 --events \'[{"kind":"splice","boundary":{"position":0},"insert":"N"},{"kind":"splice","span":{"start":2,"end":3},"insert":""}]\''],
    result: 'edit preview: target id and check counts (failed checks are listed); --json returns the complete canonical projection.',
    errors: {
      COORDINATE_INVALID_SPAN: 'pass a nonempty unrolled half-open Span, with end>=start and at most one turn.',
      INVALID_STRAND: 'use 1 or -1.',
      INVALID_SEQUENCE_DTO: 'provide complete IUPAC DNA, not RNA or protein.',
      INVALID_DNA_SEQUENCE: 'insert IUPAC DNA without whitespace or gap characters.',
      COORDINATE_INVALID_BOUNDARY: 'pass a Boundary with an integer position from 0 through N.',
      FEATURE_EDIT_UNSUPPORTED: 'use previewAnnotationChange to edit annotations.',
    },
  } } as const),
  previewEditPrimerCandidate: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, timeout: 'calculation', skipsDescriptionGate: true, params: { content: optional('string'), candidateId: required('string'), primerId: required('number'), change: required('object') }, help: {
    summary: 'Preview an edit to a primer candidate\'s sequence/name/notes and re-check it.',
    group: 'preview',
    notes: ['Returns a new candidate id; the old id is no longer confirmable.'],
    examples: ['molbench previewEditPrimerCandidate --doc <documentKey> --candidateId candidate-42 --primerId 7 --change \'{"name":"F2","sequence":"ACGT"}\''],
    result: 'Candidate table; the new id replaces the previous candidate.',
    candidates: true,
    errors: {
      WORKBENCH_COMMANDS_NOT_PRIMER_CANDIDATE: 'use a primer-design candidateId.',
      WORKBENCH_COMMANDS_MISSING_CANDIDATE_PRIMER: 'use a primerId from that candidate.',
      WORKBENCH_COMMANDS_INVALID_PRIMER: 'provide both nonempty name and complete IUPAC sequence.',
      PRIMER_NAMES_CLASH: 'choose a unique primer name.',
      MISSING_CANDIDATE: 'preview the primers again.',
    },
  } } as const),
  previewImportMaterials: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, molecule: false, deletion: true, params: { content: optional('string'), records: optional('array'), selectedRecords: optional('number[]'), targetSourceId: optional('number'), candidateId: optional('string') }, help: {
    summary: 'Preview importing material records together as one candidate.',
    group: 'preview', oneOf: [['records', 'candidateId']],
    params: { records: { description: 'Native {source,sequence} pairs (inline JSON or @file). Use the result.candidates[].materialRecords array from one candidate returned by previewMaterial --content full --json.' }, candidateId: { example: 'candidate-42', description: 'To change the selection in a ready preview, pass its --candidateId with --selectedRecords instead of rebuilding or resending --records.' } },
    notes: ['The whole batch is one candidate: confirm it once, undo it once.', 'Selected indices refer to the original record order, not the filtered list.'],
    examples: ['molbench previewImportMaterials --doc <documentKey> --records @import.json --selectedRecords 0,1'],
    result: '--json result.candidates[] includes candidateId, canCommit and warnings. With --content full, each candidate includes materialRecords (all records), selectedRecords (zero-based indices) and imported (selected pairs).',
    candidates: true,
    errors: {
      MATERIAL_NATIVE_PAIR_REQUIRED: 'records must be nonempty native {source,sequence} pairs with completed DNA.',
      MATERIAL_RECORD_INVALID: 'selectedRecords must contain unique valid record indices.',
      STEP_NOT_FOUND: 'use an existing targetSourceId.',
      NOT_MATERIAL_IMPORT_CANDIDATE: 'that candidate id is not an import/material candidate.',
    },
  } } as const),
  previewInsertStep: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, molecule: false, params: { content: optional('string'), sourceId: required('number'), position: required('string'), inputIndex: optional('number'), type: optional('string') }, help: {
    summary: 'Preview inserting a step into an existing input chain.',
    group: 'project',
    params: { position: { example: 'before-input', description: 'Flow-graph structure position, not a DNA coordinate: before-input (needs --inputIndex) | between.' } },
    examples: ['molbench previewInsertStep --doc <documentKey> --sourceId 4 --position before-input --inputIndex 0'],
    result: 'Candidate table; the inserted source id is in --json.',
    candidates: true,
    errors: {
      PROJECT_STEP_NOT_FOUND: 'use an existing sourceId.',
      COMPLETED_STEP_IMMUTABLE: 'insert only into an unfinished step.',
      UNSUPPORTED_INSERT_STEP: 'before-input requires type PCRSource.',
      SOURCE_INPUT_MISSING: 'give an existing 0-based inputIndex.',
      INSERT_POSITION_REQUIRED: 'position must be before-input or between.',
    },
  } } as const),
  previewMaterial: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, timeout: 'calculation', molecule: false, deletion: true, params: { content: optional('string'), method: required('string'), targetSourceId: optional('number'), source: optional('object'), formValues: optional('object'), file: optional('object') }, help: {
    summary: 'Preview acquiring a material (file, repository, genome, manual or collection).',
    group: 'preview',
    notes: ['For a new manual material, put the name in source.output_name and the sequence in formValues.sequence.'],
    params: { method: { example: 'repository', description: 'file | repository | genome | manual | collection.' }, formValues: { description: 'Method fields: repository repositoryType/inputValue; genome assemblyId/gene/upstream/downstream or sequenceAccession/coords; manual sequence/circular/overhangs; collection optionId (the stable id from source.options); file fileFormat/start/end.' }, source: { description: 'Actual material data name is source.output_name. Required for a new manual material; an explicit value also replaces the retained target name. No formValues.name alias.' }, file: { description: 'File bytes descriptor for method=file.' } },
    examples: ['molbench previewMaterial --doc <documentKey> --method manual --source \'{"output_name":"example"}\' --formValues \'{"sequence":"ACGT"}\'',
      'molbench previewMaterial --doc <documentKey> --method repository --formValues \'{"repositoryType":"addgene","inputValue":"12345"}\''],
    result: '--json result.candidates[] includes candidateId, canCommit and warnings. With --content full, each candidate includes materialRecords (all records), selectedRecords (zero-based indices) and imported (selected pairs).',
    candidates: true,
    errors: {
      STEP_NOT_FOUND: 'use an existing targetSourceId.',
      MATERIAL_FILE_REQUIRED: 'method=file needs a named file descriptor.',
      INVALID_DNA_SEQUENCE: 'manual sequence must be nonempty IUPAC DNA.',
      MATERIAL_NAME_REQUIRED: 'provide a nonblank source.output_name for manual material entry.',
      REPOSITORY_IDENTIFIER_REQUIRED: 'provide repositoryType and inputValue.',
      INVALID_REPOSITORY_COORDINATES: 'provide valid 1-based start/end and plus/minus strand.',
      COLLECTION_MATERIAL_REQUIRED: 'select a collection material.',
      COLLECTION_PRIMER_NOT_FOUND: 'collection primer references must exist.',
      UNSUPPORTED_COLLECTION_MATERIAL: 'choose a supported collection material type.',
      UNKNOWN_MATERIAL_METHOD: 'use a listed material method.',
      MATERIAL_REQUEST_FAILED: 'inspect the algorithm error and correct the method inputs.',
    },
  } } as const),
  previewNewProject: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, workspaceScoped: true, params: { content: optional('string') }, help: {
    summary: 'Preview creating an empty project.',
    group: 'files',
    examples: ['molbench previewNewProject'],
    result: '--json result: {previewId, workspacePreview: true, baseState: null, status, candidates: [{candidateId, kind, label, warnings}]}. --content full adds the candidate envelope. Commit with candidateId and no --doc.',
    candidates: 'workspace',
  } } as const),
  previewOpenFile: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, workspaceScoped: true, params: { content: optional('string'), file: required('object') }, help: {
    summary: 'Preview opening a molecule file as an editable DNA document.',
    group: 'files',
    notes: ['Bytes are passed inline as base64 in the file descriptor, or as a descriptor read from @file.'],
    examples: ['molbench previewOpenFile --file @molecule.json'],
    result: '--json result: {previewId, workspacePreview: true, baseState: null, status, candidates: [{candidateId, kind, label, warnings}]}. --content full adds the candidate envelope. Commit with candidateId and no --doc.',
    candidates: 'workspace',
    errors: {
      WORKBENCH_FILES_NATIVE_ONLY: 'only native molecule/project formats are accepted here.',
    },
  } } as const),
  previewOpenProject: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, workspaceScoped: true, params: { content: optional('string'), envelope: required('object') }, help: {
    summary: 'Preview opening a complete project envelope.',
    group: 'files',
    examples: ['molbench previewOpenProject --envelope @project.json'],
    result: '--json result: {previewId, workspacePreview: true, baseState: null, status, candidates: [{candidateId, kind, label, warnings}]}. --content full adds the candidate envelope. Commit with candidateId and no --doc.',
    candidates: 'workspace',
    errors: {
      UNSUPPORTED_SCHEMA: 'provide a complete schemaVersion=1 envelope.',
      INVALID_PROJECT: 'provide the complete project strategy.',
      INVALID_HISTORY: 'provide the complete history baseline and entries.',
      INVALID_HISTORY_ENTRY: 'check the named entry metadata and typed fields.',
    },
  } } as const),
  previewSelectionMaterial: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, skipsDescriptionGate: true, params: { content: optional('string'), sequenceId: required('number'), span: optional('Span'), fragment: optional('object'), name: optional('string') }, help: {
    summary: 'Create a material from an explicit range or duplex restriction fragment.', group: 'preview', candidates: true,
    oneOf: [['span', 'fragment']],
    examples: ['molbench previewSelectionMaterial --doc <documentKey> --sequenceId 1 --span \'{"start":0,"end":10}\' --name excerpt --json'],
    notes: ['Supply exactly one of span or fragment. Ranges create blunt 5-prime OH DNA. Restriction fragments must match one complete-digest product; partial digests are rejected.', 'Committing --span opens a new DNA document, even from a project. Committing --fragment adds a material to a project or opens a new DNA document from independent DNA.'],
    result: 'One candidate; commitCandidate confirms the material.',
  } } as const),
  previewOperation: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, skipsDescriptionGate: true, molecule: false, deletion: true, params: { content: optional('string'), method: required('string'), inputIds: optional('number[]'), primerIds: optional('number[]'), oligos: optional('array'), targetSourceId: optional('number'), formValues: optional('object'), options: optional('object'), source: optional('object') }, help: {
    summary: 'Preview a molecular operation (PCR, Gibson, digest, ligation, ...).',
    group: 'preview',
    params: { method: { example: 'pcr', description: 'pcr | oligonucleotide_hybridization | gibson_assembly | ligation | restriction | restriction_and_ligation | homologous_recombination | crispr | gateway | cre_lox_recombination | recombinase | polymerase_extension.' }, inputIds: { example: '1', description: 'Input materials in step order (exactly one for single-input methods); one id or comma-separated ids.' }, primerIds: { example: '4,5', description: 'Primers for pcr/oligo (exactly two) or crispr (one or more).' }, oligos: { description: 'Annealing only: two entries, each {primerId} or {name,sequence}. New physical oligos require their actual names and join the library with the product in one confirmation.' }, source: { description: 'Retained source metadata; source.output_name is the actual material data name, required for new oligonucleotide_hybridization products. Explicit names also apply with targetSourceId.' } },
    notes: ['Every product is one selectable candidate; confirming does not regenerate its id.', 'Browser forms may fill blank material/oligo names in their own locale before sending the command. Agent/CLI callers must send actual names; saved names do not change with viewport language.'],
    examples: ['molbench previewOperation --doc <documentKey> --method pcr --inputIds 1 --primerIds 4,5'],
    result: 'One row per product. --json result.candidates[] identifies each choice by candidateId.',
    candidates: true,
    errors: {
      STEP_NOT_FOUND: 'use an existing targetSourceId.',
      CYCLIC_STEP_INPUT: 'a replacement cannot consume itself or downstream products.',
      INPUT_SEQUENCE_NOT_FOUND: 'choose existing completed input materials.',
      PRIMER_NOT_FOUND: 'use current primer ids.',
      MATERIAL_NAME_REQUIRED: 'provide a nonblank source.output_name for a new oligonucleotide_hybridization product.',
      PRIMER_NAME_REQUIRED: 'give every new oligo a nonblank name; existing primerId references need no new name.',
      RESTRICTION_ENZYMES_REQUIRED: 'provide restriction enzymes or explicit digestion edges.',
      REACTION_TYPE_REQUIRED: 'provide gateway reaction_type.',
      RECOMBINASE_REQUIRED: 'provide recombinases.',
      RECOMBINATION_INPUTS_REQUIRED: 'homologous recombination requires two DNA inputs.',
      COMPLETED_INPUT_REFERENCE_MISMATCH: 'retained input references must match the declared inputIds.',
      INVALID_MOLECULAR_METHOD: 'use one of the listed method values.',
      INPUT_IDS_REQUIRED: 'pass --inputIds.',
      PRIMER_REFERENCES_REQUIRED: 'pcr/oligo need exactly two primer ids; crispr at least one.',
      SINGLE_INPUT_REQUIRED: 'this method takes exactly one input material.',
      INVALID_INPUT_IDS: 'pass integer material ids that exist in the document.',
    },
  } } as const),
  previewPrimerDesign: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, timeout: 'calculation', skipsDescriptionGate: true, params: { content: optional('string'), method: optional('string'), templates: optional('array'), options: optional('object'), spacers: optional('array') }, help: {
    summary: 'Preview designed primers for PCR templates.',
    group: 'preview',
    params: { method: { example: 'simple_pair', description: 'simple_pair (default) | gibson_assembly | homologous_recombination | gateway_bp | ebic.' }, templates: { example: '[{"sequenceId":1,"span":{"start":30,"end":48},"strand":1,"amplify":true}]', description: 'Template entries use span/location; Spans are unrolled half-open and Location parts retain biological read order.' } },
    coordinates: '0-based half-open',
    examples: ['molbench previewPrimerDesign --doc <documentKey> --method simple_pair --templates \'[{"sequenceId":1,"span":{"start":30,"end":48}}]\''],
    notes: ['Supply project templates and options for the selected design method. EBIC designs both homology-arm pairs (four primers) around one ROI.'],
    result: 'Candidate table; use --content full --json for designed primers.',
    candidates: true,
    errors: {
      UNSUPPORTED_DESIGN_METHOD: 'use simple_pair, gibson_assembly, homologous_recombination, gateway_bp or ebic.',
      DESIGN_TEMPLATES_REQUIRED: 'provide a nonempty templates array.',
      SIMPLE_PAIR_TEMPLATE_COUNT: 'simple_pair takes one template.',
      HR_TEMPLATE_COUNT: 'homologous_recombination takes an insert template and an HR target template.',
      GATEWAY_BP_TEMPLATE_COUNT: 'gateway_bp takes one insert template.',
      EBIC_TEMPLATE_COUNT: 'ebic takes exactly one template (the insertion site ROI).',
      DESIGN_TEMPLATE_NOT_FOUND: 'templates must name existing DNA.',
      INVALID_STRAND: 'use 1 or -1.',
    },
  } } as const),
  previewPrimerLibraryChange: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, deletion: true, params: { content: optional('string'), add: optional('array'), update: optional('array'), deleteIds: optional('number[]') }, help: {
    summary: 'Preview adding, updating or deleting primer-bank entries.',
    group: 'project', oneOf: [['add', 'update', 'deleteIds']],
    notes: ['Bank commits create no DNA nodes.', 'Physical primer changes retain the bank id; confirmAffectedSteps:true is required when affectedSteps is nonempty, and downstream steps remain pending until explicit recompute.'],
    examples: ['molbench previewPrimerLibraryChange --doc <documentKey> --deleteIds 7'],
    result: 'Candidate table; added/deleted/changed primer ids and affectedSteps are in --json.',
    candidates: true,
    errors: {
      INVALID_PRIMER_CHANGE_ARRAYS: 'add, update and deleteIds must be arrays.',
      DUPLICATE_PRIMER_CHANGE: 'mention each changed id once across update/deleteIds.',
      LIBRARY_PRIMER_NOT_FOUND: 'use current primer-bank ids.',
      PRIMER_NAME_REQUIRED: 'each added primer needs a nonempty name.',
      PRIMER_SEQUENCE_REQUIRED: 'provide complete nonempty IUPAC DNA without whitespace.',
      PRIMER_IN_USE: 'inspect details.blockedDeletion and remove construction references before deleting.',
      PRIMER_NAMES_CLASH: 'choose unique trimmed primer names.',
      INVALID_NOTES: 'notes must be text or a qualifier-object map.',
      INVALID_FIVE_PRIME_STATE: 'endChemistry states must be P, OH or unknown.',
    },
  } } as const),
  setDescriptionDraft: Object.freeze({ ...defaults, waitsForHumanEdits: true, inspection: true, molecule: false, skipsDescriptionGate: true, params: { description: required('string') }, help: {
    summary: 'Keep unconfirmed project description input without writing history.', group: 'project',
    examples: ['molbench setDescriptionDraft --doc <documentKey> --description @description.txt'],
    notes: ['Confirm through previewProjectDetails and commitCandidate; saving requires confirming or cancelling this input.'],
    result: '{baseState, descriptionDraft}.',
  } } as const),
  cancelDescriptionDraft: Object.freeze({ ...defaults, waitsForHumanEdits: true, inspection: true, molecule: false, skipsDescriptionGate: true, params: {  }, help: {
    summary: 'Discard unconfirmed description input without changing project history.', group: 'project',
    examples: ['molbench cancelDescriptionDraft --doc <documentKey>'], result: '{baseState, descriptionDraft:null}.',
  } } as const),
  previewProjectDetails: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, skipsDescriptionGate: true, params: { content: optional('string'), description: optional('string'), globalPrimerSettings: optional('PrimerSettings'), name: optional('string') }, help: {
    summary: 'Preview project name, description or global primer settings changes.',
    group: 'project',
    notes: ['Only the fields you pass change; an empty call leaves the content unchanged.'],
    examples: ['molbench previewProjectDetails --doc <documentKey> --name \'pUC19 build\' --description @description.txt'],
    result: 'Default --json result.candidates[] includes candidateId, label and projectDetails with the proposed name, description and globalPrimerSettings. With --content full, the proposed values are in each candidate’s project.name, project.strategy.description and project.strategy.globalPrimerSettings.',
    candidates: true,
    errors: {
      INVALID_PROJECT_NAME: 'provide a nonempty name.',
      INVALID_PROJECT_DESCRIPTION: 'description must be a string.',
      INVALID_PRIMER_SETTINGS: 'settings values must be finite positive numbers.',
    },
  } } as const),
  inspectProjectReferences: Object.freeze({ ...defaults, readsProjectReferences: true, readOnly: true, inspection: true, documentScoped: true, skipsDescriptionGate: true, molecule: false, params: { referenceReadPackage: optional('ReferenceReadPackage'), followMoves: optional('boolean') }, help: {
    summary: 'Check project references and follow a uniquely verified move within the original root.', group: 'read',
    examples: ['molbench inspectProjectReferences --doc <documentKey> --json'],
    result: 'Direct matches or changes, chain verification, and any blocking reasons and paths.',
  } } as const),
  previewAddProjectReference: Object.freeze({ ...defaults, readsProjectReferences: true, readOnly: true, waitsForHumanEdits: true, projectChange: true, molecule: false, params: {
    path: { ...optional('string'), format: 'path' }, target: optional('ReferencePosition'), kind: required('string'), content: optional('string'), referenceReadPackage: optional('ReferenceReadPackage'),
  }, help: {
    summary: 'Preview linking to the saved contents of another file.', group: 'project', candidates: true, oneOf: [['path', 'target']],
    params: { path: { description: 'Local upstream path in an attached root; read by this CLI.' },
      target: { description: 'Upstream {rootId,path} in an attached root, instead of --path.' },
      kind: { description: 'PROJECT_TARGET for a project target, or MOLECULE_ROOT for an independent document root.' } },
    examples: ['molbench previewAddProjectReference --doc <documentKey> --path ./upstream.mbproj --kind PROJECT_TARGET'],
  } } as const),
  previewAdoptProjectReference: Object.freeze({ ...defaults, readsProjectReferences: true, readOnly: true, waitsForHumanEdits: true, projectChange: true, molecule: false, params: {
    sourceId: required('number'), content: optional('string'), referenceReadPackage: optional('ReferenceReadPackage'),
  }, help: {
    summary: 'Preview adopting the referenced file’s current saved version.', group: 'project', candidates: true,
    examples: ['molbench previewAdoptProjectReference --doc <documentKey> --sourceId 4'],
  } } as const),
  previewRelocateProjectReference: Object.freeze({ ...defaults, readsProjectReferences: true, readOnly: true, waitsForHumanEdits: true, projectChange: true, molecule: false, params: {
    sourceId: required('number'), path: { ...optional('string'), format: 'path' }, target: optional('ReferencePosition'), content: optional('string'), referenceReadPackage: optional('ReferenceReadPackage'),
  }, help: {
    summary: 'Preview pointing a reference at a different saved file.', group: 'project', candidates: true, oneOf: [['path', 'target']],
    params: { path: { description: 'New local upstream path in an attached root; read by this CLI.' },
      target: { description: 'New upstream {rootId,path} in an attached root, instead of --path.' } },
    examples: ['molbench previewRelocateProjectReference --doc <documentKey> --sourceId 4 --path ./moved.mbproj'],
  } } as const),
  previewDetachProjectReference: Object.freeze({ ...defaults, readOnly: true, waitsForHumanEdits: true, projectChange: true, molecule: false, params: {
    sourceId: required('number'), content: optional('string'),
  }, help: {
    summary: 'Preview detaching the reference and keeping its local snapshot.', group: 'project', candidates: true,
    examples: ['molbench previewDetachProjectReference --doc <documentKey> --sourceId 4'],
  } } as const),
  previewRecompute: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, timeout: 'calculation', molecule: false, deletion: true, params: { content: optional('string') }, help: {
    summary: 'Preview recomputing pending (stale) steps of the current scheme.',
    group: 'project',
    examples: ['molbench previewRecompute --doc <documentKey>'],
    result: 'Candidate table; recomputed steps and overwrite warnings are in --json.',
    candidates: true,
    errors: {
      RECOMPUTE_TARGET_REQUIRED: 'designate a final product first.',
      RECOMPUTE_UNFINISHED_STEP: 'finish or remove unfinished steps first.',
    },
  } } as const),
  previewReplay: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, timeout: 'calculation', skipsDescriptionGate: true, molecule: false, deletion: true, params: { content: optional('string'), replacements: required('object'), targetSequenceId: optional('number') }, help: {
    summary: 'Preview rebuilding replaced materials from recorded templates.',
    group: 'project',
    examples: ['molbench previewReplay --doc <documentKey> --replacements @replacements.json --targetSequenceId 4'],
    result: 'Export the rebuilt project separately with molbench exportNativeFile --doc <documentKey> --kind project --candidateId <candidateId> --json.',
    candidates: true,
    errors: {
      REPLAY_REPLACEMENTS_REQUIRED: 'provide a nonempty replacement map.',
      REPLAY_REPLACEMENT_MISSING: 'replacement keys must name existing DNA.',
      REPLAY_REPLACEMENTS_OUTSIDE_TARGET: 'choose replacements used by targetSequenceId.',
      REPLAY_TARGET_MISSING: 'targetSequenceId must name existing DNA.',
    },
  } } as const),
  previewRemoveAttachment: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, deletion: true, params: { content: optional('string'), sequenceId: required('number'), attachmentId: optional('string'), fileName: optional('string') }, help: {
    summary: 'Preview removing a sequencing-read attachment from a material.',
    group: 'project',  oneOf: [['fileName', 'attachmentId']],
    notes: ['Removes only the link to this material; the attachment remains available in history.'],
    examples: ['molbench previewRemoveAttachment --doc <documentKey> --sequenceId 1 --fileName read1.ab1'],
    result: 'Candidate table with candidateId and warnings.',
    candidates: true,
    errors: {
      ATTACHMENT_NOT_ASSOCIATED: 'the file is not attached to that sequence.',
    },
  } } as const),
  previewRenameMaterial: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, params: { content: optional('string'), sequenceId: required('number'), name: required('string') }, help: {
    summary: 'Preview renaming a material (name and GenBank LOCUS only).',
    group: 'project',
    examples: ['molbench previewRenameMaterial --doc <documentKey> --sequenceId 3 --name \'pUC19 insert\''],
    result: 'Candidate table with candidateId and warnings.',
    candidates: true,
    errors: {
      MATERIAL_NOT_FOUND: 'choose a completed material.',
      INVALID_MATERIAL_NAME: 'provide a nonempty name without whitespace.',
      MATERIAL_RENAME_UNSUPPORTED: 'the material LOCUS cannot be parsed; fix the file first.',
    },
  } } as const),
  previewUpdateStep: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, projectChange: true, molecule: false, deletion: true, params: { content: optional('string'), sourceId: required('number'), inputIds: optional('number[]'), type: nullableOptional('string'), params: optional('object'), replace: optional('boolean') }, help: {
    summary: 'Preview changing an existing step\'s inputs, type or parameters.',
    group: 'project',
    notes: ['Only unfinished steps can use previewUpdateStep. For a completed product, call previewOperation with targetSourceId set to the step ID, then commit a candidate to replace this step in the current scheme.'],
    examples: ['molbench previewUpdateStep --doc <documentKey> --sourceId 4 --inputIds 1,2'],
    result: 'Candidate table with candidateId and warnings.',
    candidates: true,
    errors: {
      PROJECT_STEP_NOT_FOUND: 'use an existing sourceId.',
      COMPLETED_STEP_IMMUTABLE: 'use previewOperation with targetSourceId set to this step ID, then commit a candidate to replace this step in the current scheme.',
      DANGLING_SOURCE_INPUT: 'inputIds must exist in the project.',
      DANGLING_PRIMER: 'primer references must exist in the bank.',
      CYCLIC_STEP_INPUT: 'remove inputs that depend on this step.',
    },
  } } as const),
  previewUseMaterial: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, deletion: true, params: { content: optional('string'), records: optional('array'), selectedRecords: optional('number[]'), targetSourceId: optional('number'), candidateId: optional('string') }, help: {
    summary: 'Preview turning a shown read-only material into an editable copy.',
    group: 'preview', oneOf: [['records', 'candidateId']],
    examples: ['molbench previewUseMaterial --doc <documentKey> --records @material.json'],
    result: 'Candidate table with candidateId and warnings.',
    candidates: true,
    errors: {
      NOT_MATERIAL_IMPORT_CANDIDATE: 'candidateId must name an import/material preview.',
      MATERIAL_NATIVE_PAIR_REQUIRED: 'records must be nonempty native {source,sequence} pairs with completed DNA.',
      MATERIAL_RECORD_INVALID: 'selectedRecords must contain unique valid record indices.',
      STEP_NOT_FOUND: 'use an existing targetSourceId.',
    },
  } } as const),
  realignVerification: Object.freeze({ ...defaults, waitsForHumanEdits: true, timeout: 'calculation', params: { sequenceId: required('number'), allowTruncate: optional('boolean'), allowTrim: optional('boolean') }, help: {
    summary: 'Realign every saved verification read against the current reference in one undoable transaction.',
    group: 'project',
    notes: ['Reuses the original attachment bytes. Resolve an open draft first. Failure leaves saved alignments unchanged.'],
    examples: ['molbench realignVerification --sequenceId 1'],
    result: 'Committed verification alignments and baseState; no new material or attachment.',
  } } as const),
  previewVerificationImport: Object.freeze({ ...defaults, waitsForHumanEdits: true, readOnly: true, timeout: 'calculation', params: { content: optional('string'), sequenceId: required('number'), files: required('array') }, help: {
    summary: 'Preview importing sequencing reads as verification attachments.',
    group: 'preview',
    params: { files: { example: '[{"name":"read1.ab1","contentBase64":"..."}]', description: 'Read files as {name,contentBase64} descriptors.' } },
    examples: ['molbench previewVerificationImport --doc <documentKey> --sequenceId 1 --files @reads.json'],
    result: '--json result.candidates[] includes candidateId and warnings for the batch. With --content full, each candidate includes attachments and project.strategy.files (file_name, sequence_id, attachmentId, alignment).',
    candidates: true,
    errors: {
      VERIFICATION_SEQUENCE_MISSING: 'choose an existing sequenceId.',
      STALE_VERIFICATION: 'the project changed during alignment; preview again.',
    },
  } } as const),
  searchLibrary: Object.freeze({ ...defaults, readOnly: true, documentFree: true, workspaceScoped: true, timeout: 'calculation', params: {
    query: required('string'), mode: optional('string'), mismatches: optional('number'), strands: optional('string'), ambiguous: optional('boolean'), roots: optional('string[]'), folder: optional('string'), limit: optional('number'), includeMap: optional('boolean'),
  }, help: {
    summary: 'Search saved .mbmol/.mbproj files in the folder roots attached to this workspace (not unsaved edits; use searchSequence for open documents).', group: 'read',
    params: { query: { description: 'Literal text, or a DNA motif with --mode motif.' }, mode: { description: 'auto (default): DNA/IUPAC queries of at least 10 bases search sequence and text; otherwise text. text: names, qualifiers and project description. motif: DNA and primer sequences.' }, mismatches: { description: 'Substitutions allowed in motif or auto sequence search, 0–3 (default 0).' }, strands: { description: 'both (default) | forward | reverse.' }, ambiguous: { description: 'Read IUPAC letters in the motif as ambiguity codes.' }, roots: { description: 'Root IDs to search; default all attached roots.' }, folder: { description: 'Root-relative subfolder to search; requires exactly one ID in roots.' }, limit: { description: 'Maximum files returned; default 200.' }, includeMap: { description: 'Add feature locations per record for drawing maps.' } },
    result: 'Files grouped by record with hit counts and the first 20 hits per record (each hit identifies its matched source field), plus coverage for every searched root. A root whose status is not ready is incomplete: no hits there does not mean no match.',
    examples: ['molbench searchLibrary --query amp', 'molbench searchLibrary --query GAATTC --mode motif --mismatches 1', 'molbench search ampicillin'],
    errors: { ROOT_NOT_ATTACHED: 'attach the folder first: molbench root add <path>, or Add folder in the browser sidebar.', LIBRARY_FOLDER_REQUIRES_ONE_ROOT: 'use --folder with one resolved root: attach only one root or pass one ID in --roots.', SEARCH_INVALID_MISMATCHES: 'use 0–3 for sequence searches; text searches ignore mismatches.' },
  } } as const),
  searchSequence: Object.freeze({ ...defaults, readOnly: true, inspection: true, documentScoped: true, params: { sequenceId: required('number'), query: required('string'), mode: optional('string'), strands: optional('string'), includeAnnotations: optional('string[]') }, help: {
    summary: 'Search one sequence for a DNA motif or annotation name.',
    group: 'read',
    params: { mode: { example: 'literal', description: 'literal | ambiguous | names (default literal).' }, strands: { example: 'both', description: 'both (default) | forward | reverse.' }, includeAnnotations: { example: 'features,primers', description: 'Collections: parts | features | primers. Default: all three in mode=names, otherwise []; [] disables annotation-name matching.' } },
    coordinates: '0-based half-open',
    examples: ['molbench searchSequence --sequenceId 1 --query GAATTC', 'molbench searchSequence --sequenceId 1 --query amp --mode names'],
    result: 'hit count and canonical location per hit; circular Spans remain unrolled and ordered parts retain strand.',
    errors: {
      SEARCH_INVALID_DIRECTION: 'use both, forward or reverse.',
      SEARCH_INVALID_MOTIF: 'use an IUPAC DNA motif or choose mode=names.',
      SEARCH_QUERY_REQUIRED: 'pass --query.',
      INVALID_SEARCH_MODE: 'use literal, ambiguous or names.',
      INVALID_SEARCH_ANNOTATIONS: 'use parts, features or primers.',
      ANALYSIS_SEQUENCE_REQUIRED: 'pass --sequenceId.',
    },
  } } as const),
  setAnnotationsHidden: Object.freeze({ ...defaults, waitsForHumanEdits: true, params: { sequenceId: required('number'), annotationIds: required('array'), hidden: required('boolean'), allowTruncate: optional('boolean'), allowTrim: optional('boolean') }, help: {
    summary: 'Hide or show explicit annotation IDs as an immediate document edit.', group: 'draft',

    params: {
      annotationIds: { example: '["annotation-id"]', description: 'Nonempty unique annotation IDs from inspectSequence features, parts or primers.' },
      hidden: { example: 'true', description: 'true hides the named annotations; false shows them.' },
    },
    notes: ['No browser, preview or visibility confirmation is required.', 'A change that actually alters visibility is recorded as an undoable edit; if the target material has an open draft, the draft keeps it. Hidden annotations stay available to analysis and in native files.'],
    examples: ["molbench setAnnotationsHidden --sequenceId 1 --annotationIds '[\"annotation-id\"]' --hidden true"],
    result: '{baseState, outputIds:[], changed, sequenceId, annotationIds, hidden}.',
    errors: {
      ANNOTATION_VISIBILITY_SEQUENCE_REQUIRED: 'pass the target sequenceId.',
      ANNOTATION_VISIBILITY_INVALID: 'pass nonempty unique annotationIds and a boolean hidden.',
      ANNOTATION_VISIBILITY_UNKNOWN_IDS: 'inspect the target sequence for current annotation IDs.',
      DRAFT_TARGET_MISMATCH: 'resolve the other target draft before editing this sequence.',
    },
  } } as const),
  setAnnotationViewSettings: Object.freeze({ ...defaults, readOnly: true, inspection: true, skipsDescriptionGate: true, compositionRead: true, params: { sequenceId: required('number'), hiddenFeatureTypes: optional('string[]'), annotationVisibility: optional('object'), annotationLabelVisibility: optional('object') }, help: {
    summary: 'Read or set file-keyed annotation layer, feature-type and label display settings.',
    group: 'read',
    params: {
      annotationVisibility: { description: 'Partial native visibility-layer boolean settings; individual annotation IDs are not accepted.' },
      annotationLabelVisibility: { description: 'Partial boolean label settings for features, parts, primers, cutsites, assemblyPieces, lineageAnnotations or warnings.' },
    },
    notes: ['With no optional fields the command reads the current settings.', 'Requires the connected browser to display the exact document and sequence. These settings do not edit content, history or dirty state; panel layout remains global.'],
    examples: ["molbench setAnnotationViewSettings --sequenceId 1","molbench setAnnotationViewSettings --sequenceId 1 --hiddenFeatureTypes '[\"CDS\"]'"],
    result: 'Current layer/label settings, hidden feature types and available feature types.',
    errors: {
      BROWSER_REQUIRED: 'connect the browser viewport and display the target document and sequence.',
      ANNOTATION_VISIBILITY_NO_SEQUENCE: 'display a sequence first.',
      ANNOTATION_VISIBILITY_SEQUENCE_REQUIRED: 'pass the displayed sequenceId.',
      ANNOTATION_VISIBILITY_INVALID: 'pass valid type lists or partial boolean layer/label settings.',
      ANNOTATION_VISIBILITY_WRONG_SEQUENCE: 'display the exact target document and sequence first.',
      ANNOTATION_VISIBILITY_UNKNOWN_TYPES: 'use the feature types listed by the read form.',
    },
  } } as const),
} satisfies Record<string, { params?: Readonly<Record<string, ParameterSpec>>; [field: string]: unknown }>);

// Command descriptors are validated by the verification preparer, not persisted as attachments.
export type VerificationImportFile = { name: string; contentBase64: string };
export type OperationName = keyof typeof OPERATIONS;
type PublishedAnalysisOperation = { [Name in OperationName]: typeof OPERATIONS[Name]['publishesAgentAnalysis'] extends true ? Name : never }[OperationName];
const agentAnalysisOperations = { analyzeJunctions: true, checkDesign: true } satisfies Record<PublishedAnalysisOperation, true>;
export type AgentAnalysisOperation = keyof typeof agentAnalysisOperations;
export function isAgentAnalysisOperation(operation: OperationName): operation is AgentAnalysisOperation {
  return Object.hasOwn(agentAnalysisOperations, operation);
}
export type OperationOutcome<Results extends Partial<Record<OperationName, unknown>>, Operation extends keyof Results & OperationName = keyof Results & OperationName> = {
  [Name in Operation]: { operation: Name; result: Results[Name] }
}[Operation];
export function commandOutcome<Results extends Partial<Record<OperationName, unknown>>, Operation extends keyof Results & OperationName>(operation: Operation, result: Results[Operation]): OperationOutcome<Results> {
  // TypeScript cannot correlate a generic operation with its result map; executeCommand returned this result for the same operation.
  const outcome: { operation: keyof Results & OperationName; result: Results[keyof Results & OperationName] } = { operation, result };
  return outcome as OperationOutcome<Results>;
}
type Values<Value> = Value extends unknown ? Value[keyof Value] : never;
type Field<Value, Key extends PropertyKey> = Value extends unknown ? Key extends keyof Value ? Value[Key] : never : never;
type UnionKeys<Value> = Value extends unknown ? keyof Value : never;
type OptionalUnion<Value> = { [Key in UnionKeys<Value>]?: Field<Value, Key> };
export type OperationMetadata = Values<typeof OPERATIONS>;
export type OperationHelp = OptionalUnion<NonNullable<OperationMetadata['help']>> & { required: string[] };
type HelpFields = OptionalUnion<Values<typeof PARAM_HELP> | Values<NonNullable<OperationHelp['params']>>>;
const parameterType = { string: 'string', number: 'number', boolean: 'boolean', object: 'json', array: 'json', 'number[]': 'integer list', 'string[]': 'string list', Boundary: 'json', Location: 'json', PrimerSettings: 'json', ReferencePosition: 'json', ReferenceReadPackage: 'json', Revision: 'json', Span: 'json' } as const;
const describeParameter = (help: HelpFields, spec: ParameterSpec) => ({ ...help, type: spec.format || parameterType[spec.kind] + (spec.nullable ? ' or null' : '') });
export type ParameterHelp = ReturnType<typeof describeParameter>;

const lookup = <Value>(value: Readonly<Record<string, Value>>, key: string): Value | undefined => Object.hasOwn(value, key) ? value[key] : undefined;
export const isOperation = (name: unknown): name is OperationName => typeof name === 'string' && Object.hasOwn(OPERATIONS, name);

export const forwardedParams = (operation: string) => [...Object.keys(COMMON_PARAMS), ...Object.keys(lookup(OPERATIONS, operation)?.params ?? {})];

/** Display metadata for one command, or null when the registry has none. */
export const operationHelp = (name: string): OperationHelp | null => {
  const operation = lookup(OPERATIONS, name);
  return operation?.help ? { ...operation.help, required: Object.entries(operation.params).filter(([, spec]) => spec.required).map(([field]) => field) } : null;
};

/** Help for one option: the command override first, then the shared field help. */
export const paramHelp = (operation: string, field: string): ParameterHelp | null => {
  const record = lookup(OPERATIONS, operation);
  const spec = (record ? lookup<ParameterSpec>(record.params, field) : undefined) ?? lookup(COMMON_PARAMS, field);
  if (!spec) return null;
  const overrides = operationHelp(operation)?.params;
  const help = (overrides ? lookup<HelpFields>(overrides, field) : undefined) ?? lookup(PARAM_HELP, field) ?? {};
  return describeParameter(help, spec);
};
