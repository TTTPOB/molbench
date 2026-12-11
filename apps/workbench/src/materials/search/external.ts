import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { CoreError } from '@molbench/core/document/shared';
import { t } from '@molbench/i18n';
import { extractLocation } from '@molbench/core/biologicalChecks';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import type { Location } from '@molbench/protocol/schema';
import type { searchRecord } from '@molbench/core/materialSearch/search';

interface ExternalBlastOptions {
  record: Parameters<typeof searchRecord>[0];
  location?: Location | null;
  strand?: number;
  externalRequestsEnabled?: boolean;
}

type SearchMolecule = Parameters<typeof searchRecord>[0]['data'];
const isExternalQueryDna = (data: SearchMolecule): data is NonNullable<SearchMolecule> & { sequence: string } => !!data?.sequence && !data.isProtein;

// This prepares a query page only; it never performs a request or invents BLAST results.
export function prepareExternalBlast({ record, location, strand = 1, externalRequestsEnabled = true }: ExternalBlastOptions) {
  const data = record?.data || record?.sequenceData;
  if (!isExternalQueryDna(data)) throw new CoreError('EXTERNAL_QUERY_DNA_REQUIRED', t('collab:business.EXTERNAL_QUERY_DNA_REQUIRED'));
  if (![1, -1].includes(strand)) throw new CoreError('EXTERNAL_QUERY_INVALID_STRAND', t('collab:business.EXTERNAL_QUERY_INVALID_STRAND'));
  const context = { length: data.sequence.length, circular: !!data.circular };
  location ??= { operator: 'join', parts: [{ span: { start: 0, end: context.length }, strand: 1 }] };
  let sequence = extractLocation(data, location).toUpperCase();
  if (!sequence.length) throw new CoreError('EXTERNAL_QUERY_INVALID_RANGE', t('collab:business.EXTERNAL_QUERY_INVALID_RANGE'));
  if (!dnaNonEmpty.test(sequence)) throw new CoreError('EXTERNAL_QUERY_INVALID_DNA', t('collab:business.EXTERNAL_QUERY_INVALID_DNA'));
  if (strand === -1) sequence = getReverseComplementSequenceString(sequence).toUpperCase();
  const prefilled = sequence.length <= 2000;
  const url = new URL('https://blast.ncbi.nlm.nih.gov/Blast.cgi');
  for (const [key, value] of Object.entries({ PROGRAM: 'blastn', PAGE_TYPE: 'BlastSearch', DATABASE: 'nt', ...(prefilled ? { QUERY: sequence } : {}) })) url.searchParams.set(key, value);
  return { service: 'NCBI BLAST', database: 'nt', program: 'blastn', serviceUrl: 'https://blast.ncbi.nlm.nih.gov/Blast.cgi', sourceName: record.recordName || data.name || record.name || record.path || t('collab:business.CURRENT_DNA_LABEL'), location: structuredClone(location), coordinateContext: context, strand, sequence, length: sequence.length, prefilled, networkAllowed: externalRequestsEnabled, url: externalRequestsEnabled ? url.href : null, status: 'prepared-not-submitted', message: !externalRequestsEnabled ? t('collab:business.EXTERNAL_REQUESTS_DISABLED') : prefilled ? t('collab:business.EXTERNAL_QUERY_DISCLOSURE') : t('collab:business.EXTERNAL_QUERY_LONG_SEQUENCE') };
}
