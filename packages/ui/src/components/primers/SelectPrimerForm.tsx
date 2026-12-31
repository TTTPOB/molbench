import { useTranslation } from '@molbench/i18n';
import { PRIMER_BINDING_DEFAULTS } from '@molbench/protocol/primerBindingDefaults';
import useLatestCallback from '../../hooks/useLatestCallback.ts';
import React from 'react';
import { FormControl, InputLabel, Select, MenuItem, Box, Chip, Tooltip } from '@mui/material';
import { formatGcContent, formatMeltingTemperature } from '@molbench/utils/primerDetailsFormatting';
import LoadingState from '../LoadingState';
import usePrimerChoiceDetails from './usePrimerChoiceDetails';
import useSelectMenuProps from '../form/useSelectMenuProps';
import AddCircleIcon from '@mui/icons-material/AddCircle';
import { businessError, displayId } from '@molbench/protocol/errors';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

type PrimerChoice = Pick<ProjectSnapshotData['primers'][number], 'id' | 'name' | 'sequence'>;
type PrimerId = PrimerChoice['id'];
type CommonProps = { primers: readonly PrimerChoice[]; goToPrimerTab: () => void; label: React.ReactNode; templateId?: number | null };
type Props = CommonProps & ({ multiple?: false; selected: PrimerId | '' | null; onChange: (value: PrimerId | '' | null) => unknown }
  | { multiple: true; selected: PrimerId[]; onChange: (value: PrimerId[]) => unknown });

function primerWithId(primers: readonly PrimerChoice[], id: unknown) {
  const primer = primers.find(item => item.id === id);
  if (!primer) throw businessError('PRIMER_NOT_FOUND', { v0: displayId(id) });
  return primer;
}

function primerLabels(primers: readonly PrimerChoice[]) {
  const counts = new Map<string, number>();
  for (const { name } of primers) counts.set(name, (counts.get(name) ?? 0) + 1);
  return new Map(primers.map(({ id, name }) => [id, counts.get(name) === 1 ? name : `${name} · #${id}`]));
}

function chipRenderer(selected: readonly PrimerId[], labels: ReadonlyMap<PrimerId, string>) {
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
      {selected.map(id => labels.has(id) && <Chip key={id} label={labels.get(id)} />)}
    </Box>
  );
}

type Details = ReturnType<typeof usePrimerChoiceDetails>;
function PrimerMetrics({ id, sequence, details }: { id: string; sequence: string; details: Details }) {
  const { t } = useTranslation('ui');
  const physical = sequence.toUpperCase();
  const ideal = details.ideal?.get(physical)?.result;
  const sites = details.sites?.get(physical)?.result;
  const pending = <LoadingState layout="text" label={t('primerChoice.calculating')} />;
  const idealValue = ideal && 'value' in ideal ? ideal.value : undefined;
  const idealFailure = ideal ? t('primerChoice.failed') : pending;
  let siteValue: React.ReactNode = pending;
  if (sites && 'failed' in sites) siteValue = t('primerChoice.failed');
  if (sites && 'value' in sites) {
    const { status, temperatures, count } = sites.value;
    if (status === 'nohit') siteValue = t('primerChoice.noHit');
    else if (!temperatures.length) siteValue = t('primerChoice.unavailable');
    else {
      const low = formatMeltingTemperature(Math.min(...temperatures));
      const high = formatMeltingTemperature(Math.max(...temperatures));
      const tm = low === high ? t('primerChoice.temperature', { value: low }) : t('primerChoice.range', { low, high });
      siteValue = count === 1 ? tm : t('primerChoice.multipleSites', { tm, total: count, measured: temperatures.length });
    }
  }
  return <Box id={id} sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1.5, color: 'text.secondary', typography: 'caption', fontVariantNumeric: 'tabular-nums', whiteSpace: 'normal' }}>
    <span>{t('primerChoice.length', { count: sequence.length })}</span>
    <span>{idealValue ? t('primerChoice.gc', { value: formatGcContent(idealValue.gc_content) }) : t('primerChoice.gcPending')}</span>
    <Tooltip describeChild title={t('primerChoice.idealHint')}>
      <span>{t('primerChoice.idealLabel')} {idealValue ? (idealValue.melting_temperature == null ? t('primerChoice.unavailable') : t('primerChoice.temperature', { value: formatMeltingTemperature(idealValue.melting_temperature) })) : idealFailure}</span>
    </Tooltip>
    {details.hasTemplate && <Tooltip describeChild title={t('primerChoice.siteHint', { minTm: PRIMER_BINDING_DEFAULTS.minTm })}>
      <span>{t('site_tm')} {siteValue}</span>
    </Tooltip>}
  </Box>;
}

function SelectPrimerForm(props: Props) {
  const { primers, selected, goToPrimerTab, label, multiple = false, templateId } = props;
  const { t } = useTranslation('ui');
  const [open, setOpen] = React.useState(false);
  const { MenuProps, onOpen } = useSelectMenuProps();
  const metricsId = React.useId();
  const names = React.useMemo(() => primerLabels(primers), [primers]);
  const details = usePrimerChoiceDetails(primers, templateId, open);
  const multiSelection = props.multiple ? props.selected : null;

  const removeDeletedSelections = useLatestCallback(() => {
    // If the primer that was selected is deleted
    const primerIds = primers.map(({ id }) => id);
    if (!props.multiple) {
      if (props.selected && !primerIds.includes(props.selected)) {
        props.onChange(null);
      }
    } else {
      props.onChange(props.selected.filter((id) => primerIds.includes(id)));
    }
  });
  React.useEffect(() => { removeDeletedSelections(); }, [primers, removeDeletedSelections]);

  const onChangeHandleCreatePrimer = (value: unknown) => {
    if (props.multiple) {
      if (!Array.isArray(value)) throw businessError('PRIMER_NOT_FOUND', { v0: displayId(value) });
      const ids: readonly unknown[] = value;
      props.onChange(ids.filter(id => id !== '').map(id => primerWithId(primers, id).id));
    } else {
      props.onChange(value === '' || value === null ? value : primerWithId(primers, value).id);
    }
  };

  const handleCreatePrimerClick = () => {
    setOpen(false);
    goToPrimerTab();
  };

  return (
    <FormControl fullWidth>
      <InputLabel>{label}</InputLabel>
      <Select
        inputProps={{ 'aria-label': typeof label === 'string' ? label : undefined }}
        multiple={multiple}
        value={selected}
        onChange={(e) => onChangeHandleCreatePrimer(e.target.value)}
        onClose={() => setOpen(false)}
        onOpen={event => { onOpen(event); setOpen(true); }}
        open={open}
        MenuProps={MenuProps}
        label={label}
        renderValue={value => {
          return multiSelection ? chipRenderer(multiSelection, names) : typeof value === 'number' ? names.get(value) : null;
        }}
      >
        <MenuItem onClick={handleCreatePrimerClick} value="">
          <AddCircleIcon color="primary" />
          <em style={{ marginLeft: 8 }}>{t('ui:create_primer')}</em>
        </MenuItem>
        {primers.map(primer => {
          const name = names.get(primer.id);
          const id = `${metricsId}-${primer.id}`;
          return <MenuItem key={primer.id} value={primer.id} aria-label={name} aria-describedby={open ? id : undefined}
            sx={{ display: 'block', cursor: 'pointer' }}>
            {name}
            {open && <PrimerMetrics id={id} sequence={primer.sequence} details={details} />}
          </MenuItem>;
        })}
      </Select>
    </FormControl>
  );
}

export default SelectPrimerForm;
