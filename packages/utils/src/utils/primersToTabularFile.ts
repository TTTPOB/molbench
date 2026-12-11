import { formatDeltaG, formatGcContent, formatMeltingTemperature } from '@molbench/utils/primerDetailsFormatting';

import type { Primer, PrimerDetailsResponse, Source, ThermodynamicResult } from '@molbench/protocol/schema';
// Length is derived by the UI endpoint wrapper, not carried by the backend metrics response.
type StructureExportInput = Pick<ThermodynamicResult, 'melting_temperature' | 'deltaG'>;
type PrimerExportInput = Pick<Primer, 'id' | 'name' | 'sequence'> & Pick<PrimerDetailsResponse, 'melting_temperature' | 'gc_content'> & { length?: number; homodimer?: StructureExportInput | null; hairpin?: StructureExportInput | null };
type BindingExportInput = Pick<PrimerExportInput, 'id' | 'length' | 'melting_temperature' | 'gc_content'>;
// This is the serializer's read-only projection of the UI composition, not a PCR endpoint DTO.
type PcrExportInput = { sourceId?: Source['id']; fwdPrimer: BindingExportInput; rvsPrimer: BindingExportInput; heterodimer?: StructureExportInput | null };
export function primerTabularRows(primerDetails: readonly PrimerExportInput[], pcrDetails: readonly PcrExportInput[]) {
  if (primerDetails.length === 0) {
    return [];
  }
  return primerDetails.map((primer) => {
    const pcrDetail = pcrDetails.find(({ fwdPrimer, rvsPrimer }) => fwdPrimer.id === primer.id || rvsPrimer.id === primer.id);
    const pcrPrimer = pcrDetail && (primer.id === pcrDetail.fwdPrimer.id ? pcrDetail.fwdPrimer : pcrDetail.rvsPrimer);
    return {
      id: primer.id,
      name: primer.name,
      sequence: primer.sequence,
      length: primer.length,
      melting_temperature: formatMeltingTemperature(primer.melting_temperature),
      gc_content: formatGcContent(primer.gc_content),
      homodimer_melting_temperature: formatMeltingTemperature(primer.homodimer?.melting_temperature),
      homodimer_deltaG: formatDeltaG(primer.homodimer?.deltaG),
      hairpin_melting_temperature: formatMeltingTemperature(primer.hairpin?.melting_temperature),
      hairpin_deltaG: formatDeltaG(primer.hairpin?.deltaG),
      pcr_source_id: pcrDetail ? pcrDetail.sourceId : '',
      binding_length: pcrPrimer ? pcrPrimer.length : '',
      binding_melting_temperature: formatMeltingTemperature(pcrPrimer?.melting_temperature),
      binding_gc_content: formatGcContent(pcrPrimer?.gc_content),
      heterodimer_melting_temperature: formatMeltingTemperature(pcrDetail?.heterodimer?.melting_temperature),
      heterodimer_deltaG: formatDeltaG(pcrDetail?.heterodimer?.deltaG),
    };
  });

}

export default function primersToTabularFile(primerDetails: readonly PrimerExportInput[], pcrDetails: readonly PcrExportInput[], separator: string) {
  const rowsAsObjects = primerTabularRows(primerDetails, pcrDetails);
  if (!rowsAsObjects.length) return '';
  const headers = Object.keys(rowsAsObjects[0]);
  const rows = rowsAsObjects.map(row => Object.values(row).join(separator));
  const out = [headers.join(separator), ...rows].join('\n');

  return out;
}
