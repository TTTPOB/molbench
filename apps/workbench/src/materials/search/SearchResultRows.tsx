import React from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';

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
export function SearchResultGroup({ groupId, title, count, level = 4, badge, children }: {
  groupId: string; title: string; count?: string; level?: number; badge?: React.ReactNode; children: React.ReactNode;
}) {
  const [expanded, setExpanded] = React.useState(true);
  return <Box component="details" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}
    sx={{ borderTop: 1, borderColor: 'divider', py: 0.5, minWidth: 0 }}>
    <Box component="summary" role="button" aria-expanded={expanded} data-group-id={groupId}
      sx={{ cursor: 'pointer', py: 0.75, px: 0.5, borderRadius: 0.5, overflowWrap: 'anywhere', '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' } }}>
      <Typography component="span" role="heading" aria-level={level} variant="subtitle2">{title}</Typography>{' '}
      {count && <><Typography component="span" variant="caption" color="text.secondary">{count}</Typography>{' '}</>}{badge}
    </Box>
    {children}
  </Box>;
}
