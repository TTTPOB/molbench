import { exportOmissionNotices } from '@molbench/utils/metadataLosses';
import { errorDisplayMessage, t } from '@molbench/i18n/runtime';
import { readCanonicalDto } from '@molbench/protocol/messageCodec';
import { object, readRecord, readList, readText, readNumber } from './bridge.ts';
import type { runDryRun } from './dryrun.ts';

const records = (value: unknown) => readList(value).map(item => readRecord(item));
const count = (value: unknown) => value == null ? 0 : readList(value).length;

// Formatters are chosen by result type, never by command name.

const character = (value: unknown) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > 48 ? text.slice(0, 45) + '...' : text;
};

const table = (headers: readonly string[], rows: readonly (readonly unknown[])[]) => {
  const widths = headers.map((header, index) => Math.max(header.length, ...rows.map(row => String(row[index] ?? '').length)));
  const render = (row: readonly unknown[]) => row.map((cell, index) => String(cell ?? '').padEnd(widths[index])).join('  ').trimEnd();
  return [render(headers), ...rows.map(render)].join('\n');
};

const scalar = (value: unknown) => {
  if (value === null || value === undefined) return 'none';
  if (Array.isArray(value)) return '[' + value.length + ' items]';
  if (typeof value === 'object') return '{' + Object.keys(value).length + ' fields}';
  if (typeof value === 'string') return character(value);
  return String(value);
};

export const formatHumanSelection = (input: unknown) => {
  const selections = readRecord(input);
  return 'human selection: ' + (selections.browser == null ? 'none' : JSON.stringify(selections.browser));
};

const featureCount = (item: Record<string, unknown>) => item.features == null ? 'omitted' : count(item.features);
const sequenceRow = (item: Record<string, unknown>) => [item.id, character(item.name), item.length + ' bp', item.topology, featureCount(item)];

const formatSequence = (item: Record<string, unknown>, header: string) => [
  header,
  '  name: ' + item.name + '  length: ' + item.length + ' bp  topology: ' + item.topology,
  '  mode: ' + (item.mode ?? 'unknown') + '  features: ' + featureCount(item) + '  requested strand: ' + (item.strand ?? 1),
  item.requestedSpan == null ? null : '  requested: ' + JSON.stringify({ span: item.requestedSpan }),
  item.bases === undefined ? null : '  bases: ' + character(item.bases) + ' (' + (item.basesLength ?? readText(item.bases, 'bases').length) + ' nt)',
  item.selections === undefined ? null : '  ' + formatHumanSelection(item.selections),
].filter(Boolean).join('\n');

const formatSequences = (result: Record<string, unknown>) => {
  const sequences = records(result.sequences);
  const header = 'document: ' + (result.documentKey ?? 'unknown') + '  mode: ' + (result.mode ?? 'unknown') + '  ' + sequences.length + ' sequence(s)';
  if (!sequences.length) return header + '\nno sequences in this document\n' + formatHumanSelection(result.selections);
  if (sequences.length === 1) return formatSequence(sequences[0], header + '  #' + sequences[0].id);
  return header + '\n' + formatHumanSelection(result.selections) + '\n' + table(['#', 'name', 'length', 'topology', 'features'], sequences.map(sequenceRow));
};

const candidateLabel = (label: unknown) => {
  if (typeof label === 'string') return label;
  const descriptor = readRecord(label);
  return descriptor.code + ' ' + JSON.stringify(descriptor.params);
};

const candidateRow = (candidate: Record<string, unknown>) => [candidate.candidateId, candidate.kind ?? 'operation', candidateLabel(candidate.label ?? candidate.name ?? ''),
  candidate.length ?? (candidate.sequence == null ? undefined : readRecord(candidate.sequence).length) ?? '', count(candidate.warnings)];


const formatCandidates = (result: Record<string, unknown>, documentKey?: unknown) => {
  if (result.status === 'computing') return 'preview: computing' + (result.previewId ? '  preview: ' + result.previewId : '');
  const candidates = records(result.candidates);
  const lines = [
    'preview: ' + (result.status ?? 'unknown') + (result.method ? '  method: ' + result.method : '') + (result.previewId ? '  preview: ' + result.previewId : ''),
    table(['candidateId', 'kind', 'label', 'length', 'warnings'], candidates.map(candidateRow)),
  ];
  const target = !result.workspacePreview && documentKey ? ' --doc ' + documentKey : '';
  for (const candidate of candidates) {
    const prefix = candidates.length > 1 ? '[' + candidate.candidateId + '] ' : '';
    if (candidate.destination === 'new-molecule') lines.push(prefix + 'destination: new unsaved independent DNA document (source unchanged)');
    if (candidate.destination === 'current-document') lines.push(prefix + 'destination: current document');
    const affected = count(candidate.affectedSteps) > 0;
    if (affected) lines.push(prefix + 'affectedSteps: ' + JSON.stringify(candidate.affectedSteps));
    if (candidate.candidateId && result.method !== 'replay_project' && candidate.canCommit !== false) {
      if (affected) lines.push(prefix + 'Review affected steps before committing. Add --confirmAffectedSteps only if you agree.');
      else lines.push(prefix + 'commit one: molbench commit ' + candidate.candidateId + target);
    } else if (Array.isArray(candidate.next) && candidate.next.length) {
      const next = readRecord(candidate.next[0]);
      lines.push(prefix + 'next: ' + formatCommand(next) + (next.operation === 'exportNativeFile' ? ' --json' : ''));
    }
    if (candidate.referenceObservation) lines.push(prefix + 'reference: ' + JSON.stringify(candidate.referenceObservation));
    if (candidate.attachmentOverwrites) lines.push(prefix + 'attachment overwrites: ' + JSON.stringify(candidate.attachmentOverwrites));
    for (const warning of records(candidate.warnings ?? [])) lines.push(prefix + 'warning: ' + JSON.stringify(warning));
    const history = historyImpactLine(candidate.historyImpact);
    if (history) lines.push(prefix + history);
    if (candidate.deletionImpact) lines.push(prefix + 'deletion: ' + JSON.stringify(candidate.deletionImpact));
  }
  return lines.join('\n');
};

// An edit preview is not a candidate yet: report its target and the failed checks,
// leaving the full DTO and every checked row to --json.
const formatEditPreview = (result: Record<string, unknown>) => {
  const checks = records(result.checks ?? []);
  return [
    'edit preview: target #' + result.targetId + '  checks: ' + checks.length + ' (' + checks.filter(row => row.status === 'fail').length + ' fail)',
    ...checks.filter(row => row.status === 'fail').map(row => '  fail: ' + character(row.label)),
  ].join('\n');
};

// Commit metadata stays separate from document identity and the persisted state.
const formatCommitted = (value: Record<string, unknown>) => {
  const outputIds = readList(value.outputIds);
  return [
    value.baseState ? 'committed: revision ' + readRecord(value.baseState).revision + (value.documentKey ? '  document: ' + value.documentKey : '')
      : 'committed: document ' + value.documentKey,
    'output ids: ' + (outputIds.length ? outputIds.join(', ') : 'none'),
  ].join('\n');
};

const formatComparison = (result: Record<string, unknown>) => {
  const first = result.alignment == null ? undefined : readList(result.alignment)[0];
  const length = first == null ? 0 : typeof first === 'string' || Array.isArray(first) ? first.length : readRecord(first).length;
  return [
    'equivalent: ' + result.equivalent,
    'differences: ' + count(result.differences) + ' in ' + count(result.differenceGroups) + ' group(s)',
    'alignment columns: ' + (result.columns == null ? length ?? 0 : count(result.columns)),
    result.mappingStatus ? 'mapping: ' + result.mappingStatus : null,
  ].filter(Boolean).join('\n');
};

const primerRow = (primer: Record<string, unknown>) => {
  const search = primer.bindingSearch == null ? primer.bindingSearch : readRecord(primer.bindingSearch);
  return [primer.primerId ?? primer.id ?? '', character(primer.name ?? ''), primer.bindingStatus ?? primer.status ?? 'unknown',
    search ? (search.status ?? 'searched') + ' (' + count(search.candidates) + ' site(s))' : 'not searched'];
};

const formatChecks = (result: Record<string, unknown>) => {
  const primers = records(result.primers);
  return [
    primers.length + ' primer(s) checked  mode: ' + (result.mode ?? 'unknown'),
    table(['#', 'name', 'binding', 'search'], primers.map(primerRow)),
    result.heterodimer === undefined ? null : 'heterodimer: ' + (result.heterodimer ? 'reported' : 'none'),
  ].filter(Boolean).join('\n');
};

const formatAnnotations = (result: Record<string, unknown>) => {
  if (result.status === 'empty') return 'no annotation change';
  const annotations = result.annotations == null ? result.annotations : readRecord(result.annotations);
  const sequences = records(annotations?.sequences ?? []);
  return [
    'annotation change: ' + (annotations?.removed ?? 0) + ' removed, ' + (annotations?.added ?? 0) + ' added, ' + (annotations?.updated ?? 0) + ' updated',
    sequences.length ? table(['#', 'removed', 'added', 'updated'], sequences.map(item => [item.sequenceId, item.removed, item.added, item.updated])) : null,
  ].filter(Boolean).join('\n');
};



const formatWorkspace = (state: Record<string, unknown>) => {
  const workspace = state.workspace == null ? state.workspace : readRecord(state.workspace);
  const active = state.activeDocument == null ? state.activeDocument : readRecord(state.activeDocument);
  const opened = records(state.documents ?? workspace?.openedDocuments ?? []);
  return [
    'mode: ' + (state.mode ?? 'unknown') + '  active: ' + (active ? active.name ?? '(unnamed)' : 'none') + ' (' + (active?.documentKey ?? 'none') + ')',
    'documents: ' + opened.length + '  views: ' + readList(state.views).length + '  sequences: ' + count(state.sequences ?? workspace?.sequences) + '  primers: ' + count(state.primers ?? workspace?.primers),
    opened.length ? table(['documentKey', 'kind', 'name', 'dirty'], opened.map(document => [document.documentKey, document.kind, character(document.name ?? '(unnamed)'), document.dirty])) : null,
    ...Object.entries(readRecord(state.selections ?? {})).map(([viewport, value]) => viewport + ' selection: ' + JSON.stringify(readRecord(value).selection)),
  ].filter(Boolean).join('\n');
};

const formatGeneric = (result: unknown) => {
  if (result === null || result === undefined) return 'no result';
  if (typeof result !== 'object') return String(result);
  return Object.entries(result).map(([key, value]) => key + ': ' + scalar(value)).join('\n');
};

/** Pick a formatter from the shape of the published result. */
export function formatResult(input: unknown, options: { documentKey?: unknown } = {}) {
  const text = formatContentResult(input, options);
  if (!object(input) || !Array.isArray(input.omitted)) return text;
  const omitted = records(input.omitted);
  if (omitted.length > 1 && readRecord(omitted[0].fetch).operation === 'inspectWorkspace') {
    const command = formatCommand(readRecord(omitted[0].fetch));
    if (omitted.every(item => formatCommand(readRecord(item.fetch)) === command)) {
      return text + '\nomitted: ' + omitted.length + ' fields; fetch: ' + command + ' --json';
    }
  }
  if (Array.isArray(input.sequences) && omitted.every(item => {
    const fetch = readRecord(item.fetch);
    return fetch.operation === 'inspectSequence' && Number.isSafeInteger(readRecord(fetch.params).sequenceId);
  })) {
    const groups = new Map<string, { params: Record<string, unknown>; ids: Set<unknown>; fields: Set<string> }>();
    for (const item of omitted) {
      const { sequenceId, ...params } = readRecord(readRecord(item.fetch).params);
      const key = JSON.stringify(params);
      const group = groups.get(key) ?? { params, ids: new Set<unknown>(), fields: new Set<string>() };
      group.ids.add(sequenceId);
      group.fields.add(String(item.path).replace(/^sequences\[\d+\]\./, ''));
      groups.set(key, group);
    }
    return [text, ...Array.from(groups.values(), ({ params, ids, fields }) => {
      const command = formatCommand({ operation: 'inspectSequence', params: { sequenceIds: [...ids].join(','), ...params } });
      return 'omitted: ' + [...fields].join(', ') + '; fetch: ' + command + ' --json';
    })].join('\n');
  }
  return [text, ...omitted.map(item => {
    return 'omitted: ' + item.path + ' (' + item.size + ' bytes); fetch: ' + formatCommand(readRecord(item.fetch)) + ' --json';
  })].join('\n');
}
const shellArgument = (value: string) => /^[\w:./-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";
function formatCommand(fetch: Record<string, unknown>) {
  return 'molbench ' + fetch.operation + Object.entries(readRecord(fetch.params)).map(([key, value]) => ' --' + (key === 'documentKey' ? 'doc' : key) + ' ' + shellArgument(typeof value === 'string' ? value : JSON.stringify(value))).join(' ');
}
const formatReferencePath = (value: unknown) => {
  const location = readRecord(value);
  return (location.rootLabel ?? location.rootId) + '/' + location.path;
};

function formatReferences(result: Record<string, unknown>) {
  const lines = ['reference graph: ' + result.graphCheck + (result.inaccessibleReason ? ' (' + result.inaccessibleReason + ')' : '')];
  for (const reference of records(result.references)) {
    const locator = readRecord(reference.locator);
    const rooted = readRecord(locator.rooted);
    const path = formatReferencePath(reference.location ?? { rootLabel: rooted.root_label, rootId: rooted.root_id, path: rooted.rel_path });
    const change = [reference.changeReason, reference.materialLayer].filter(Boolean).join(', ');
    lines.push('#' + reference.sourceId + ' ' + path + ': direct=' + (reference.direct ?? 'unchecked') + (change ? ' (' + change + ')' : '') + ', chain=' + reference.chain);
    if (reference.locationUpdated) lines.push('  ' + t('collab:projectReferences.locationUpdated'));
    if (Array.isArray(reference.relocationCandidates) && reference.relocationCandidates.length) {
      lines.push('  ' + t('collab:projectReferences.chooseLocation'));
      for (const candidate of reference.relocationCandidates) lines.push('  - ' + formatReferencePath(candidate));
    }
    for (const issue of [reference.issue, reference.chainIssue].filter(object)) {
      const chain = readList(issue.pathChain).map(formatReferencePath).join(' → ');
      lines.push('  ' + issue.code + ': ' + errorDisplayMessage(issue) + (chain ? ' [' + chain + ']' : ''));
    }
  }
  return lines.join('\n');
}

function formatContentResult(input: unknown, { documentKey }: { documentKey?: unknown } = {}) {
  if (object(input)) {
    const result = input;
    const annotations = object(result.annotations) ? result.annotations : undefined;
    const workspace = object(result.workspace) ? result.workspace : undefined;
    if (result.status === 'converted') {
      const { path, warning, warnings, ...summary } = result;
      return ['path: ' + path, formatGeneric(summary), warning, ...records(warnings).map(errorDisplayMessage)].filter(Boolean).join('\n');
    }
    if (result.status === 'exported' && result.omissions != null && count(result.omissions)) {
      const response = readCanonicalDto('SequenceExportResponse', { omissions: result.omissions });
      return [formatGeneric(result), ...exportOmissionNotices(response.omissions).map(errorDisplayMessage)].join('\n');
    }
    if (typeof result.graphCheck === 'string' && Array.isArray(result.references)) return formatReferences(result);
    if (object(result.referenceObservations)) {
      const { referenceObservations, ...opened } = result;
      return formatGeneric(opened) + '\n' + formatReferences(referenceObservations);
    }
    if (object(result.referenceInspectionError)) {
      const { referenceInspectionError, ...opened } = result;
      return formatGeneric(opened) + '\nreference check: ' + referenceInspectionError.code + ': ' + errorDisplayMessage(referenceInspectionError);
    }
    if (Array.isArray(result.outputIds)) return formatCommitted(result);
    const sequences = Array.isArray(result.sequences) ? readList(result.sequences) : undefined;
    if (sequences && result.documentKey !== undefined && result.coordinateSystem !== undefined) return formatSequences(result);
    if (result.id !== undefined && result.length !== undefined && result.topology !== undefined) return formatSequence(result, result.name + '  #' + result.id);
    if (Array.isArray(result.candidates)) return formatCandidates(result, documentKey);
    if (result.targetId !== undefined && Array.isArray(result.checks) && result.baseSequenceData !== undefined) return formatEditPreview(result);
    if (Array.isArray(result.alignment) && Array.isArray(result.differenceGroups)) return formatComparison(result);
    const primers = Array.isArray(result.primers) ? readList(result.primers) : undefined;
    if (primers?.length && object(primers[0]) && primers[0].bindingStatus !== undefined) return formatChecks(result);
    if (annotations?.sequences) return formatAnnotations(result);
    if (result.activeDocument !== undefined && (workspace?.openedDocuments || Array.isArray(result.documents))) return formatWorkspace(result);
  }
  return formatGeneric(input);
}
// A dry run reports what a commit would remove, in the same normalized shape every
// deleting preview publishes. The text is derived from the report data only, so no
// command needs its own prose here.
const describeWhere = (where: unknown) => Object.entries(readRecord(where)).map(([key, value]) => key + ' ' + (value === null ? 'none' : value)).join(', ');

const changeRow = (change: Record<string, unknown>) => {
  const ids = readList(change.ids ?? []), names = readList(change.names ?? []);
  return [change.what, change.count,
    ids.map((id, index) => '#' + id + (names[index] ? ' ' + names[index] : '')).join(', ') || names.join(', '),
    change.where ? describeWhere(change.where) : '', change.retained ? 'kept for Undo' : ''];
};

const historyImpactLine = (input: unknown) => {
  if (!input) return null;
  const impact = readRecord(input);
  const parts = [];
  if (impact.truncatedRedo) parts.push(impact.truncatedRedo + ' redo step(s) would be discarded');
  if (impact.trimmed) parts.push(impact.trimmed + ' oldest step(s) would be trimmed (limit ' + impact.limit + ')');
  return 'history: ' + (parts.length ? parts.join(', ') : 'no redo branch and no capacity trim');
};

/** Render one dry-run report: what would go away, what survives, what history costs. */
export function formatDeletionReport(report: Awaited<ReturnType<typeof runDryRun>>) {
  const lines = ['dry run: ' + report.operation
    + (report.preview && report.preview !== report.operation ? '  (preview: ' + report.preview + ')' : '')
    + (report.documentKey ? '  document: ' + report.documentKey : '')];
  lines.push('nothing changed: the preview was discarded.');
  if (!report.candidates.length) { lines.push('nothing would be removed.'); return lines.join('\n'); }
  report.candidates.forEach((candidate, index) => {
    if (report.candidates.length > 1) lines.push('candidate ' + (('candidateId' in candidate ? candidate.candidateId : undefined) ?? '#' + (index + 1)) + ':');
    const impact = candidate.deletionImpact == null ? candidate.deletionImpact : readRecord(candidate.deletionImpact);
    const changes = impact == null ? [] : records(impact.changes);
    if (!impact || !changes.length) lines.push('  nothing would be removed.');
    else {
      for (const line of table(['kind', 'count', 'records', 'where', ''], changes.map(changeRow)).split('\n')) lines.push('  ' + line);
      const kept = records(impact.retained).reduce((sum, change) => sum + readNumber(change.count, 'deletionImpact.retained.count'), 0);
      lines.push('  total: ' + readRecord(impact.totals).count + ' record(s)' + (kept ? ' (' + kept + ' kept for Undo)' : ''));
    }
    const history = historyImpactLine(candidate.historyImpact);
    if (history) lines.push('  ' + history);
  });
  return lines.join('\n');
}

