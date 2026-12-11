import { t, useTranslation } from '@molbench/i18n';
import { toDisplay } from '@molbench/protocol/coordinates';
import React from 'react';
import { Alert, Box, Button, ButtonBase, Stack, Tooltip, Typography } from '@mui/material';
import { displayPhosphorylation, projectTerminalColumns, validateEndDisplay } from '@molbench/utils/sequenceEndDisplay';

type Side = NonNullable<Parameters<typeof projectTerminalColumns>[1]>;
type Chain = 'watson' | 'crick';
type Props = { duplex: Parameters<typeof validateEndDisplay>[0];
  endChemistry: NonNullable<Parameters<typeof displayPhosphorylation>[0]>;
  side?: Side; strand?: Chain; title?: string; disabled?: boolean;
  onSelect?: (target: { side: Side; strand: Chain }) => void; };
/** Local physical alignment from explicit chain ranges; no inferred DNA or editor state. */
export default function SequenceEndDuplexView({ duplex: inputDuplex, endChemistry, side = 'left', strand = 'watson',
  title = t('collab:sequenceEndDuplexView.title'), onSelect, disabled = false }: Props) {
  useTranslation('collab');
  const selectedRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    selectedRef.current?.scrollIntoView?.({ block: 'nearest', inline: side === 'left' ? 'start' : 'end' });
  }, [inputDuplex, side, strand]);
  const checked = validateEndDisplay(inputDuplex, displayPhosphorylation(endChemistry));
  if ('error' in checked) return <Alert severity="error">{checked.error}</Alert>;
  const { duplex } = checked;
  const projection = projectTerminalColumns(duplex, side);
  const display = toDisplay(projection.span, { length: Math.max(duplex.watsonSpan.end, duplex.crickSpan.end), circular: false });
  return <Box component="section" aria-label={title} sx={{ my: 1, minWidth: 0 }}>
    <Typography component="h4" sx={{ fontSize: 14, fontWeight: 600 }}>{title}</Typography>
    <Stack direction="row" gap={1}>
      {(['left', 'right'] satisfies Side[]).map(end => <Button variant="text" key={end} size="small" aria-pressed={side === end} disabled={disabled || !onSelect}
        onClick={() => onSelect?.({ side: end, strand })}>{end === 'left' ? t('collab:sequenceEndDuplexView.inspectLeft') : t('collab:sequenceEndDuplexView.inspectRight')}</Button>)}
    </Stack>
    <Typography sx={{ fontSize: 12, color: '#526173' }}>{t('collab:sequenceEndDuplexView.coordinatesHint', { v1: display.start, v2: display.end })}</Typography>
    <Box sx={{ overflowX: 'auto', px: 1, pt: 0.5, pb: 1 }}>
      {(['watson', 'crick'] satisfies Chain[]).map(chain => {
        const range = duplex[`${chain}Span`];
        return <Box key={chain} sx={{ width: 'max-content', minWidth: '100%', mb: 1 }}>
          <Tooltip title={t(`collab:sequenceEndDuplexView.${chain}Hint`)}><Typography sx={{ fontSize: 12 }}>{t(`collab:sequenceEndDuplexView.${chain}`)} {chain === 'watson' ? '5′ → 3′' : '3′ → 5′'}</Typography></Tooltip>
          <Box aria-label={t('collab:sequenceEndDuplexView.rowLabel', { v1: title, v2: t(`collab:sequenceEndDuplexView.${chain}`) })} sx={{ fontFamily: 'monospace', fontSize: 16, lineHeight: '24px', whiteSpace: 'pre', pt: '18px' }}>
            {Array.from(projection[chain]).map((base, index) => {
              const coordinate = projection.span.start + index;
              const ends: Side[] = [];
              if (coordinate === range.start) ends.push('left');
              if (coordinate === range.end - 1) ends.push('right');
              if (!ends.length) return <span key={coordinate}>{base}</span>;
              // A one-base chain has both termini at this column; preserve both targets.
              const selectedSide = ends.includes(side) ? side : ends[0];
              const fivePrime = (selectedSide === 'left') === (chain === 'watson');
              const selected = side === selectedSide && strand === chain;
              const chemistry = endChemistry[chain === 'watson' ? 'watson5Prime' : 'crick5Prime'];
              const fivePrimeMarker = `5′${chemistry === 'unknown' ? '?' : chemistry}`;
              const marker = ends.length === 2 ? `3′ / ${fivePrimeMarker}` : fivePrime ? fivePrimeMarker : '3′';
              return <ButtonBase key={coordinate} type="button" ref={selected ? selectedRef : undefined}
                aria-label={t('collab:sequenceEndDuplexView.selectEnd', { v1: title, v2: selectedSide === 'left' ? t('collab:shared.left') : t('collab:shared.right'), v3: t(`collab:sequenceEndDuplexView.${chain}`), v4: fivePrime ? '5′' : '3′' })}
                aria-pressed={selected} disabled={disabled || !onSelect}
                onClick={() => onSelect?.({ side: selectedSide, strand: chain })}
                sx={{ display: 'inline-block', verticalAlign: 'baseline', position: 'relative', width: '1ch', padding: 0, margin: 0, border: 0,
                  font: 'inherit', color: '#173B5D', background: selected ? '#BDDDF6' : '#E8F1FA',
                  outline: selected ? '2px solid #29679F' : undefined, '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}>
                <span aria-hidden="true" style={{ position: 'absolute', top: -18, left: 0, fontSize: 11, lineHeight: '16px', whiteSpace: 'nowrap' }}>{marker}</span>
                {base}
              </ButtonBase>;
            })}
          </Box>
        </Box>;
      })}
    </Box>
  </Box>;
}
