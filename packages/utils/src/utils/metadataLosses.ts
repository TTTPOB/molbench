import type { ExportOmission, MetadataLoss } from '@molbench/protocol/schema';

export type MetadataLossNotice = {
  code: 'MOLECULE_METADATA_LOSS' | 'MOLECULE_PART_METADATA_LOSS' | 'MOLECULE_ANNOTATION_OMITTED'
    | 'IMPORT_LOCATION_FUZZINESS_DROPPED' | 'IMPORT_LOCATION_OMITTED' | 'IMPORT_ANNOTATION_LOCATION_OMITTED';
  annotationId?: MetadataLoss['annotationId'];
  collection?: string;
  params: { name: string; fields: string; reason: string; parts: string };
};

/** Keep loss notices language-independent so previews and reopened reports translate live. */
export function metadataLossNotices(losses: readonly MetadataLoss[]): MetadataLossNotice[] {
  return losses.map(loss => {
    let code: MetadataLossNotice['code'] = loss.omittedFeature ? 'MOLECULE_ANNOTATION_OMITTED' : loss.partIndices?.length ? 'MOLECULE_PART_METADATA_LOSS' : 'MOLECULE_METADATA_LOSS';
    if (loss.code === 'IMPORT_LOCATION_FUZZINESS_DROPPED') code = 'IMPORT_LOCATION_FUZZINESS_DROPPED';
    if (loss.code === 'IMPORT_LOCATION_OMITTED') code = loss.omittedFeature ? 'IMPORT_ANNOTATION_LOCATION_OMITTED' : 'IMPORT_LOCATION_OMITTED';
    return {
      code,
      annotationId: loss.annotationId,
      collection: loss.collection,
      params: {
        name: String(loss.annotationName ?? loss.annotationId ?? loss.sequenceId ?? loss.collection ?? ''),
        fields: (loss.fields ?? []).join(', '),
        reason: loss.code ?? '',
        parts: (loss.partIndices ?? []).map(index => index + 1).join(', '),
      },
    };
  });
}

export type ExportOmissionNotice = {
  code: 'SEQUENCE_EXPORT_LOCATION_OMITTED' | 'SEQUENCE_EXPORT_QUALIFIERS_OMITTED' | 'SEQUENCE_EXPORT_STRAND_UNREPRESENTED' | 'SEQUENCE_EXPORT_PRIMER_SEQUENCE_OMITTED';
  params: { name: string; fields: string };
};

/** Standard-file limitations are presented separately from losses in algorithm products. */
export function exportOmissionNotices(omissions: readonly ExportOmission[]): ExportOmissionNotice[] {
  const notices: ExportOmissionNotice[] = [];
  for (const omission of omissions) {
    const primerSequence = omission.collection === 'primers' && omission.omittedQualifiers?.includes('sequence');
    const otherFields = (omission.omittedQualifiers ?? []).filter(field => !(primerSequence && field === 'sequence'));
    const params = { name: String(omission.name ?? omission.id ?? omission.collection ?? ''), fields: otherFields.join(', ') };
    if (omission.omittedFeature || (omission.omittedParts ?? 0) > 0) notices.push({ code: 'SEQUENCE_EXPORT_LOCATION_OMITTED', params });
    if (omission.strandUnrepresented) notices.push({ code: 'SEQUENCE_EXPORT_STRAND_UNREPRESENTED', params });
    if (primerSequence) notices.push({ code: 'SEQUENCE_EXPORT_PRIMER_SEQUENCE_OMITTED', params });
    if (otherFields.length) notices.push({ code: 'SEQUENCE_EXPORT_QUALIFIERS_OMITTED', params });
  }
  return notices;
}
