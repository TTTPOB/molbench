import * as React from 'react';
import { Button, Menu, MenuItem, Typography } from '@mui/material';

type MenuAction = { display: string; onClick: () => void };
type ButtonWithMenuProps = { children: React.ReactNode; menuItems: readonly MenuAction[]; hint?: string; disabled?: boolean };

export default function ButtonWithMenu({ children, menuItems, hint, disabled = false }: ButtonWithMenuProps) {
  const [anchorEl, setAnchorEl] = React.useState<HTMLButtonElement | null>(null);
  const open = Boolean(anchorEl);
  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    setAnchorEl(event.currentTarget);
  };
  const handleClose = () => {
    setAnchorEl(null);
  };

  return (
    <>
      <Button
        id="basic-button"
        aria-controls={open ? 'basic-menu' : undefined}
        aria-haspopup="true"
        aria-expanded={open ? 'true' : undefined}
        onClick={handleClick}
        disabled={disabled}
      >
        {children}
      </Button>
      <Menu
        id="basic-menu"
        anchorEl={anchorEl}
        open={open}
        onClose={handleClose}
        MenuListProps={{
          'aria-labelledby': 'basic-button',
        }}
      >
        {menuItems.map((item) => (
          <MenuItem key={item.display} onClick={() => { item.onClick(); handleClose(); }}>{item.display}</MenuItem>
        ))}
        {hint && <Typography component="li" role="presentation" variant="body2" color="text.secondary"
          sx={{ borderTop: 1, borderColor: 'divider', mt: 0.5, px: 2, pt: 1 }}>{hint}</Typography>}
      </Menu>
    </>
  );
}
