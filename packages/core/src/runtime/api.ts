import { validateSourceCuts } from '../document/projectEnvelope.ts';
import { readAlgorithmJson, readAlgorithmError } from '@molbench/utils/error2String';
import { moleculeRecord, recordMolecule } from '@molbench/utils/sequenceRecord';
import { hasSequence } from '@molbench/utils/sequenceValidation';
import { withDisambiguatedAnnotationIds } from '../document/editAdapter.ts';
import { businessError, algorithmPolicyError } from '@molbench/protocol/errors';
import type { GatewaySitesResponse, Molecule, AlignSangerResponse, DuplexEndsResponse, MoleculeProductsResponse, PrimerBindingsResponse, PrimerBindingsBatchResponse, PrimerDesignResponse, PrimerDetailsResponse, ThermodynamicResult } from '@molbench/protocol/schema';

type Responses = {
  duplex_ends: DuplexEndsResponse;
  edit_duplex_ends: DuplexEndsResponse;
  primer_bindings: PrimerBindingsResponse;
  primer_bindings_batch: PrimerBindingsBatchResponse;
  primer_details: PrimerDetailsResponse;
  primer_heterodimer: ThermodynamicResult;
  'primer_design/simple_pair': PrimerDesignResponse;
  'primer_design/homologous_recombination': PrimerDesignResponse;
  'primer_design/gateway_bp': PrimerDesignResponse;
  'primer_design/ebic': PrimerDesignResponse;
  'primer_design/gibson_assembly': PrimerDesignResponse;
  'annotation/get_gateway_sites': GatewaySitesResponse;
  align_sanger: AlignSangerResponse;
};
export type AlgorithmResponseFor<Path extends string> = Path extends keyof Responses ? Responses[Path] : MoleculeProductsResponse;

function product(molecule: Molecule, status: number) {
  if (!hasSequence(molecule)) throw businessError('ALGORITHM_RESPONSE_INVALID', { status });
  const normalized = recordMolecule(withDisambiguatedAnnotationIds(moleculeRecord(molecule)));
  return { ...normalized, sequence: molecule.sequence };
}

/** Resolve product-local identities only after checking the successful product message. */
export async function readAlgorithmResponse(response: Response, operation: string) {
  const result = await readAlgorithmJson(response, operation, 'MoleculeProductsResponse');
  if (result.sources.length !== result.sequences.length) throw businessError('ALGORITHM_RESPONSE_INVALID', { status: response.status });
  return Object.assign(result, {
    sources: result.sources.map(source => {
      validateSourceCuts(source, 'source', () => { throw businessError('ALGORITHM_RESPONSE_INVALID', { status: response.status }); });
      return source;
    }),
    sequences: result.sequences.map(molecule => product(molecule, response.status)),
  });
}

async function readDuplexResponse(response: Response, operation: string) {
  const result = await readAlgorithmJson(response, operation, 'DuplexEndsResponse');
  return Object.assign(result, { sequence: product(result.sequence, response.status) });
}

export const api = createApi();
export type AlgorithmApi = ReturnType<typeof createApi>;

export function createApi({ request = (...args: Parameters<typeof fetch>) => fetch(...args) }: {
  request?: (path: string, options?: RequestInit) => Promise<Response>;
} = {}) {
  function api<Path extends keyof Responses>(path: Path, data: unknown, options?: Record<string, unknown>): Promise<AlgorithmResponseFor<Path>>;
  function api(path: string, data: unknown, options?: Record<string, unknown>): ReturnType<typeof readAlgorithmResponse>;
  async function api(path: string, data: unknown, options: Record<string, unknown> = {}) {
    const query = new URLSearchParams();
    Object.entries(options).forEach(([key, value]) => (Array.isArray(value) ? value : [value]).forEach((item: unknown) => { if (item != null) query.append(key, String(item)); }));
    const json = JSON.stringify(data);
    // The large batch body is already UTF-8 before fetch constructs its request.
    const body = path === 'primer_bindings_batch' ? new Blob([json], { type: 'application/json' }) : json;
    const response = await request(`/api/${path}${query.size ? `?${query}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    if (!response.ok) {
      const failure = await readAlgorithmError(response, path);
      const detail = failure.detail ?? failure.body;
      throw algorithmPolicyError(detail) || businessError('ALGORITHM_REQUEST_FAILED', { v0: path, v1: typeof detail === 'string' ? detail : JSON.stringify(detail) });
    }
    switch (path) {
      case 'duplex_ends':
      case 'edit_duplex_ends': return readDuplexResponse(response, path);
      case 'primer_bindings': return readAlgorithmJson(response, path, 'PrimerBindingsResponse');
      case 'primer_bindings_batch': return readAlgorithmJson(response, path, 'PrimerBindingsBatchResponse');
      case 'primer_details': return readAlgorithmJson(response, path, 'PrimerDetailsResponse');
      case 'primer_heterodimer': return readAlgorithmJson(response, path, 'ThermodynamicResult');
      case 'primer_design/simple_pair':
      case 'primer_design/homologous_recombination':
      case 'primer_design/gateway_bp':
      case 'primer_design/gibson_assembly':
      case 'primer_design/ebic': return readAlgorithmJson(response, path, 'PrimerDesignResponse');
      case 'annotation/get_gateway_sites': return readAlgorithmJson(response, path, 'GatewaySitesResponse');
      case 'align_sanger': return readAlgorithmJson(response, path, 'AlignSangerResponse');
      default: return readAlgorithmResponse(response, path);
    }
  }
  return api;
}
