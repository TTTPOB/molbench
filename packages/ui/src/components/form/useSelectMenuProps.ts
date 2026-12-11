import React from 'react';
import type { MenuProps } from '@mui/material';

const wrappingItems = { '& .MuiMenuItem-root': { whiteSpace: 'normal', overflowWrap: 'anywhere' } } as const;

/**
 * Keep a select menu exactly as wide as its select, so long options wrap instead of overflowing the
 * surrounding panel. The menu is portalled, so its width is measured from the select when it opens.
 * An unmeasured layout (jsdom, a hidden panel) keeps the natural width rather than collapsing to zero.
 */
export default function useSelectMenuProps(): { MenuProps: Partial<MenuProps>; onOpen: (event: React.SyntheticEvent) => void } {
  const [anchorWidth, setAnchorWidth] = React.useState(0);
  const onOpen = (event: React.SyntheticEvent) => {
    // MUI anchors the menu on the select display node's parent and sizes its minimum width from the same box.
    setAnchorWidth(event.currentTarget.parentElement?.clientWidth ?? 0);
  };
  const MenuProps = React.useMemo<Partial<MenuProps>>(() => ({
    sx: wrappingItems,
    PaperProps: { sx: anchorWidth > 0 ? { width: anchorWidth, maxWidth: anchorWidth, boxSizing: 'border-box' } : undefined },
  }), [anchorWidth]);
  return { MenuProps, onOpen };
}
