import { useTaskParameter } from './sourceParameters';
import { useTranslation } from '@molbench/i18n';
import { Button, IconButton, Accordion, AccordionDetails, AccordionSummary, FormControl, ListItemText, Stack, Tooltip } from '@mui/material';
import React from 'react';
import { useProjectChanges, useProjectNavigation } from '../WorkbenchViewContext';
import type { ValidatedProject } from '@molbench/core/document/projectModel';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import CancelIcon from '@mui/icons-material/Cancel';
import SingleInputSelector from './SingleInputSelector';
import SelectPrimerForm from '../primers/SelectPrimerForm';

function PCRUnitWrapper({ index, children, onDelete }: { index: number | null; children: React.ReactNode; onDelete: () => void }) {
  const { t } = useTranslation('ui');
  if (index === null) {
    return (
      <Stack spacing={1.5} className="pcr-unit">
        {children}
      </Stack>
    );
  }

  return (
    <Accordion className="pcr-unit" defaultExpanded>
      <AccordionSummary
        expandIcon={<ExpandMoreIcon />}
        aria-controls={`${index}-content`}
        id={`${index}-header`}
        sx={{ backgroundColor: 'lightgray' }}
      >
        {(index !== 0) && (
        <Tooltip title={t('ui:delete_primer_pair')} arrow placement="left">
          <IconButton aria-label={t('ui:delete_primer_pair')} color="error" onClick={event => { event.stopPropagation(); onDelete(); }} onKeyDown={event => event.stopPropagation()}><CancelIcon /></IconButton>
        </Tooltip>
        )}
        <ListItemText sx={{ my: 0 }}>{t('ui:primer_pair')}{' '}
          {index + 1}
        </ListItemText>
      </AccordionSummary>
      <AccordionDetails sx={{ py: 0 }}>
        <Stack spacing={1.5}>{children}</Stack>
      </AccordionDetails>
    </Accordion>
  );
}

type PrimerProps = Extract<React.ComponentProps<typeof SelectPrimerForm>, { multiple?: false }>;
type Source = ValidatedProject['strategy']['sources'][number];
type PCRUnitProps = { primers: PrimerProps['primers']; forwardPrimerId: PrimerProps['selected']; reversePrimerId: PrimerProps['selected']; onChangeForward: PrimerProps['onChange']; onChangeReverse: PrimerProps['onChange']; sourceId?: Source['id']; sourceInput?: Source['input']; templateId?: number } & ({ index?: null } | { index: number; deletePrimerPair: () => void });
const emptySourceInput: Source['input'] = [];

function PCRUnitForm(props: PCRUnitProps) {
  const { primers, forwardPrimerId, reversePrimerId, onChangeForward, onChangeReverse, sourceId, sourceInput = emptySourceInput, index = null, templateId } = props;
  const { t } = useTranslation('ui');
  const { commitProjectChange } = useProjectChanges();
  const { onNavigateView } = useProjectNavigation();
  const goToPrimerTab = () => {
    onNavigateView('primers');
  };

  const [draftInput, setDraftInput] = useTaskParameter('draftInput', sourceInput);
  const selectedTemplateId = index === null ? templateId : draftInput[index]?.sequence;
  const inputsDirty = JSON.stringify(draftInput) !== JSON.stringify(sourceInput);
  const updateInput = (value: Source['input'][number]) => {
    if (index !== null) {
      const newInput = [...sourceInput];
      newInput[index] = value;
      setDraftInput(newInput);
    }
  };

  const onDelete = () => {
    if ('deletePrimerPair' in props) {
      const newInput = [...sourceInput];
      newInput.splice(props.index, 1);
      props.deletePrimerPair();
      if (sourceId !== undefined) commitProjectChange({ operation: 'previewUpdateStep', sourceId, inputIds: newInput.map(edge => edge.sequence) }).catch(() => {});
    }
  };

  return (
    <PCRUnitWrapper index={index} key={index === null ? null : `pcr-unit-${index}`} onDelete={onDelete}>
      {(index !== null) ? (
        <FormControl fullWidth>
          <SingleInputSelector
            label={t('ui:target_sequence')}
            selectedId={draftInput[index]?.sequence || ''}
            onChange={event => {
              // The menu emits numeric IDs; string values are autofill, which this control does not participate in.
              if (typeof event.target.value === 'number') updateInput({ sequence: event.target.value });
            }}
            targetSourceId={sourceId}
            disabled={index === 0}
          />
        </FormControl>
      ) : null}

      {inputsDirty && sourceId !== undefined && <Button type="button" onClick={() => commitProjectChange({ operation: 'previewUpdateStep', sourceId, inputIds: draftInput.map(edge => edge.sequence) }).catch(() => {})}>{t('ui:save_step')}</Button>}
      <SelectPrimerForm
        primers={primers}
        templateId={selectedTemplateId}
        selected={forwardPrimerId}
        onChange={onChangeForward}
        goToPrimerTab={goToPrimerTab}
        label={t('ui:forward_primer')}
      />
      <SelectPrimerForm
        primers={primers}
        templateId={selectedTemplateId}
        selected={reversePrimerId}
        onChange={onChangeReverse}
        goToPrimerTab={goToPrimerTab}
        label={t('ui:reverse_primer')}
      />
    </PCRUnitWrapper>
  );
}

export default PCRUnitForm;
