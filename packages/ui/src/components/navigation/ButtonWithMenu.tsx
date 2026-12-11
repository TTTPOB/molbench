import * as React from 'react';
import { Button, Menu, MenuItem } from '@mui/material';

type MenuAction = { display: string; onClick: () => void };
type ButtonWithMenuProps = { children: React.ReactNode; menuItems: readonly MenuAction[]; disabled?: boolean };

export default function ButtonWithMenu({ children, menuItems, disabled = false }: ButtonWithMenuProps) {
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
        sx={{ height: 26, minHeight: 26, minWidth: 0, padding: '3px 6px', fontSize: 12, lineHeight: '20px' }}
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
      </Menu>
    </>
  );
}
