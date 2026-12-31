import React, { useId } from 'react';
import { Box, FormControlLabel, FormLabel, Radio, RadioGroup } from '@mui/material';
import { createSvgIcon } from '@mui/material/utils';
import { useTranslation } from '@molbench/i18n';
import { ForwardPrimerIcon, ReversePrimerIcon } from '../OperationTypeIcon';

const icons = {
  forward: ForwardPrimerIcon,
  reverse: ReversePrimerIcon,
  unstranded: createSvgIcon(<path d="M2 6h20v3H2zm0 9h20v3H2z" />, 'Unstranded'),
  hidden: createSvgIcon(<path d="M2 5h20v7H2zm0 12h20v2H2z" />, 'ForwardWithoutArrow'),
  both: createSvgIcon(<path d="M2 5h13V2l7 5-7 5V9H2zm20 14H9v3l-7-5 7-5v3h13z" />, 'BothStrands'),
};

type Option = { value: string; label: string; icon: keyof typeof icons };
type FieldProps = { label: string; disabled?: boolean };

export function DirectionField({ label, value, disabled, options, onChange }: FieldProps & {
  value: string | undefined; options: Option[]; onChange: (value: string) => void;
}) {
  const id = useId();
  return <Box sx={{ minWidth: 0, maxWidth: '100%' }}>
    <FormLabel component="div" id={id} disabled={disabled} sx={{ typography: 'body2' }}>{label}</FormLabel>
    <RadioGroup row aria-labelledby={id} value={value ?? ''} onChange={(_, next) => onChange(next)} sx={{ gap: .5 }}>
      {options.map(option => {
        const Icon = icons[option.icon];
        return <FormControlLabel key={option.value} value={option.value} disabled={disabled}
          control={<Radio size="small" sx={{ p: .5 }} />}
          sx={{ m: 0, pr: 1, minWidth: 0, maxWidth: '100%', borderRadius: 1,
            bgcolor: option.value === value ? 'action.selected' : undefined,
            '&:not(.Mui-disabled):hover': { bgcolor: 'action.hover' } }}
          label={<Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: .5, typography: 'body2', overflowWrap: 'anywhere' }}>
            <Icon fontSize="small" />{option.label}
          </Box>} />;
      })}
    </RadioGroup>
  </Box>;
}

export function SequenceDirectionField({ value, onChange, showEnds, ...props }: FieldProps & {
  value: number; onChange: (strand: 1 | -1) => void; showEnds?: boolean;
}) {
  const { t } = useTranslation('ui');
  return <DirectionField {...props} value={String(value)} onChange={next => onChange(next === '1' ? 1 : -1)} options={[
    { value: '1', label: t(showEnds ? 'collab:shared.forward5to3' : 'ui:forward'), icon: 'forward' },
    { value: '-1', label: t(showEnds ? 'collab:shared.reverseComplement5to3' : 'ui:reverse_complement'), icon: 'reverse' },
  ]} />;
}
