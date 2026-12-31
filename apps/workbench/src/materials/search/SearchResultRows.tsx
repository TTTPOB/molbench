import React from 'react';
import { Box, Button, ButtonBase, Typography } from '@mui/material';
import { t } from '@molbench/i18n';

export function useSearchResultBatch(result: object, size: number) {
  const [revealed, setRevealed] = React.useState<{ result: object; limit: number }>();
  const limit = revealed?.result === result ? revealed.limit : size;
  const firstNew = limit > size ? limit - size : undefined;
  const firstNewRef = React.useRef<HTMLLIElement>(null);
  React.useLayoutEffect(() => {
    const row = firstNewRef.current;
    if (!row) return;
    let target = row.querySelector<HTMLElement>('summary, button') ?? row;
    // A previously collapsed group stays closed; focus its disclosure instead.
    for (let group = row.closest('details:not([open])'); group; group = group.parentElement?.closest('details:not([open])') ?? null) {
      target = group.querySelector<HTMLElement>(':scope > summary') ?? target;
    }
    target.focus();
  }, [firstNew]);
  return { limit, firstNew, firstNewRef, showMore: () => setRevealed({ result, limit: limit + size }) };
}

export function ShowMoreSearchResults({ onClick }: { onClick: () => void }) {
  return <Button type="button" variant="text" size="small" onClick={onClick} sx={{ alignSelf: 'flex-start' }}>
    {t('collab:materialSearch.showMoreResults')}
  </Button>;
}

/** The same quiet, keyboard-accessible row treatment is used by every search scope. */
export function SearchHitRow({ children, onOpen, rowId, source }: { children: React.ReactNode; onOpen?: () => void; rowId: string; source: string }) {
  const sx = {
    display: 'block', width: '100%', textAlign: 'left', px: 1, py: 0.75,
    borderRadius: 0.75, overflowWrap: 'anywhere', color: 'text.primary',
    '&:hover, &:focus-visible': { bgcolor: 'action.hover', boxShadow: 1 },
    '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 1 },
  } as const;
  const identity = { 'data-testid': 'material-search-hit', 'data-hit-id': rowId, 'data-hit-source': source };
  return onOpen ? <ButtonBase {...identity} onClick={onOpen} sx={sx}>{children}</ButtonBase> : <Box {...identity} sx={sx}>{children}</Box>;
}

/** Native disclosure keeps each hierarchy level small without adding card chrome. */
export function SearchResultGroup({ groupId, title, count, level = 4, badge, onCompare, children }: {
  groupId: string; onCompare?: (trigger: HTMLButtonElement) => void; title: string; count?: string; level?: number; badge?: React.ReactNode; children: React.ReactNode;
}) {
  const [expanded, setExpanded] = React.useState(true);
  return <>
    {onCompare && <Button size="small" variant="text" sx={{ position: 'absolute', right: 0, top: '4px', width: 72 }}
      onClick={event => onCompare(event.currentTarget)}>{t('collab:materialSearch.compare')}</Button>}
    <Box component="details" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}
      sx={{ borderTop: 1, borderColor: 'divider', py: 0.5, minWidth: 0 }}>
      <Box component="summary" role="button" aria-expanded={expanded} data-group-id={groupId}
        sx={{ cursor: 'pointer', mr: onCompare ? '72px' : 0, py: 0.75, px: 0.5, borderRadius: 0.5, overflowWrap: 'anywhere', '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' } }}>
        <Typography component="span" role="heading" aria-level={level} variant="subtitle2">{title}</Typography>{' '}
        {count && <><Typography component="span" variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>{count}</Typography>{' '}</>}{badge}
      </Box>
      {children}
    </Box>
  </>;
}
