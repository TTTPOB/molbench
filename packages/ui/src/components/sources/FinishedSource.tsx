import { t, useTranslation } from '@molbench/i18n';
import React from 'react';
import { useSelector } from 'react-redux';
import { Box, Button, Divider, Typography } from '@mui/material';
import WorkbenchDialog from '../dialogs/WorkbenchDialog';
import { isEqual } from 'lodash-es';
import { enzymesInRestrictionEnzymeDigestionSource } from '@molbench/utils/sourceFunctions';
import { usePCRDetails } from '../primers/primer_details/usePCRDetails';
import PCRTable from '../primers/primer_details/PCRTable';
import RequestStatusWrapper from '../form/RequestStatusWrapper';
import repositoryMetadata from '@molbench/utils/repositoryMetadata';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

type Source = ProjectSnapshotData['sources'][number];
type SourceProps = { source: Source };
type SourceState = { cloning: Pick<ProjectSnapshotData, 'sources' | 'primers'> };

function EuroscarfMessage({ source }: SourceProps) {
  const { t } = useTranslation('ui');
  const { repository_id: repositoryId } = source;
  return (
    <>{t('ui:plasmid')}{' '}
      <strong>
        <a href={`http://www.euroscarf.de/plasmid_details.php?accno=${repositoryId}`} target="_blank" rel="noopener noreferrer">
          {repositoryId}
        </a>
      </strong>
      {' '}{t('ui:from_euroscarf')}</>
  );
}

function WeKwikGeneMessage({ source }: SourceProps) {
  const { t } = useTranslation('ui');
  const { repository_id: repositoryId } = source;
  return (
    <>{t('ui:plasmid')}{' '}
      <strong>
        <a href={`https://wekwikgene.wllsb.edu.cn/plasmids/${repositoryId}`} target="_blank" rel="noopener noreferrer">
          {repositoryId}
        </a>
      </strong>
      {' '}{t('ui:from_wekwikgene')}</>
  );
}

function BenchlingMessage({ source }: SourceProps) {
  const { t } = useTranslation('ui');
  const { repository_id: repositoryId } = source;
  if (repositoryId === undefined) throw new Error('Benchling source requires repository_id.');
  const editUrl = repositoryId.replace(/\.gb$/, '/edit');
  return (
    <>{t('ui:request_to_benchling')}<strong>
        <a href={editUrl} target="_blank" rel="noopener noreferrer">{t('ui:link')}</a>
      </strong>
      )
    </>
  );
}

function SnapGenePlasmidMessage({ source }: SourceProps) {
  const { t } = useTranslation('ui');
  const { repository_id: repositoryId } = source;
  if (repositoryId === undefined) throw new Error('SnapGene source requires repository_id.');
  const [plasmidSet, plasmidName] = repositoryId.split('/');
  return (
    <>{t('ui:plasmid')}{' '}
      <strong>
        <a href={`https://www.snapgene.com/plasmids/${plasmidSet}/${plasmidName}`} target="_blank" rel="noopener noreferrer">
          {plasmidName}
        </a>
      </strong>
      {' '}{t('ui:from_snapgene')}</>
  );
}

function OpenDNACollectionsMessage({ source }: SourceProps) {
  const { t } = useTranslation('ui');
  const { repository_id: repositoryId, sequence_file_url: sequenceFileUrl } = source;
  if (repositoryId === undefined) throw new Error('Open DNA Collections source requires repository_id.');
  if (sequenceFileUrl === undefined) throw new Error('Open DNA Collections source requires sequence_file_url.');
  return (
    <>{t('ui:plasmid')}{' '}

      <a href={sequenceFileUrl.replace('https://assets.opencloning.org/open-dna-collections', 'https://github.com/Reclone-org/open-dna-collections/tree/main')} target="_blank" rel="noopener noreferrer">
        {repositoryId.split('/')[1]}
      </a>
      {' '}{' '}{t('ui:from_collection')}{' '}{' '}
      <a href={`https://github.com/Reclone-org/open-dna-collections/tree/main/${repositoryId.split('/')[0]}`} target="_blank" rel="noopener noreferrer">
        {repositoryId.split('/')[0]}
      </a>

      {' '}{t('ui:from')}<a href="https://github.com/Reclone-org/open-dna-collections" target="_blank" rel="noopener noreferrer">Open DNA Collections</a>
    </>
  );
}

function RepositoryIdMessage({ source, repositorySlug }: SourceProps & { repositorySlug: string }) {
  let url = '';
  if (repositorySlug === 'genbank') {
    url = `https://www.ncbi.nlm.nih.gov/nuccore/${source.repository_id}`;
  } else if (repositorySlug === 'addgene') {
    url = `https://www.addgene.org/${source.repository_id}/sequences/`;
  }
  return (
    <>
      {t('ui:repository_request', { repository: repositorySlug || source.type })}
      <strong>
        <a href={url} target="_blank" rel="noopener noreferrer">
          {source.repository_id}
        </a>
      </strong>
    </>
  );
}

function GatewayMessage({ source }: SourceProps) {
  const { t } = useTranslation('ui');
  return t('ui:gateway_reaction', { reaction: source.reaction_type });
}

function RecombinaseMessage({ source }: SourceProps) {
  const { t } = useTranslation('ui');
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const recombinases = source.recombinases || [];
  return (
    <>
      <Box>{t('ui:recombinase_reaction')}</Box>
      <Button onClick={() => setDialogOpen(true)}>{t('ui:see_info')}</Button>
      <WorkbenchDialog title={t('ui:recombinase_details')} open={dialogOpen} onClose={() => setDialogOpen(false)}>
        {recombinases.map((r, i) => (
          <Box key={`${r.site1}-${r.site2}-${i}`}>
            {i > 0 && <Divider sx={{ my: 2 }} />}
            <Box sx={{ py: 1 }}>
              {r.name && (
                <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 0.5 }}>
                  {r.name}
                </Typography>
              )}
              <Typography variant="body2" component="div" sx={{ fontFamily: 'monospace', fontSize: '0.9em' }}>
                <Box component="span" sx={{ color: 'text.secondary', fontFamily: 'inherit', fontWeight: 500 }}>
                  {r.site1_name || 'site1'}:
                </Box>{' '}
                {r.site1}
              </Typography>
              <Typography variant="body2" component="div" sx={{ fontFamily: 'monospace', fontSize: '0.9em', mt: 0.5 }}>
                <Box component="span" sx={{ color: 'text.secondary', fontFamily: 'inherit', fontWeight: 500 }}>
                  {r.site2_name || 'site2'}:
                </Box>{' '}
                {r.site2}
              </Typography>
            </Box>
          </Box>
        ))}
      </WorkbenchDialog>
    </>
  );
}

function IGEMMessage({ source }: SourceProps) {
  const { t } = useTranslation('ui');
  // Split repository_id by the first -, the first part is the part name, the rest is the backbone,
  // but there may be more than one -
  const { repository_id: repositoryId } = source;
  if (repositoryId === undefined) throw new Error('iGEM source requires repository_id.');
  const indexOfDash = repositoryId.indexOf('-');
  if (indexOfDash === -1) {
    return (
      <>
        {t('ui:igem_plasmid_from', { id: repositoryId })}
        <a href="https://airtable.com/appgWgf6EPX5gpnNU/shrb0c8oYTgpZDRgH/tblNqHsHbNNQP2HCX" target="_blank" rel="noopener noreferrer">2024 iGEM Distribution</a>
      </>
    );
  }
  const partName = repositoryId.substring(0, indexOfDash);
  const backbone = repositoryId.substring(indexOfDash + 1);
  const { sequence_file_url: sequenceFileUrl } = source;
  if (sequenceFileUrl === undefined) throw new Error('iGEM source requires sequence_file_url.');
  // The iGEM producer derives this filename from the catalog's numeric plasmid ID.
  const collectionMatch = sequenceFileUrl.match(/(\d+)\.gb$/);
  if (!collectionMatch) throw new Error('iGEM source requires a numeric GenBank collection URL.');
  const indexInCollection = collectionMatch[1];
  return (
    <>
      <div>
        {'iGEM '}
        <a href={sequenceFileUrl} target="_blank" rel="noopener noreferrer">{t('ui:plasmid_199')}</a>
        {t('ui:containing_part')}
        <a href={`https://parts.igem.org/Part:${partName}`} target="_blank" rel="noopener noreferrer">{partName}</a>
        {t('ui:backbone_from', { backbone: backbone })}
        <a href="https://airtable.com/appgWgf6EPX5gpnNU/shrb0c8oYTgpZDRgH/tblNqHsHbNNQP2HCX" target="_blank" rel="noopener noreferrer">2024 iGEM Distribution</a>
      </div>
      <div style={{ marginTop: '10px' }}>
        {t('ui:annotated_with')}
        <a href="https://github.com/mmcguffi/pLannotate" target="_blank" rel="noopener noreferrer">
          pLannotate
        </a>
        {t('ui:see_report_201')}
        <a href={`https://github.com/manulera/annotated-igem-distribution/blob/master/results/reports/${indexInCollection}.csv`} target="_blank" rel="noopener noreferrer">{t('ui:here')}</a>
      </div>
    </>
  );
}

function SEVAPlasmidMessage({ source }: SourceProps) {
  const { t } = useTranslation('ui');
  return (
    <div>
      {t('ui:seva_plasmid')}
      <a href={source.sequence_file_url} target="_blank" rel="noopener noreferrer">
        {source.repository_id}
      </a>
    </div>
  );
}

function PCRMessage({ source }: SourceProps) {
  const { t } = useTranslation('ui');
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const primers = useSelector((state: SourceState) => state.cloning.primers, isEqual);
  const { pcrDetails, retryGetPCRDetails, requestStatus } = usePCRDetails([source]);
  const [fwdPrimer, rvsPrimer] = [source.input[0].sequence, source.input[2].sequence];
  const forward = primers.find(p => fwdPrimer === p.id), reverse = primers.find(p => rvsPrimer === p.id);
  if (!forward || !reverse) throw new Error('PCR source refers to a missing primer.');
  return (
    <div>
      <div>
        {t('ui:pcr_with_primers', {
          forward: forward.name,
          reverse: reverse.name,
        })}
      </div>
      <RequestStatusWrapper requestStatus={requestStatus} retry={retryGetPCRDetails}>
        <Button onClick={() => setDialogOpen(true)}>{t('ui:see_pcr_details')}</Button>
      </RequestStatusWrapper>
      {pcrDetails.length > 0 && dialogOpen && (
        <WorkbenchDialog title={t('ui:see_pcr_details')} open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="md">
          <PCRTable pcrDetail={pcrDetails[0]} />
        </WorkbenchDialog>
      )}
    </div>
  );
}

function FileMessage({ source }: SourceProps) {
  const file = source.sequence_file_dialect
    ? t('ui:genbankDialect.sourceFile', { file: source.file_name, dialect: t('ui:genbankDialect.' + source.sequence_file_dialect + '.label') })
    : source.file_name;
  const common = t('ui:read_from_file', { file });
  if (source.coordinates) {
    const coordinates = t('ui:then_extracted_subsequence', { coordinates: source.coordinates });
    return (
      <>
        <div>
          {`${common},`}
        </div>
        <div style={{ marginTop: '5px' }}>
          {coordinates}
        </div>
      </>
    );
  }
  return common;
}

function HomologousRecombinationMessage({ source }: SourceProps) {
  const { t } = useTranslation('ui');
  if (source.input.length === 1) {
    return (
      <>{t('ui:excission_by_homologous_recombination')}</>
    );
  }
  return (
    <>{t('ui:homologous_recombination_with')}{source.input[0].sequence}{' '}{t('ui:as_template_and')}{' '}{source.input[1].sequence}{t('ui:as_insert')}</>
  );
}

function GenomeCoordinatesMessage({ source }: SourceProps) {
  const { t } = useTranslation('ui');
  const { coordinates, assembly_accession: assemblyAccession, locus_tag: locusTag, gene_id: geneId } = source;
  if (coordinates == null) throw new Error('Genome source requires coordinates.');
  if (assemblyAccession != null && typeof assemblyAccession !== 'string') throw new Error('Genome source assembly_accession must be a string.');
  if (locusTag != null && typeof locusTag !== 'string') throw new Error('Genome source locus_tag must be a string.');
  if (geneId != null && typeof geneId !== 'number') throw new Error('Genome source gene_id must be a number.');
  const strand = coordinates.includes('complement') ? -1 : 1;
  const coordinateString = coordinates.replace('complement(','').replace(')','');
  return (
    <>
      <h4 style={{ marginBottom: '5px' }}>{t('ui:genome_region')}</h4>
      {assemblyAccession && (
        <div>
          <strong>{t('ui:assembly')}</strong>
          {' '}
          <a href={`https://www.ncbi.nlm.nih.gov/datasets/genome/${assemblyAccession}`} target="_blank" rel="noopener noreferrer">{assemblyAccession}</a>
        </div>
      )}
      <div>
        <strong>{t('ui:coords')}</strong>
        {' '}
        <a href={`https://www.ncbi.nlm.nih.gov/nuccore/${source.repository_id}`} target="_blank" rel="noopener noreferrer">{source.repository_id}</a>
        {` (${coordinateString}, ${strand})`}
      </div>
      {locusTag && (
        <div>
          <strong>{t('ui:locus_tag')}</strong>
          {' '}
          {locusTag}
        </div>
      )}
      {geneId && (
        <div>
          <strong>{t('ui:gene_id')}</strong>
          {' '}
          <a href={`https://www.ncbi.nlm.nih.gov/gene/${geneId}`} target="_blank" rel="noopener noreferrer">
            {geneId}
          </a>
        </div>
      )}

    </>
  );
}

function FinishedSource({ sourceId }: { sourceId: number }) {
  const { t } = useTranslation('ui');
  const source = useSelector((state: SourceState) => state.cloning.sources.find((s) => s.id === sourceId), isEqual);
  const primers = useSelector((state: SourceState) => state.cloning.primers, isEqual);
  if (!source) throw new Error('Finished source was not found.');
  let message: React.ReactNode = '';
  switch (source.type) {
    case 'UploadedFileSource': message = <FileMessage source={source} />; break;
    case 'ManuallyTypedSource': message = t('ui:manually_typed_sequence'); break;
    case 'LigationSource': message = (source.input.length === 1) ? t('ui:circularization_of_fragment') : t('ui:ligation_of_fragments'); break;
    case 'GibsonAssemblySource': message = t('ui:gibson_assembly_of_fragments'); break;
    case 'OverlapExtensionPCRLigationSource': message = t('ui:overlap_extension_pcr_ligation'); break;
    case 'InFusionSource': message = t('ui:in_fusion_assembly_of_fragments'); break;
    case 'CreLoxRecombinationSource': message = t('ui:cre_lox_recombination'); break;
    case 'RecombinaseSource': message = <RecombinaseMessage source={source} />; break;
    case 'InVivoAssemblySource': message = t('ui:in_vivo_assembly_of_fragments'); break;
    case 'RestrictionEnzymeDigestionSource': {
      const uniqueEnzymes = enzymesInRestrictionEnzymeDigestionSource(source);
      message = t('ui:restriction_with_enzymes', { enzymes: uniqueEnzymes.join(' and ') });
    }
      break;
    case 'RestrictionAndLigationSource': {
      const uniqueEnzymes = [...new Set(source.restriction_enzymes)];
      uniqueEnzymes.sort();
      message = t('ui:restriction_then_ligation', { enzymes: uniqueEnzymes.join(' and ') });
    }
      break;
    case 'PCRSource': message = <PCRMessage source={source} />; break;
    case 'OligoHybridizationSource': {
      const first = primers.find(p => source.input[0].sequence === p.id), second = primers.find(p => source.input[1].sequence === p.id);
      if (!first || !second) throw new Error('Oligo hybridization source refers to a missing primer.');
      message = t('ui:hybridization_with_primers', { first: first.name, second: second.name });
      break;
    }
    case 'HomologousRecombinationSource': message = <HomologousRecombinationMessage source={source} />; break;
    case 'CRISPRSource': {
      const guidesString = source.input.filter(({ type }) => type === 'SourceInput').map(({ sequence }) => {
        const primer = primers.find(p => sequence === p.id);
        if (!primer) throw new Error('CRISPR source refers to a missing primer.');
        return primer.name;
      }).join(', ');
      message = t('ui:crispr_hdr_summary', { template: source.input[0].sequence, insert: source.input[1].sequence, guides: guidesString });
    }
      break;
    case 'NCBISequenceSource': message = <RepositoryIdMessage source={source} repositorySlug={repositoryMetadata.NCBISequenceSource.slug} />;
      break;
    case 'AddgeneIdSource': message = <RepositoryIdMessage source={source} repositorySlug={repositoryMetadata.AddgeneIdSource.slug} />;
      break;
    case 'BenchlingUrlSource': message = <BenchlingMessage source={source} />;
      break;
    case 'EuroscarfSource': message = <EuroscarfMessage source={source} />;
      break;
    case 'SnapGenePlasmidSource': message = <SnapGenePlasmidMessage source={source} />;
      break;
    case 'WekWikGeneIdSource': message = <WeKwikGeneMessage source={source} />;
      break;
    case 'GatewaySource': message = <GatewayMessage source={source} />;
      break;
    case 'OpenDNACollectionsSource': message = <OpenDNACollectionsMessage source={source} />;
      break;
    case 'GenomeCoordinatesSource': message = <GenomeCoordinatesMessage source={source} />;
      break;
    case 'PolymeraseExtensionSource': message = t('ui:polymerase_extension'); break;
    case 'IGEMSource': message = <IGEMMessage source={source} />; break;
    case 'SEVASource': message = <SEVAPlasmidMessage source={source} />; break;
    default: message = '';
  }
  return (
    <div className="finished-source">
      {message}
    </div>
  );
}

export default React.memo(FinishedSource);
