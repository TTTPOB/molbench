import { businessError } from '@molbench/protocol/errors';
import type getHttpClient from './getHttpClient.ts';
type HttpClient = Pick<ReturnType<typeof getHttpClient>, 'get'>;
import { readNcbiResponse } from './ncbiResponses.ts';
import type { AssemblyReport } from './ncbiResponses.ts';

export async function taxonSuggest(httpClient: HttpClient, userInput: string) {
  const url = `https://api.ncbi.nlm.nih.gov/datasets/v2alpha/taxonomy/taxon_suggest/${userInput}`;
  const params = {
    taxon_resource_filter: 'TAXON_RESOURCE_FILTER_GENOME',
    tax_rank_filter: 'higher_taxon',
  };
  const resp = await httpClient.get(url, { params });
  const raw: unknown = resp.data;
  const taxons = readNcbiResponse('taxon', raw);

  // This might change if the API endpoint changes
  return taxons.filter((e) => e.rank === 'SPECIES');
}

export async function getReferenceAssemblyId(httpClient: HttpClient, taxonId: string) {
  const url = `https://api.ncbi.nlm.nih.gov/datasets/v2alpha/genome/taxon/${taxonId}/dataset_report?filters.reference_only=true`;
  const resp = await httpClient.get(url);
  const raw: unknown = resp.data;
  return readNcbiResponse('reference', raw)[0]?.accession ?? null;
}

export async function geneSuggest(httpClient: HttpClient, assemblyId: string, userInput: string) {
  const url = `https://api.ncbi.nlm.nih.gov/datasets/v2alpha/genome/accession/${assemblyId}/annotation_report?search_text=${userInput}`;
  const resp = await httpClient.get(url);
  const raw: unknown = resp.data;
  return readNcbiResponse('gene', raw);
}

export async function getInfoFromAssemblyId(httpClient: HttpClient, assemblyId: string) {
  const url = `https://api.ncbi.nlm.nih.gov/datasets/v2alpha/genome/accession/${assemblyId}/dataset_report?filters.assembly_version=all_assemblies`;
  const resp = await httpClient.get(url);
  const raw: unknown = resp.data;
  const reports = readNcbiResponse('assembly', raw);
  if (reports.length === 0) return null;

  const species = reports[0].organism;
  const exactAssemblyMatch = reports.find((report) => report.accession === assemblyId);
  let exactMatch: boolean | null = null;
  let newerAssembly: AssemblyReport['current_accession'] | null = null;
  let pairedAccession: AssemblyReport['paired_accession'] | null = null;
  if (!exactAssemblyMatch) {
    // The assembly ID is valid, but it's not an exact match to a particular version.
    // For example, passing GCA_000007565 will return entries, but the actual assembly versions
    // are GCA_000007565.1, GCA_000007565.2
    exactMatch = false;
    newerAssembly = reports[0].current_accession;
    pairedAccession = reports[0].paired_accession;
  } else {
    exactMatch = true;
    newerAssembly = exactAssemblyMatch.assembly_info.assembly_status !== 'current' ? exactAssemblyMatch.current_accession : null;
    pairedAccession = exactAssemblyMatch.paired_accession;
  }

  return { species, hasAnnotation: reports[0].annotation_info !== undefined, newerAssembly, exactMatch, pairedAccession };

}

export async function getInfoFromSequenceAccession(httpClient: HttpClient, sequenceAccession: string) {
  const url = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?id=${sequenceAccession}&db=nuccore&retmode=json`;
  // For example: https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?id=CP046095.1&db=nuccore&retmode=json

  const resp = await httpClient.get(url);
  const raw: unknown = resp.data;
  const entry = readNcbiResponse('nuccore', raw)[0];
  if (!entry) return null;
  const { taxid: taxId, accessionversion: sequenceAccessionStandard } = entry;
  const url2 = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?id=${taxId}&db=taxonomy&retmode=json`;
  const resp2 = await httpClient.get(url2);
  const rawTaxonomy: unknown = resp2.data;
  const taxonomy = readNcbiResponse('taxonomy', rawTaxonomy)[0];
  if (!taxonomy) throw businessError('NCBI_RESPONSE_INVALID');
  return { species: { tax_id: taxId, organism_name: taxonomy.scientificname }, sequenceAccessionStandard };
}

export async function getSequenceReports(httpClient: HttpClient, assemblyAccession: string) {
  const url = `https://api.ncbi.nlm.nih.gov/datasets/v2alpha/genome/accession/${assemblyAccession}/sequence_reports`;
  const response = await httpClient.get(url);
  const raw: unknown = response.data;
  return readNcbiResponse('sequence', raw);
}
