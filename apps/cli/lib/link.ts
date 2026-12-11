import { resolveConnection } from '@molbench/config';
import { t } from '@molbench/i18n/runtime';
import { DEEP_LINK_VIEWS, isDeepLinkView, parseDeepLinkTarget } from '@molbench/protocol/deepLinks';
import { splitArgv } from './args.ts';
import { BridgeClient } from './bridge.ts';
import { CliError } from './errors.ts';
import type { ExecuteOptions } from './execute.ts';
import { suggestClosest } from './suggest.ts';

const targetOptions = ['range', 'annotation', 'primer', 'step'] as const;
const linkOptions = ['doc', 'sequenceId', 'view', ...targetOptions];

export const linkHelp = () => t('collab:cliLink.help', { views: DEEP_LINK_VIEWS.join('|') });

export async function linkCommand({ raw, positionals }: ReturnType<typeof splitArgv>, options: ExecuteOptions) {
  if (positionals.length) throw new CliError('CLI_UNEXPECTED_ARGUMENT', { params: { operation: 'link' } });
  const query = new URLSearchParams();
  const target: Parameters<typeof parseDeepLinkTarget>[0] = {};
  for (const [name, value] of raw) {
    if (!linkOptions.some(option => option === name)) throw new CliError('CLI_UNKNOWN_FIELD', {
      params: { operation: 'link', field: name, allowed: linkOptions, suggestion: suggestClosest(name, linkOptions) },
    });
    if (typeof value !== 'string' || !value.trim()) throw new CliError('CLI_INVALID_VALUE', { params: { field: name, expected: 'string' } });
    if (name === 'sequenceId' && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))) {
      throw new CliError('CLI_INVALID_VALUE', { params: { field: name, expected: 'integer' } });
    }
    if (name === 'view' && !isDeepLinkView(value)) throw new CliError('CLI_INVALID_VALUE', { params: { field: name, allowed: DEEP_LINK_VIEWS } });
    const targetOption = targetOptions.find(option => option === name);
    if (targetOption) target[targetOption] = value;
    query.set(name === 'doc' ? 'documentKey' : name, value);
  }
  if (!parseDeepLinkTarget(target)) throw new CliError('LINK_INVALID_TARGET');
  const connection = resolveConnection(options);
  if (!connection.sessionId) throw new CliError('CLI_SESSION_REQUIRED');
  const client = new BridgeClient({ url: connection.bridge, sessionId: connection.sessionId, fetch: options.fetch });
  return client.link(query);
}
