import { useTaskParameter } from './sourceParameters';
import { sourceNumberFieldSx } from './sourceFieldStyles';
import { t, useTranslation } from '@molbench/i18n';
import React from 'react';
import type { NewSourceDraft } from '@molbench/core/operations/materialRequests';
import { InputLabel, MenuItem, TextField, FormControl, Select, Alert, Box, FormHelperText, FormLabel, Button } from '@mui/material';
import PostRequestSelect from '../form/PostRequestSelect';
import { getReferenceAssemblyId, taxonSuggest, geneSuggest, getInfoFromAssemblyId, getInfoFromSequenceAccession, getSequenceReports } from '@molbench/utils/ncbiRequests';
import TextFieldValidate from '../form/TextFieldValidate';
import SubmitButtonBackendAPI from '../form/SubmitButtonBackendAPI';
import GetRequestMultiSelect from '../form/GetRequestMultiSelect';
import useHttpClient from '../../hooks/useHttpClient';

import { NcbiResponseShapeError } from '@molbench/utils/ncbiResponses';
import type { NcbiTaxon, NcbiGeneReport, NcbiRows } from '@molbench/utils/ncbiResponses';
import error2String from '@molbench/utils/error2String';
import LoadingState from '../LoadingState';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { WorkbenchView } from '../WorkbenchViewContext';
import type RequestStatusWrapper from '../form/RequestStatusWrapper';
import type { SelectChangeEvent } from '@mui/material';

type SourceProps = {
  source: Pick<ProjectSnapshotData['sources'][number], 'id'> | NewSourceDraft;
  requestStatus: Partial<React.ComponentProps<typeof RequestStatusWrapper>['requestStatus']>;
  previewMaterial: (...args: Parameters<WorkbenchView['previewMaterial']>) => unknown;
};
type Species = NcbiTaxon | NcbiRows['assembly'][number]['organism'];
type GeneProps = { gene: NcbiGeneReport | null; setGene: (gene: NcbiGeneReport | null) => void; assemblyId: string;
  upstreamBasesRef: React.RefObject<HTMLInputElement | null>; downstreamBasesRef: React.RefObject<HTMLInputElement | null> };
const formatNcbiError = (cause: unknown) => cause instanceof NcbiResponseShapeError ? t('ui:ncbiResponseLoadFailed') : error2String(cause);

function getGeneCoordsInfo(gene: NcbiGeneReport) {
  const { range: geneRange, accession_version: accessionVersion } = gene.annotation.genomic_regions[0].gene_range;
  const { begin: start, end, orientation } = geneRange[0];
  const strand = orientation === 'plus' ? 1 : -1;
  return { accessionVersion, start: Number(start), end: Number(end), strand };
}

function formatGeneCoords(gene: NcbiGeneReport) {
  const { accessionVersion, start, end, strand } = getGeneCoordsInfo(gene);
  return `${accessionVersion} (${start}..${end}${strand === -1 ? ', complement' : ''})`;
}



function SpeciesPicker({ setSpecies, setAssemblyId }: { setSpecies: (value: NcbiTaxon | null) => void; setAssemblyId: (value: string) => void }) {
  const { t } = useTranslation('ui');
  const httpClient = useHttpClient();
  const [selected, setSelected] = React.useState<NcbiTaxon | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const [failure, setFailure] = React.useState<{ cause: unknown } | null>(null);
  const [loading, setLoading] = React.useState(false);
  React.useEffect(() => {
    if (!selected) return;
    let active = true;
    setLoading(true); setFailure(null);
    getReferenceAssemblyId(httpClient, selected.tax_id).then(assembly => {
      if (active) { setSpecies(selected); setAssemblyId(assembly === null ? '' : assembly); setLoading(false); }
    }).catch((cause: unknown) => { if (active) { setFailure({ cause }); setLoading(false); } });
    return () => { active = false; };
  }, [selected, attempt, httpClient, setSpecies, setAssemblyId]);
  const settings = React.useMemo(() => ({
    setValue: (value: NcbiTaxon | null) => { setSpecies(null); setAssemblyId(''); setFailure(null); setLoading(false); setSelected(value); },
    getOptions: (input: string) => taxonSuggest(httpClient, input),
    getOptionLabel: (option: NcbiTaxon) => option.sci_name + ' - ' + option.tax_id,
    isOptionEqualToValue: (option: NcbiTaxon, value: NcbiTaxon) => option.tax_id === value.tax_id,
  }), [httpClient, setSpecies, setAssemblyId]);
  return <><PostRequestSelect {...settings} formatError={formatNcbiError} textLabel={t('ui:species_taxon_id')} fullWidth />
    {loading && <LoadingState label={t('ui:loading')} />}
    {failure && <Alert severity="error" action={<Button onClick={() => setAttempt(value => value + 1)}>{t('ui:retry')}</Button>}>{formatNcbiError(failure.cause)}</Alert>}
  </>;
}

function SequenceAccessionPicker({ assemblyAccession, setSequenceAccession }: { assemblyAccession: string; setSequenceAccession: (value: string) => void }) {
  const { t } = useTranslation('ui');
  const httpClient = useHttpClient();

  return (
    <FormControl fullWidth>
      <GetRequestMultiSelect
        requestFunction={() => getSequenceReports(httpClient, assemblyAccession)}
        resourceKey={assemblyAccession}
        formatError={formatNcbiError}
        label={t('ui:chromosome')}
        messages={{ loadingMessage: t('ui:loading_chromosomes'), errorMessage: t('ui:could_not_load_chromosomes') }}
        onChange={(value, options) => { const selected = options.find(o => `${o.chr_name} - ${o.refseq_accession}` === value); if (selected) setSequenceAccession(selected.refseq_accession); }}
        getOptionLabel={({ chr_name, refseq_accession }) => `${chr_name} - ${refseq_accession}`}
        multiple={false}
        autoComplete={false}
      />
    </FormControl>
  );
}

// Extra component to be used in SourceGenomeRegion
function SourceGenomeRegionLocusOnReference({ source, requestStatus, previewMaterial }: SourceProps) {
  const { t } = useTranslation('ui');
  const { id: sourceId } = source;
  const [gene, setGene] = useTaskParameter<NcbiGeneReport | null>('gene', null);
  const [species, setSpecies] = useTaskParameter<Species | null>('species', null);
  const [assemblyId, setAssemblyId] = useTaskParameter('assemblyId', '');
  const upstreamBasesRef = React.useRef<HTMLInputElement>(null);
  const downstreamBasesRef = React.useRef<HTMLInputElement>(null);

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    previewMaterial({ method: 'genome', targetSourceId: sourceId, formValues: { assemblyId, gene,
      upstream: Number(upstreamBasesRef.current?.value), downstream: Number(downstreamBasesRef.current?.value) } });
  };

  // Reset gene when species changes
  const previousSpecies = React.useRef(species);
  React.useEffect(() => {
    if (previousSpecies.current === species) return;
    previousSpecies.current = species;
    setGene(null);
  }, [species, setGene]);

  return (
    <form onSubmit={onSubmit}>
      <SpeciesPicker {...{ setSpecies, setAssemblyId }} />
      {assemblyId && (
        <>
          <KnownAssemblyField assemblyId={assemblyId} />
          <SourceGenomeRegionSelectGene {...{ gene, upstreamBasesRef, downstreamBasesRef, setGene, assemblyId }} />
          {gene && (
            <SubmitButtonBackendAPI
              requestStatus={requestStatus}
            >{t('collab:taskOperation.previewResults')}</SubmitButtonBackendAPI>
          )}
        </>
      )}
      { (species && assemblyId === '') && (
        <Alert sx={{ alignItems: 'center' }} severity="error">{t('ui:the_selected_species_does_not_have_a_reference_assembly')}</Alert>
      )}
    </form>
  );
}

function KnownSpeciesField({ species }: { species: Species }) {
  const { t } = useTranslation('ui');
  return (
    <FormControl fullWidth>
      <TextField
        label={t('ui:species')}
        value={`${typeof species.tax_id === 'string' ? species.sci_name : species.organism_name} - ${species.tax_id}`}
        disabled
      />
    </FormControl>
  );
}

function KnownAssemblyField({ assemblyId }: { assemblyId: string }) {
  const { t } = useTranslation('ui');
  return (
    <FormControl fullWidth>
      <TextField
        label={t('ui:assembly_id')}
        value={assemblyId}
        disabled
      />
    </FormControl>
  );
}

function AssemblyIdSelector({ setAssemblyId, setHasAnnotation = () => {}, onAssemblyIdChange = () => {} }: { setAssemblyId: (value: string) => void; setHasAnnotation?: (value: boolean) => void; onAssemblyIdChange?: () => void }) {
  const { t } = useTranslation('ui');
  const httpClient = useHttpClient();
  const [exactMatch, setExactMatch] = useTaskParameter('exactMatch', false);
  const [newerAssembly, setNewerAssembly] = React.useState<string | null>(null);
  const [species, setSpecies] = useTaskParameter<Species | null>('species', null);
  const [pairedAccessionWithAnnotation, setPairedAccessionWithAnnotation] = React.useState('');
  const [pairedAccessionFailure, setPairedAccessionFailure] = React.useState<{ cause: unknown } | null>(null);

  const onChange = async (userInput: string, resp: Awaited<ReturnType<typeof getInfoFromAssemblyId>>) => {
    setPairedAccessionWithAnnotation('');
    setPairedAccessionFailure(null);
    setSpecies(resp === null ? null : resp.species);
    if (resp === null) {
      setAssemblyId('');
      setExactMatch(true);
    } else if (resp.exactMatch) {
      setAssemblyId(userInput);
      setExactMatch(true);
    } else {
      if (resp.newerAssembly !== null) setAssemblyId(resp.newerAssembly);
      setExactMatch(false);
    }

    setHasAnnotation(resp !== null && resp.hasAnnotation);
    setNewerAssembly(resp === null ? null : resp.newerAssembly);
    onAssemblyIdChange();
    if (resp !== null && !resp.hasAnnotation && resp.pairedAccession) {
      try {
        const pairedAccessionInfo = await getInfoFromAssemblyId(httpClient, resp.pairedAccession);
        if (pairedAccessionInfo !== null && pairedAccessionInfo.hasAnnotation) {
          setPairedAccessionWithAnnotation(resp.pairedAccession);
        }
      } catch (e) {
        setPairedAccessionFailure({ cause: e });
      }
    }
  };

  return (
    <>
      <TextFieldValidate formatError={formatNcbiError} onChange={onChange} getterFunction={input => getInfoFromAssemblyId(httpClient, input)} label={t('ui:assembly_id')} defaultHelperText={t('ui:example_id_gca_000002945_3')} />
      {newerAssembly && (
        <Alert severity="warning">
          {!exactMatch ? t('ui:using_assembly_id') : t('ui:newer_assembly_exists')}
          {' '}
          <a href={`https://www.ncbi.nlm.nih.gov/datasets/genome/${newerAssembly}`} target="_blank" rel="noopener noreferrer">{newerAssembly}</a>
        </Alert>
      )}
      {pairedAccessionWithAnnotation && (
        <Alert severity="warning">{t('ui:equivalent_assembly')}<a href={`https://www.ncbi.nlm.nih.gov/datasets/genome/${pairedAccessionWithAnnotation}`} target="_blank" rel="noopener noreferrer">{pairedAccessionWithAnnotation}</a>{t('ui:has_annotation')}</Alert>
      )}
      {pairedAccessionFailure && (
        <Alert severity="warning">{t('ui:could_not_check_whether_an_equivalent_assembly_has_annotation_try_deleting_and_retypi')}{' '}{formatNcbiError(pairedAccessionFailure.cause)}</Alert>
      )}
      {species && <KnownSpeciesField species={species} />}
    </>
  );
}

// Extra component to be used in SourceGenomeRegion
function SourceGenomeRegionLocusOnOther({ source, requestStatus, previewMaterial }: SourceProps) {
  const { t } = useTranslation('ui');
  const { id: sourceId } = source;
  const [gene, setGene] = useTaskParameter<NcbiGeneReport | null>('gene', null);
  const [assemblyId, setAssemblyId] = useTaskParameter('assemblyId', '');
  const [hasAnnotation, setHasAnnotation] = useTaskParameter('hasAnnotation', false);
  const upstreamBasesRef = React.useRef<HTMLInputElement>(null);
  const downstreamBasesRef = React.useRef<HTMLInputElement>(null);

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    previewMaterial({ method: 'genome', targetSourceId: sourceId, formValues: { assemblyId, gene,
      upstream: Number(upstreamBasesRef.current?.value), downstream: Number(downstreamBasesRef.current?.value) } });
  };

  return (
    <form onSubmit={onSubmit}>
      <AssemblyIdSelector {...{ setAssemblyId, setHasAnnotation, onAssemblyIdChange: () => setGene(null) }} />
      {assemblyId && hasAnnotation && (
        <>
          <SourceGenomeRegionSelectGene {...{ gene, upstreamBasesRef, downstreamBasesRef, setGene, assemblyId }} />
          {gene && (
            <SubmitButtonBackendAPI
              requestStatus={requestStatus}
            >{t('collab:taskOperation.previewResults')}</SubmitButtonBackendAPI>
          )}
        </>
      )}
      {assemblyId && !hasAnnotation && (<Alert severity="error">{t('ui:the_selected_assembly_has_no_gene_annotations')}</Alert>)}
    </form>
  );
}

// Extra component to be used in SourceGenomeRegion
function SourceGenomeRegionCustomCoordinates({ source, requestStatus, previewMaterial, selectionMode }: SourceProps & { selectionMode: string }) {
  const { t } = useTranslation('ui');
  const httpClient = useHttpClient();
  // https://eutils.ncbi.nlm.nih.gov/entrez/eutils/elink.fcgi?dbfrom=nuccore&db=assembly&id=CM041205.1&idtype=acc
  const { id: sourceId } = source;
  const [species, setSpecies] = useTaskParameter<Species | null>('species', null);
  const [sequenceAccession, setSequenceAccession] = useTaskParameter('sequenceAccession', '');
  const [assemblyId, setAssemblyId] = useTaskParameter('assemblyId', '');
  const noError: Record<'start' | 'end' | 'strand', string | null> = { start: null, end: null, strand: null };
  const [formError, setFormError] = React.useState({ ...noError });
  // I don't manage to use refs for the Select component
  const [coords, setCoords] = useTaskParameter<{ start: string; end: string; strand: string | number }>('coords', { start: '', end: '', strand: '' });

  const previousMode = React.useRef(selectionMode);
  React.useEffect(() => {
    if (previousMode.current === selectionMode) return;
    previousMode.current = selectionMode;
    // Clear the form when the selection mode changes
    setSpecies(null);
    setSequenceAccession('');
    setAssemblyId('');
    setCoords({ start: '', end: '', strand: '' });
  }, [selectionMode, setSpecies, setSequenceAccession, setAssemblyId, setCoords]);

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (coords.start === '') {
      setFormError({ ...noError, start: t('ui:field_required') });
      return;
    }
    if (coords.end === '') {
      setFormError({ ...noError, end: t('ui:field_required') });
      return;
    }
    if (coords.strand === '') {
      setFormError({ ...noError, strand: t('ui:field_required') });
      return;
    }
    // Start must be greater than zero
    if (Number(coords.start) < 1) {
      setFormError({ ...noError, start: t('ui:start_must_be_greater_than_zero') });
      return;
    }
    if (Number(coords.start) >= Number(coords.end)) {
      setFormError({ ...noError, end: t('ui:end_must_be_greater_than_start') });
      return;
    }

    setFormError({ ...noError });
    previewMaterial({ method: 'genome', targetSourceId: sourceId, formValues: { sequenceAccession, assemblyId, coords } });
  };

  const onSequenceAccessionChange = async (userInput: string, resp: Awaited<ReturnType<typeof getInfoFromSequenceAccession>>) => {
    setFormError({ ...noError });
    setCoords({ start: '', end: '', strand: '' });
    if (resp === null) {
      setSpecies(null);
      setSequenceAccession('');
      return;
    }
    setSpecies(resp.species || null);
    setSequenceAccession(resp.sequenceAccessionStandard);
  };

  return (
    <form onSubmit={onSubmit}>
      {(selectionMode === 'custom_sequence_accession') && (
        (
          <>
            <TextFieldValidate formatError={formatNcbiError} onChange={onSequenceAccessionChange} getterFunction={input => getInfoFromSequenceAccession(httpClient, input)} label={t('ui:sequence_accession')} defaultHelperText={t('ui:example_id_nc_003424_3')} />
            {species && <KnownSpeciesField species={species} />}
          </>
        )
      )}
      {(selectionMode === 'custom_reference') && (
        <>
          {assemblyId && <KnownAssemblyField assemblyId={assemblyId} />}
          <SpeciesPicker {...{ setSpecies, setAssemblyId }} />
        </>
      )}
      {(selectionMode === 'custom_other') && (
        <AssemblyIdSelector {...{ setAssemblyId, onAssemblyIdChange: () => { setFormError({ ...noError }); setSequenceAccession(''); } }} />
      )}
      {assemblyId && ['custom_reference', 'custom_other'].includes(selectionMode) && (
        <SequenceAccessionPicker {...{ assemblyAccession: assemblyId, setSequenceAccession }} />
      )}
      {sequenceAccession && (
        <>
          <Box component="fieldset" sx={{ p: 1, mb: 1 }} style={{ borderRadius: '.5em' }}>
            <legend><FormLabel>{t('ui:sequence_coordinates')}</FormLabel></legend>
            <FormControl fullWidth>
              <TextField
                fullWidth
                label={t('ui:start')}
                value={coords.start}
                onChange={(event) => setCoords((prev) => ({ ...prev, start: event.target.value }))}
                type="number" sx={sourceNumberFieldSx}
                error={formError.start !== null}
                helperText={formError.start}
              />
            </FormControl>
            <FormControl fullWidth>
              <TextField
                fullWidth
                label={t('ui:end')}
                value={coords.end}
                onChange={(event) => setCoords((prev) => ({ ...prev, end: event.target.value }))}
                type="number" sx={sourceNumberFieldSx}
                error={formError.end !== null}
                helperText={formError.end}
              />
            </FormControl>
            <FormControl fullWidth>
              <InputLabel error={formError.strand !== null} id={`selection-mode-${sourceId}-strand-label`}>{t('ui:strand')}</InputLabel>
              <Select
                labelId={`selection-mode-${sourceId}-strand-label`}
                label={t('ui:strand')}
                value={coords.strand}
                onChange={(event) => setCoords((prev) => ({ ...prev, strand: event.target.value }))}
                error={formError.strand !== null}
              >
                <MenuItem value="plus">{t('ui:plus')}</MenuItem>
                <MenuItem value="minus">{t('ui:minus')}</MenuItem>
              </Select>
              <FormHelperText error={formError.strand !== null}>{formError.strand}</FormHelperText>
            </FormControl>
          </Box>
          <SubmitButtonBackendAPI
            requestStatus={requestStatus}
          >{t('collab:taskOperation.previewResults')}</SubmitButtonBackendAPI>
        </>
      )}
    </form>
  );
}

function SourceGenomeRegionSelectGene({ gene, upstreamBasesRef, downstreamBasesRef, setGene, assemblyId }: GeneProps) {
  const { t } = useTranslation('ui');
  const [upstream, setUpstream] = useTaskParameter<number | string>('upstream', 1000);
  const [downstream, setDownstream] = useTaskParameter<number | string>('downstream', 1000);
  const httpClient = useHttpClient();
  const genePostRequestSettings = React.useMemo(() => ({
    setValue: setGene,
    getOptions: (input: string) => geneSuggest(httpClient, assemblyId, input),
    getOptionLabel: (option: NcbiGeneReport) => option.annotation.symbol + ' ' + option.annotation.locus_tag + ' ' + option.annotation.name,
    isOptionEqualToValue: (option: NcbiGeneReport, value: NcbiGeneReport) => option.annotation.locus_tag === value.annotation.locus_tag,
    disableFiltering: true,
  }), [httpClient, setGene, assemblyId]);

  return (
    <>
      <PostRequestSelect formatError={formatNcbiError} {...genePostRequestSettings} textLabel={t('ui:gene')} fullWidth />
      {gene && (
        <>
          <FormControl fullWidth>
            <TextField
              label={t('ui:gene_coordinates')}
              value={formatGeneCoords(gene)}
              disabled
            />
          </FormControl>
          <FormControl fullWidth>
            <TextField
              fullWidth
              label={t('ui:upstream_bases')}
              inputRef={upstreamBasesRef}
              type="number" sx={sourceNumberFieldSx}
              value={upstream} onChange={event => setUpstream(event.target.value)}
            />
          </FormControl>
          <FormControl fullWidth>
            <TextField
              fullWidth
              label={t('ui:downstream_bases')}
              inputRef={downstreamBasesRef}
              type="number" sx={sourceNumberFieldSx}
              value={downstream} onChange={event => setDownstream(event.target.value)}
            />
          </FormControl>
        </>
      )}
    </>
  );
}

function SourceGenomeRegion({ source, requestStatus, previewMaterial }: SourceProps) {
  const { t } = useTranslation('ui');
  const { id: sourceId } = source;
  const [selectionMode, setSelectionMode] = useTaskParameter('selectionMode', '');
  const changeSelectionMode = (event: SelectChangeEvent<string>) => { setSelectionMode(event.target.value); };

  return (
    <>
      <form>
        <FormControl fullWidth>
          <InputLabel id={`selection-mode-${sourceId}-label`}>{t('ui:type_of_region')}</InputLabel>
          <Select
            value={selectionMode}
            onChange={changeSelectionMode}
            labelId={`selection-mode-${sourceId}-label`}
            label={t('ui:type_of_region')}
          >
            <MenuItem value="reference_genome">{t('ui:locus_in_reference_genome')}</MenuItem>
            <MenuItem value="other_assembly">{t('ui:locus_in_other_assembly')}</MenuItem>
            <MenuItem value="custom_reference">{t('ui:custom_coordinates_in_reference_genome')}</MenuItem>
            <MenuItem value="custom_other">{t('ui:custom_coordinates_in_other_assembly')}</MenuItem>
            <MenuItem value="custom_sequence_accession">{t('ui:custom_coordinates_in_sequence_accession')}</MenuItem>
          </Select>
        </FormControl>
      </form>
      {selectionMode === 'reference_genome' && (<SourceGenomeRegionLocusOnReference {...{ source, requestStatus, previewMaterial }} />)}
      {selectionMode === 'other_assembly' && (<SourceGenomeRegionLocusOnOther {...{ source, requestStatus, previewMaterial }} />)}
      {selectionMode.startsWith('custom') && (<SourceGenomeRegionCustomCoordinates {...{ source, requestStatus, previewMaterial, selectionMode }} />)}

    </>
  );
}

export { SourceGenomeRegion, AssemblyIdSelector, SpeciesPicker, SequenceAccessionPicker };
