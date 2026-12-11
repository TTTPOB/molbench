import { dna } from '@molbench/utils/sequenceValidation';
import EnzymeViewer from "../form/EnzymeViewer";
import { useEnzymeCatalog } from "../../providers/EnzymeCatalogContext";
import { useTranslation } from '@molbench/i18n';
import React from 'react';
import type { Annotation, Span } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';

interface Props {
  onInsert: (value: { sequence: string; features: Annotation[] }) => void; readOnly?: boolean;
  enzyme?: string | null; onEnzymeChange: (value: string | null) => void; selection?: Span; coordinateContext: CoordinateContext;
}
import { toDisplay } from '@molbench/protocol/coordinates';
import { Box, TextField, Button, Checkbox, FormControlLabel, Stack, Tab, Tabs, Typography } from '@mui/material';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { getEnzymeRecognitionSequence } from '@molbench/utils/enzyme_utils';

import EnzymeSelect from '../form/EnzymeSelect';

// Reuse the existing enzyme library and IUPAC input rules. Insertion coordinates
// and effective sequence editing remain owned by the complete-oligo form.
export default function ManualPrimerExtensions({ onInsert, readOnly = false, enzyme = null, onEnzymeChange, selection = { start: 0, end: 0 }, coordinateContext }: Props) {
  const { t } = useTranslation('ui');
  const { catalog } = useEnzymeCatalog();
  const [mode, setMode] = React.useState('enzyme');
  const [custom, setCustom] = React.useState('');
  const [protection, setProtection] = React.useState('');
  const [inverted, setInverted] = React.useState(false);
  const site = enzyme ? getEnzymeRecognitionSequence(enzyme, catalog.byName).toUpperCase() : '';
  const orientedSite = inverted ? getReverseComplementSequenceString(site) : site;
  const added = (mode === 'enzyme' ? protection + orientedSite : custom).toUpperCase();
  const validAdded = !!added && dna.test(added) && (mode !== 'enzyme' || !!site);
  return <Box component="section" aria-label={t('ui:insert_at_the_primer_caret')} sx={{ width: 480, maxWidth: 'calc(100vw - 48px)', p: 2, boxSizing: 'border-box' }}>
    <Tabs value={mode} onChange={(_, value) => setMode(value)} aria-label={t('ui:insert_content')} sx={{ minHeight: 36, mb: 1.5, '& .MuiTab-root': { minHeight: 36, p: 1, textTransform: 'none' } }}>
      <Tab value="enzyme" label={t('ui:restriction_site')} /><Tab value="custom" label={t('ui:custom_degenerate_sequence')} />
    </Tabs>
    <Stack spacing={1.5}>
      {mode === 'enzyme' ? <>
        <EnzymeSelect multiple={false} value={enzyme} disabled={readOnly} onChange={onEnzymeChange} label={t('ui:search_enzyme_names_recognition_sites')} />
        <Stack direction="row" alignItems="center" spacing={1} flexWrap="wrap" useFlexGap>
          <Typography variant="body2" sx={{ flex: 1 }}>{t('ui:recognition_sequence')}<Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 600 }}>{orientedSite || t('ui:select_an_enzyme_first')}</Box></Typography>
          <FormControlLabel sx={{ m: 0 }} control={<Checkbox size="small" checked={inverted} onChange={event => setInverted(event.target.checked)} disabled={readOnly} />} label={t('ui:reverse_recognition_site')} />
        </Stack>
        {enzyme && <EnzymeViewer enzyme={catalog.byName[enzyme.toLowerCase()]} reverse={inverted} />}
        <TextField size="small" label={t('ui:5_protective_bases_enter_manually_optional')} value={protection} disabled={readOnly} onChange={event => setProtection(event.target.value)}
          error={!dna.test(protection)} helperText={t('ui:insert_protective_bases_followed_by_the_recognition_sequence_no_bases_are_added_autom')} inputProps={{ spellCheck: false, style: { fontFamily: 'monospace' } }} />
      </> : <TextField size="small" label={t('ui:custom_sequence_dna_iupac')} multiline minRows={2} value={custom} disabled={readOnly} onChange={event => setCustom(event.target.value)}
        error={!dna.test(custom)} helperText={t('ui:degenerate_bases_r_a_g_y_c_t_s_g_c_w_a_t_k_g_t_m_a_c_b_c_g_t_d_a_g_t_h_a_c_t_v_a_c_g_')} inputProps={{ spellCheck: false, style: { fontFamily: 'monospace' } }} />}
      <Box sx={{ bgcolor: '#F3F5F7', p: 1, borderRadius: 1, overflowWrap: 'anywhere' }}>
        <Typography variant="caption" sx={{ color: '#64748B' }}>{selection.end > selection.start ? t('ui:replace_primer_range', toDisplay(selection, coordinateContext)) : t('ui:insert_after_primer_position', { position: toDisplay({ position: selection.start }, coordinateContext).position, endLabel: selection.start === 0 ? t('ui:5_end') : '' })}</Typography>
        <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>{added || t('ui:no_insertion_content_yet')}</Typography>
      </Box>
      <Button variant="contained" disabled={readOnly || !validAdded} onClick={() => onInsert({ sequence: added, features: mode === 'enzyme' ? [{ name: enzyme, type: 'restriction_site', location: { operator: 'join', parts: [{ span: { start: protection.length, end: added.length }, strand: 1 }] },
        sequence: orientedSite, provenance: 'selected-enzyme-recognition-site' }] : [] })}>{t('ui:insert_at_caret')}{added ? ` ${added.length} nt` : ''}</Button>
    </Stack>
  </Box>;
}
