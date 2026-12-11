import { t, useTranslation } from '@molbench/i18n';
import React from 'react';
import { toDisplay } from '@molbench/protocol/coordinates';
import { Alert, Box, Stack, Tooltip, Typography } from '@mui/material';
import { endPolarityLabel, phosphateLabel, validateEndDisplay } from '@molbench/utils/sequenceEndDisplay';

type Duplex = Extract<ReturnType<typeof validateEndDisplay>, { duplex: unknown }>['duplex'];
type Side = 'left' | 'right';
type Chain = 'watson' | 'crick';
type Props = { duplex: Parameters<typeof validateEndDisplay>[0]; phosphorylation: Parameters<typeof validateEndDisplay>[1];
  title?: string; side?: Side; strand?: Chain | 'both'; };
function terminalText(duplex: Duplex, chain: Chain, side: Side) {
  const bases = duplex[chain];
  const windowLength = Math.max(24, duplex[side].bases.length + 8);
  if (bases.length <= windowLength) return `5′ ${bases} 3′`;
  const fivePrime = (side === 'left') === (chain === 'watson');
  return fivePrime ? `5′ ${bases.slice(0, windowLength)} …` : `… ${bases.slice(-windowLength)} 3′`;
}

/** Textual physical-chain inspection, not a DNA renderer or chemistry model. */
export default function SequenceEndStateSummary({ duplex: inputDuplex, phosphorylation, title = t('collab:sequenceEndStateSummary.title'), side, strand }: Props) {
  useTranslation('collab');
  const checked = validateEndDisplay(inputDuplex, phosphorylation);
  if ('error' in checked) return <Alert severity="error">{checked.error}</Alert>;
  const { duplex } = checked;
  const context = { length: Math.max(duplex.watsonSpan.end, duplex.crickSpan.end), circular: false };
  const ranges = { watson: toDisplay(duplex.watsonSpan, context), crick: toDisplay(duplex.crickSpan, context) };
  return <Box component="section" aria-label={title} sx={{ minWidth: 0, borderTop: '1px solid #CBD5E1', pt: 1 }}>
    <Typography component="h4" sx={{ fontSize: 14, fontWeight: 600 }}>{title}</Typography>
    <Stack direction="row" flexWrap="wrap" gap={1} sx={{ my: 1 }}>
      {(['left', 'right'] satisfies Side[]).map(end => <Box key={end} sx={{ flex: '1 1 140px', bgcolor: side === end ? '#E8F1FA' : '#F3F5F7', p: 1 }}>
        <Typography data-testid={'sequence-end-polarity-' + end} sx={{ fontSize: 13, fontWeight: side === end ? 700 : 400 }}>
          {end === 'left' ? t('collab:sequenceEndStateSummary.leftEnd') : t('collab:sequenceEndStateSummary.rightEnd')}{t('collab:shared.colon')}{endPolarityLabel(duplex[end])}
        </Typography>
        <Typography data-testid={'sequence-end-chemistry-' + end} sx={{ fontSize: 13 }}>
          {t(end === 'left' ? 'collab:sequenceEndDuplexView.watson' : 'collab:sequenceEndDuplexView.crick')} 5′{t('collab:shared.colon')}{phosphateLabel(phosphorylation?.[end === 'left' ? 'watson' : 'crick'])}
        </Typography>
      </Box>)}
    </Stack>
    {(['watson', 'crick'] satisfies Chain[]).map(chain => <Box key={chain} sx={{ mb: 1, borderLeft: '3px solid', borderColor: strand === chain || strand === 'both' ? '#29679F' : 'transparent', pl: 1 }}>
      <Tooltip title={t(`collab:sequenceEndDuplexView.${chain}Hint`)}><Typography sx={{ fontSize: 13, fontWeight: 600 }}>
        {chain === 'watson' ? t('collab:sequenceEndStateSummary.watson') : t('collab:sequenceEndStateSummary.crick')}
      </Typography></Tooltip>
      <Typography sx={{ fontSize: 12, color: '#526173' }}>{t('collab:sequenceEndStateSummary.range', { v1: ranges[chain].start, v2: ranges[chain].end, v3: duplex[chain].length })}</Typography>
      <Typography sx={{ fontSize: 12, color: '#526173' }}>{t('collab:sequenceEndStateSummary.localEnd', { v1: side === 'right' ? t('collab:sequenceEndStateSummary.rightEnd') : t('collab:sequenceEndStateSummary.leftEnd'), v2: ((side || 'left') === 'left') === (chain === 'watson') ? t('collab:sequenceEndStateSummary.fivePrime') : t('collab:sequenceEndStateSummary.threePrime') })}</Typography>
      <Box component="pre" aria-label={t('collab:sequenceEndStateSummary.strandLabel', { v1: title, v2: t(`collab:sequenceEndDuplexView.${chain}`) })} sx={{ m: 0, py: 0.5, overflowX: 'auto', fontSize: 14, fontFamily: 'monospace' }}>
        {terminalText(duplex, chain, side || 'left')}
      </Box>
      {duplex[chain].length > Math.max(24, duplex[side || 'left'].bases.length + 8) && <details>
        <summary style={{ fontSize: 12 }}>{t('collab:sequenceEndStateSummary.completeStrand')}</summary>
        <Box component="pre" sx={{ m: 0, overflowX: 'auto', fontSize: 14 }}>5′ {duplex[chain]} 3′</Box>
      </details>}
    </Box>)}
    <Typography sx={{ fontSize: 12, color: '#526173' }}>{t('collab:sequenceEndStateSummary.description')}</Typography>
  </Box>;
}
