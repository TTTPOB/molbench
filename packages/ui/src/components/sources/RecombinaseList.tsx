import { t, useTranslation } from '@molbench/i18n';
import React from 'react';
import type { RecombinaseDefinition } from '@molbench/protocol/schema';
import { Box, Button, Chip, FormControl, TextField } from '@mui/material';
import LabelWithTooltip from '../form/LabelWithTooltip';

interface Props {
  recombinases: RecombinaseDefinition[];
  setRecombinases: (value: RecombinaseDefinition[]) => void;
}

const SITE_PATTERN = /^[A-Z]+[a-z]+[A-Z]+$/;
const DEFAULT_SITE1_NAME = 'attB';
const DEFAULT_SITE2_NAME = 'attP';
const getSitePatternHelp = () => t('ui:recombinase_sites_help');

function RecombinaseList({ recombinases, setRecombinases }: Props) {
  const { t } = useTranslation('ui');
  const [name, setName] = React.useState('');
  const [site1, setSite1] = React.useState('');
  const [site2, setSite2] = React.useState('');
  const [site1Name, setSite1Name] = React.useState(DEFAULT_SITE1_NAME);
  const [site2Name, setSite2Name] = React.useState(DEFAULT_SITE2_NAME);
  const [site1Error, setSite1Error] = React.useState('');
  const [site2Error, setSite2Error] = React.useState('');

  const validateSite = (value: string) => {
    if (!value.trim()) return t('ui:field_required');
    if (!SITE_PATTERN.test(value)) return getSitePatternHelp();
    return '';
  };

  const onAdd = () => {
    const err1 = validateSite(site1);
    const err2 = validateSite(site2);
    setSite1Error(err1);
    setSite2Error(err2);
    if (err1 || err2) return;

    const rec = {
      site1: site1.trim(),
      site2: site2.trim(),
      site1_name: site1Name.trim() || DEFAULT_SITE1_NAME,
      site2_name: site2Name.trim() || DEFAULT_SITE2_NAME,
      ...(name.trim() && { name: name.trim() }),
    };
    setRecombinases([...recombinases, rec]);
    setName('');
    setSite1('');
    setSite2('');
    setSite1Name(DEFAULT_SITE1_NAME);
    setSite2Name(DEFAULT_SITE2_NAME);
    setSite1Error('');
    setSite2Error('');
  };

  const onRemove = (index: number) => {
    setRecombinases(recombinases.filter((_, i) => i !== index));
  };

  return (
    <>
      <FormControl fullWidth sx={{ mt: 1 }}>
        <LabelWithTooltip
          label={t('ui:recombinase_recognition_sites')}
          tooltip={getSitePatternHelp()}
        />
      </FormControl>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
        <TextField
          fullWidth
          label={t('ui:recombinase_name_optional')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          size="small"
        />
        <TextField
          label={t('ui:site_1')}
          fullWidth
          value={site1}
          onChange={(e) => { setSite1(e.target.value); setSite1Error(''); }}
          error={Boolean(site1Error)}
          helperText={site1Error}
          size="small"
          placeholder={t('ui:e_g_aaaattc')}
          sx={{ '& input': { fontFamily: 'monospace' } }}
        />
        <TextField
          label={t('ui:site_1_name')}
          fullWidth
          value={site1Name}
          onChange={(e) => setSite1Name(e.target.value)}
          size="small"
          placeholder={DEFAULT_SITE1_NAME}
        />
        <TextField
          label={t('ui:site_2')}
          fullWidth
          value={site2}
          onChange={(e) => { setSite2(e.target.value); setSite2Error(''); }}
          error={Boolean(site2Error)}
          helperText={site2Error}
          size="small"
          placeholder={t('ui:e_g_ccaagc')}
          sx={{ '& input': { fontFamily: 'monospace' } }}
        />
        <TextField
          label={t('ui:site_2_name')}
          fullWidth
          value={site2Name}
          onChange={(e) => setSite2Name(e.target.value)}
          size="small"
          placeholder={DEFAULT_SITE2_NAME}
        />
        <Button onClick={onAdd} size="small" sx={{ alignSelf: 'flex-start' }}>{t('ui:add_recombinase')}</Button>
      </Box>
      {recombinases.length > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}>
          {recombinases.map((rec, i) => (
            <Chip
              key={`${rec.site1}-${rec.site2}-${i}`}
              label={rec.name || `${rec.site1} / ${rec.site2}`}
              onDelete={() => onRemove(i)}
              size="small"
            />
          ))}
        </Box>
      )}
    </>
  );
}

export default React.memo(RecombinaseList);
