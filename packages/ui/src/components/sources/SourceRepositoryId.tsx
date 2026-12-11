import { useTaskParameter } from './sourceParameters';
import { t, useTranslation } from '@molbench/i18n';
import useLatestCallback from '../../hooks/useLatestCallback.ts';
import React from 'react';
import type { NewSourceDraft } from '@molbench/core/operations/materialRequests';
import { IconButton, InputAdornment, InputLabel, MenuItem, TextField, FormControl, Select, Alert, Autocomplete, Table, TableBody, TableCell, TableRow } from '@mui/material';
import ClearIcon from '@mui/icons-material/Clear';
import SubmitButtonBackendAPI from '../form/SubmitButtonBackendAPI';
import RequestStatusWrapper from '../form/RequestStatusWrapper';
import useHttpClient from '../../hooks/useHttpClient';
import repositoryMetadata from '@molbench/utils/repositoryMetadata';
import error2String from '@molbench/utils/error2String';
import { catalogueFields, readRepositoryCatalogue, RepositoryCatalogueShapeError } from './repositoryCatalogue.ts';
import type { CatalogueRows, SnapgeneCatalogue } from './repositoryCatalogue.ts';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { WorkbenchView } from '../WorkbenchViewContext';


function validateRepositoryId(repositoryId: string, repository: string) {
  switch (repository) {
    case 'AddgeneIdSource':
      if (!repositoryId.match(/^\d+/)) {
        return t('ui:addgene_ids_must_be_numbers_e_g_39296');
      }
      break;
    case 'BenchlingUrlSource':
      if (!repositoryId.match(/^https:\/\/benchling\.com\/.+\/edit$/)) {
        return t('ui:use_a_benchling_url_like_https_benchling_com_siverson_f_lib_b94yxdhhqh_cidar_moclo_li');
      }
      break;
    case 'EuroscarfSource':
      if (!repositoryId.match(/^P\d+$/)) {
        return t('ui:euroscarf_ids_must_be_p_followed_by_numbers_e_g_p30174');
      }
      break;
    case 'WekWikGeneIdSource':
      if (!repositoryId.match(/^\d+$/)) {
        return t('ui:wekwikgene_ids_must_be_numbers_e_g_0000304');
      }
      break;
    default:
      break;
  }
  return '';
}



const snapgeneCheckOption = (option: CatalogueRows['snapgene'][number], inputValue: string) => option.name.toLowerCase().includes(inputValue.toLowerCase());
const snapgeneFormatOption = (option: CatalogueRows['snapgene'][number], plasmidSet: string, plasmidSetName: string) => ({ name: option.name, path: `${plasmidSet}/${option.subpath}`, plasmidSetName, plasmidSet });
const snapgeneGetOptions = (data: SnapgeneCatalogue, inputValue: string) => Object.entries(data)
  .flatMap(([plasmidSet, category]) => category.plasmids
    .filter((option) => snapgeneCheckOption(option, inputValue))
    .map((option) => snapgeneFormatOption(option, plasmidSet, data[plasmidSet].name)));
function SnapgeneSuccessComponent({ option }: { option: ReturnType<typeof snapgeneFormatOption> }) {
  const { t } = useTranslation('ui');
  return (
    <Alert severity="info" sx={{ mb: 1 }}>{t('ui:plasmid')}{' '}
      <a href={`https://www.snapgene.com/plasmids/${option.path}`} target="_blank" rel="noopener noreferrer">{option.name}</a>
      {' '}{t('ui:from_set')}{' '}
      <a href={`https://www.snapgene.com/plasmids/${option.plasmidSet}`} target="_blank" rel="noopener noreferrer">{option.plasmidSetName}</a>
    </Alert>
  );
}

const iGEMGetOptions = (plasmids: CatalogueRows['igem'], inputValue: string) => plasmids.map((p) => ({
  name: `${p["Short Desc / Name"]} / ${p["Part Name"]} / ${p["Plasmid Backbone"]}`,
  url: `https://assets.opencloning.org/annotated-igem-distribution/results/plasmids/${p["Index ID"]}.gb`,
  table_name: p["Short Desc / Name"],
  part_name: p["Part Name"],
  part_url: p["Part URL"],
  backbone: p["Plasmid Backbone"],
})).filter((p) => p.name.toLowerCase().includes(inputValue.toLowerCase()));

function IGEMSuccessComponent({ option }: { option: ReturnType<typeof iGEMGetOptions>[number] }) {
  const { t } = useTranslation('ui');
  return (
    <Alert severity="info" sx={{ mb: 1 }}>
      {t('ui:plasmid_152')}
      <a href={option.url} target="_blank" rel="noopener noreferrer">{option.table_name}</a>
      {t('ui:containing_part')}
      <a href={option.part_url} target="_blank" rel="noopener noreferrer">{option.part_name}</a>
      {t('ui:backbone_from', { backbone: option.backbone })}
      <a href="https://airtable.com/appgWgf6EPX5gpnNU/shrb0c8oYTgpZDRgH/tblNqHsHbNNQP2HCX" target="_blank" rel="noopener noreferrer">2024 iGEM Distribution</a>
    </Alert>
  );
}

const sevaGetOptions = (data: CatalogueRows['seva'], inputValue: string) => data.map((p) => {
  const info = [p.Resistance, p.ORI, p.Cargo, p.Gadget, p.FunctionType].filter((i) => i !== '').join('/');
  return {
    name: `${p.Name} (${info})`,
    plasmid_name: p.Name,
    data: p,
  };
}).filter((p) => p.name.toLowerCase().includes(inputValue.toLowerCase()));

function SEVASuccessComponent({ option }: { option: ReturnType<typeof sevaGetOptions>[number] }) {
  const { t } = useTranslation('ui');
  return (
    <Alert severity="info" sx={{ mb: 1 }} icon={false}>
      <Table size="small">
        <TableBody>
          {Object.keys(option.data)
            .filter((key): key is keyof typeof catalogueFields.seva => Object.hasOwn(catalogueFields.seva, key))
            .map(key => (
              <TableRow key={key}>
                <TableCell>{{ Name: t('ui:name'), Resistance: t('ui:resistance'), ORI: 'ORI', Cargo: t('ui:cargo'), Gadget: t('ui:gadget'), FunctionType: t('ui:function_type') }[key]}</TableCell>
                <TableCell>{option.data[key] || 'N/A'}</TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </Alert>
  );
}

const openDNACollectionsGetOptions = (data: CatalogueRows['opendna'], inputValue: string, groupedBy?: string | null) => data.map((p) => ({
  name: `${p.id}` + (p.plasmid_name ? ` - ${p.plasmid_name}` : ''),
  plasmid_name: p.plasmid_name,
  plasmid_id: p.id,
  collection: p.collection,
  url: `https://assets.opencloning.org/open-dna-collections/${p.path}`,
})).filter((p) => p.name.toLowerCase().includes(inputValue.toLowerCase()) && (groupedBy ? p.collection === groupedBy : true));

function OpenDNACollectionsSuccessComponent({ option }: { option: ReturnType<typeof openDNACollectionsGetOptions>[number] }) {
  const { t } = useTranslation('ui');
  return (
    <Alert severity="info" sx={{ mb: 1 }}>{t('ui:plasmid')}<a href={option.url} target="_blank" rel="noopener noreferrer">{option.name}</a> {' '}{t('ui:from_collection')}<a href={`https://github.com/Reclone-org/open-dna-collections/tree/main/${option.collection}`} target="_blank" rel="noopener noreferrer">{option.collection}</a>
    </Alert>
  );
}

type IndexProps<Data, Option extends { name: string }> = {
  url: string; read: (raw: unknown) => Data; setInputValue: (value: Option | '') => void;
  getOptions: (data: Data, input: string, group?: string | null) => Option[]; getOptionKey: (option: Option) => string | number;
  noOptionsText: string; inputLabel: string; SuccessComponent: React.ComponentType<{ option: Option }>;
  requiredInput?: number; groupOptions?: (data: Data) => string[];
};
type CatalogueRequest<Data> = { status: 'loading' } | { status: 'success'; data: Data } | { status: 'error'; cause: unknown };
function IndexJsonSelector<Data, Option extends { name: string }>({ url, read, setInputValue, getOptions, getOptionKey, noOptionsText, inputLabel, SuccessComponent, requiredInput = 3, groupOptions }: IndexProps<Data, Option>) {
  const { t } = useTranslation('ui');
  const httpClient = useHttpClient();
  const [userInput, setUserInput] = React.useState('');
  const [selectedOption, setSelectedOption] = React.useState<Option | null>(null);
  const [options, setOptions] = React.useState<Option[]>([]);
  const [request, setRequest] = React.useState<CatalogueRequest<Data>>({ status: 'loading' });
  const [retry, setRetry] = React.useState(0);
  const [groups, setGroups] = React.useState<string[]>([]);
  const [groupedBy, setGroupedBy] = React.useState<string | null>(null);

  // Catalogue URL/retry is independent of formatting callback identity.
  const loadIndex = useLatestCallback(() => {
    const fetchOptions = async () => {
      setRequest({ status: 'loading' });
      try {
        const response = await httpClient.get(url);
        const raw: unknown = response.data;
        const data = read(raw);
        if (requiredInput === 0) setOptions(getOptions(data, ''));
        if (groupOptions) setGroups([...new Set(groupOptions(data))].sort());
        setRequest({ status: 'success', data });
      } catch (cause) { setRequest({ status: 'error', cause }); }
    };
    fetchOptions();
  });
  React.useEffect(() => { loadIndex(); }, [url, retry, loadIndex]);

  const onInputChange = (value: string | undefined) => {
    setSelectedOption(null); setInputValue('');
    if (request.status !== 'success') return;
    if (value === undefined) {
      setUserInput(''); setOptions(requiredInput === 0 ? getOptions(request.data, '', groupedBy) : []); return;
    }
    setUserInput(value);
    setOptions(value.length < requiredInput ? [] : getOptions(request.data, value, groupedBy));
  };
  const onGroupChange = (group: string | null) => {
    setSelectedOption(null); setUserInput(''); setInputValue(''); setGroupedBy(group);
    if (request.status === 'success') setOptions(getOptions(request.data, '', group));
  };
  const requestStatus = request.status === 'error' ? { status: request.status,
    message: request.cause instanceof RepositoryCatalogueShapeError ? t('ui:repositoryCatalogueLoadFailed') : error2String(request.cause) } : { status: request.status };
  return (
    <RequestStatusWrapper requestStatus={requestStatus} retry={() => setRetry(retry + 1)}>
      {groupOptions && <FormControl fullWidth>
        <InputLabel>{t('ui:collection')}</InputLabel>
        <Select endAdornment={groupedBy && <InputAdornment position="end"><IconButton onClick={() => onGroupChange(null)}><ClearIcon /></IconButton></InputAdornment>}
          value={groupedBy ?? ''} onChange={event => onGroupChange(event.target.value)} label={t('ui:collection')}>
          {groups.map(group => <MenuItem key={group} value={group}>{group}</MenuItem>)}
        </Select>
      </FormControl>}
      <FormControl fullWidth>
        <Autocomplete value={selectedOption} onChange={(_event, value) => {
          if (!value) onInputChange(undefined);
          else { setSelectedOption(value); setUserInput(value.name); setInputValue(value); }
        }} onInputChange={(_event, value, reason) => reason === 'input' && onInputChange(value)}
          options={options} noOptionsText={userInput.length < requiredInput ? noOptionsText : t('ui:nothing_found')}
          getOptionLabel={option => option.name} getOptionKey={getOptionKey}
          isOptionEqualToValue={(option, value) => getOptionKey(option) === getOptionKey(value)}
          renderOption={({ key, ...props }, option) => <li key={key} {...props} data-source-option-id={getOptionKey(option)}>{option.name}</li>}
          inputValue={userInput} renderInput={params => <TextField {...params} label={inputLabel} />} />
      </FormControl>
      {selectedOption && <SuccessComponent option={selectedOption} />}
    </RequestStatusWrapper>
  );
}

// A component providing an interface for the user to type a repository ID
// and get a sequence
type RepositoryOption = ReturnType<typeof snapgeneFormatOption> | ReturnType<typeof iGEMGetOptions>[number] | ReturnType<typeof sevaGetOptions>[number] | ReturnType<typeof openDNACollectionsGetOptions>[number];
type Props = { source: Pick<ProjectSnapshotData['sources'][number], 'id' | 'type'> | NewSourceDraft; requestStatus: React.ComponentProps<typeof RequestStatusWrapper>['requestStatus']; previewMaterial: WorkbenchView['previewMaterial'] };

function SourceRepositoryId({ source, requestStatus, previewMaterial }: Props) {
  const { t } = useTranslation('ui');
  const { id: sourceId } = source;
  const [inputValue, setInputValue] = useTaskParameter<string | RepositoryOption>('inputValue', '');
  const [repositoryType, setRepositoryType] = useTaskParameter('repositoryType', source.type || '');
  const [error, setError] = React.useState('');

  const repositoryMeta = Object.entries(repositoryMetadata).find(([type]) => type === repositoryType)?.[1];

  React.useEffect(() => {
    if (inputValue && typeof inputValue === 'string') {
      setError(validateRepositoryId(inputValue, repositoryType));
    } else {
      setError('');
    }
  }, [inputValue, repositoryType]);

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    previewMaterial({ method: 'repository', targetSourceId: sourceId, formValues: { repositoryType, inputValue } });
  };
  const helperText = error || (repositoryMeta && 'example' in repositoryMeta && t('ui:example_value', { value: repositoryMeta.example }));
  return (
    <>
      <FormControl fullWidth>
        <InputLabel id={`select-repository-${sourceId}-label`}>{t('ui:select_repository')}</InputLabel>
        <Select
          value={repositoryType}
          onChange={(event) => { setRepositoryType(event.target.value); setInputValue(''); setError(''); }}
          labelId={`select-repository-${sourceId}-label`}
          label={t('ui:select_repository')}
        >
          <MenuItem value="AddgeneIdSource">Addgene</MenuItem>
          <MenuItem value="BenchlingUrlSource">Benchling</MenuItem>
          <MenuItem value="EuroscarfSource">Euroscarf</MenuItem>
          <MenuItem value="NCBISequenceSource">GenBank</MenuItem>
          <MenuItem value="IGEMSource">iGEM</MenuItem>
          <MenuItem value="OpenDNACollectionsSource">Open DNA Collections</MenuItem>
          <MenuItem value="SEVASource">{t('ui:sevaPlasmids')}</MenuItem>
          <MenuItem value="SnapGenePlasmidSource">SnapGene</MenuItem>
          <MenuItem value="WekWikGeneIdSource">WeKwikGene</MenuItem>
        </Select>
      </FormControl>
      {repositoryType && repositoryType !== 'RepositoryIdSource' && (
        <form onSubmit={onSubmit}>
          {!['SnapGenePlasmidSource', 'IGEMSource', 'SEVASource', 'OpenDNACollectionsSource'].includes(repositoryType) && (
            <>
              <FormControl fullWidth sx={{ maxWidth: repositoryType === 'BenchlingUrlSource' ? '100%' : '24rem' }}>
                <TextField
                  label={repositoryMeta && 'inputLabel' in repositoryMeta ? repositoryMeta.inputLabel : undefined}
                  id={`repository-id-${sourceId}`}
                  value={inputValue}
                  onChange={(event) => setInputValue(event.target.value)}
                  helperText={helperText}
                  error={error !== ''}
                />
              </FormControl>
              {/* Extra info for benchling case */}
              {repositoryType === 'BenchlingUrlSource' && (
                <Alert severity="info" sx={{ mb: 1 }}>{t('ui:the_sequence_must_be_publicly_accessible_use_the_url_from_a_sequence_editor_page_endi')}{' '}
                  <a target="_blank" rel="noopener noreferrer" href="https://benchling.com/siverson/f/lib_B94YxDHhQh-cidar-moclo-library/seq_dh1FrJTc-b0015_dh/edit">{t('ui:this_example')}</a>
                  .
                </Alert>
              )}
            </>
          )}
          {repositoryType === 'SnapGenePlasmidSource'
            && (
              <IndexJsonSelector
                url="https://assets.opencloning.org/SnapGene_crawler/index.json"
                setInputValue={setInputValue}
                getOptions={snapgeneGetOptions}
                read={raw => readRepositoryCatalogue('snapgene', raw)}
                getOptionKey={option => option.path}
                noOptionsText={t('ui:type_at_least_3_characters_to_search_see_snapgene_plasmids_for_options')}
                inputLabel={t('ui:plasmid_name')}
                SuccessComponent={SnapgeneSuccessComponent}
                requiredInput={3}
              />
            )}
          {repositoryType === 'IGEMSource' && (
            <IndexJsonSelector
              url="https://assets.opencloning.org/annotated-igem-distribution/results/index.json"
              setInputValue={setInputValue}
              getOptions={iGEMGetOptions}
                read={raw => readRepositoryCatalogue('igem', raw)}
              getOptionKey={option => option.url}
              noOptionsText=""
              inputLabel={t('ui:plasmid_name')}
              SuccessComponent={IGEMSuccessComponent}
              requiredInput={0}
            />
          )}
          {repositoryType === 'SEVASource' && (
            <IndexJsonSelector
              url="https://assets.opencloning.org/seva_plasmids_index/index.json"
              setInputValue={setInputValue}
              getOptions={sevaGetOptions}
                read={raw => readRepositoryCatalogue('seva', raw)}
              getOptionKey={option => option.plasmid_name}
              noOptionsText={t('ui:type_at_least_3_characters_to_search')}
              inputLabel={t('ui:plasmid_name')}
              SuccessComponent={SEVASuccessComponent}
              requiredInput={3}
            />
          )}
          {repositoryType === 'OpenDNACollectionsSource' && (
            <IndexJsonSelector
              url="https://assets.opencloning.org/open-dna-collections/scripts/index.json"
              setInputValue={setInputValue}
              getOptions={openDNACollectionsGetOptions}
                read={raw => readRepositoryCatalogue('opendna', raw)}
              getOptionKey={option => JSON.stringify([option.collection, option.plasmid_id])}
              noOptionsText=""
              inputLabel={t('ui:plasmid_name')}
              SuccessComponent={OpenDNACollectionsSuccessComponent}
              requiredInput={0}
              groupOptions={data => data.map(row => row.collection)}
            />
          )}
          {inputValue && !error && (
            <SubmitButtonBackendAPI
              requestStatus={requestStatus}
            >{t('collab:taskOperation.previewResults')}</SubmitButtonBackendAPI>
          )}

        </form>
      )}
    </>
  );
}

export default SourceRepositoryId;
