import { CliError, EXIT } from './errors.ts';
import { dryRunMode, isDeletionCommand } from './registry.ts';

import type { OperationName } from '@molbench/protocol/operations';
import { readRecord, readList, type BridgeClient } from './bridge.ts';
import type { PublishedState } from './bridge.ts';
const DELETION_REPORT_FORMAT = 'deletion-report-1';

/** Refusal for --dry-run on a command that deletes nothing (no request is sent). */
export const dryRunUnsupported = () => new CliError('CLI_DRY_RUN_UNSUPPORTED');

// The report is the part a script branches on: one row per prepared candidate with
// the same deletionImpact/historyImpact objects the preview published.
const summarize = (operation: OperationName, previewName: OperationName | null, documentKey: unknown, input: unknown) => {
  const result = input == null ? input : readRecord(input);
  if (result?.status === 'dry-run') {
    return { format: DELETION_REPORT_FORMAT, dryRun: true, operation, preview: previewName, documentKey,
      candidates: [{ deletionImpact: result.deletionImpact ?? null, historyImpact: result.historyImpact ?? null }] };
  }
  return { format: DELETION_REPORT_FORMAT, dryRun: true, operation, preview: previewName, documentKey,
    candidates: readList(result?.candidates ?? []).map(value => {
      const candidate = readRecord(value);
      return { candidateId: candidate.candidateId ?? null, deletionImpact: candidate.deletionImpact ?? null, historyImpact: candidate.historyImpact ?? null };
    }) };
};

/**
 * Run one deleting command as a dry run. A preview is really prepared (so the report
 * is the impact a commit would apply, not a second estimate) and then discarded; a
 * command without a preview declares its own dryRun field instead.
 */
export async function runDryRun({ name, params, state, client, documentKey }: { name: OperationName; params: Record<string, unknown>; state: PublishedState; client: BridgeClient; documentKey?: unknown }) {
  if (!isDeletionCommand(name)) throw dryRunUnsupported();
  const mode = dryRunMode(name);
  if (mode === 'field') {
    const { result } = await client.command(name, { ...params, dryRun: true }, { state });
    return summarize(name, null, documentKey, result);
  }
  const previewName = mode === 'previewDraft' ? 'previewDraft' : name;
  const { result } = await client.command(previewName, params, { state });
  try {
    // Drop the preview so a dry run leaves nothing prepared. discardPreview advances
    // stateEpoch, which is why the CLI README tells callers other candidates go stale.
    await client.command('discardPreview', { documentKey }, {});
  } catch (cause) {
    if (!(cause instanceof Error)) throw cause;
    const error: Error & { code?: unknown } = cause;
    throw new CliError('CLI_DRY_RUN_NOT_DISCARDED', { params: { documentKey, reason: error.code }, exitCode: EXIT.command });

  }
  return summarize(name, previewName, documentKey, result);
}
