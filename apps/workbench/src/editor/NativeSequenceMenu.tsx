import { useEffect, useReducer, useRef, useState } from 'react';
import SelectAll from '@mui/icons-material/SelectAll';
import Search from '@mui/icons-material/Search';
import LabelOutlined from '@mui/icons-material/LabelOutlined';
import ViewQuiltOutlined from '@mui/icons-material/ViewQuiltOutlined';
import FactCheckOutlined from '@mui/icons-material/FactCheckOutlined';
import ArrowDropDown from '@mui/icons-material/ArrowDropDown';
import { flushSync } from 'react-dom';
import { Button, Menu, MenuItem, Stack, Tooltip, Typography } from '@mui/material';

const menuIcons = { select: SelectAll, find: Search, annotate: LabelOutlined, views: ViewQuiltOutlined, inspect: FactCheckOutlined };

export interface SequenceMenuItem { cmd: string; text: string; shortcut?: string }
export interface SequenceMenuGroup { id: keyof typeof menuIcons; text: string; submenu: readonly SequenceMenuItem[] }
export interface SequenceMenuCommand { isDisabled: () => string | false; handler: () => unknown }
interface Props {
  groups: readonly SequenceMenuGroup[];
  commands: Readonly<Record<string, SequenceMenuCommand>>;
  onError: (cause: unknown) => void;
  /** Live view-state changes that can alter command availability while a menu is open. */
  subscribe?: (listener: () => void) => () => void;
}

/** Menu presentation only. The host owns command capabilities and every mutation. */
export default function NativeSequenceMenu({ groups, commands, onError, subscribe }: Props) {
  const [open, setOpen] = useState<{ anchor: HTMLElement; groupId: string } | null>(null);
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  // Re-evaluate availability only while a menu shows it, so closed menus add no work to drag selection.
  useEffect(() => open && subscribe ? subscribe(refresh) : undefined, [open, subscribe]);
  const previousFocus = useRef<HTMLElement | null>(null), menu = useRef<HTMLUListElement | null>(null);
  useEffect(() => {
    if (open) return;
    const origin = previousFocus.current; previousFocus.current = null;
    // An invoked dialog or Find owns its new focus; closing a menu must not steal it.
    if (origin?.isConnected && (document.activeElement === document.body || menu.current?.contains(document.activeElement))) origin.focus({ preventScroll: true });
  }, [open]);
  const invoke = (command: SequenceMenuCommand) => {
    if (command.isDisabled()) return;
    // Release the menu focus trap before a command opens Find or another dialog.
    flushSync(() => setOpen(null)); onError(null);
    try { Promise.resolve(command.handler()).catch(onError); }
    catch (cause) { onError(cause); }
  };
  return <Stack direction="row" data-testid="native-sequence-menu">
    {groups.map(group => {
      const Icon = menuIcons[group.id];
      return <Tooltip key={group.id} title={group.text}>
        <Button aria-label={group.text} size="small" sx={{ minWidth: 0, px: 1 }} aria-haspopup="menu" aria-expanded={open?.groupId === group.id}
          onPointerDownCapture={() => { previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
          onClick={event => {
            if (event.detail === 0) previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            setOpen({ anchor: event.currentTarget, groupId: group.id });
          }}><Icon className="sequence-menu-icon" /><span className="sequence-menu-label">{group.text}<ArrowDropDown sx={{ fontSize: 15 }} /></span></Button>
      </Tooltip>;
    })}
    <Menu anchorEl={open?.anchor} open={!!open} onClose={() => setOpen(null)} disableRestoreFocus MenuListProps={{ ref: menu }}>
      {groups.find(group => group.id === open?.groupId)?.submenu.map(item => {
        const command = commands[item.cmd], reason = command.isDisabled();
        return <Tooltip key={item.cmd} describeChild title={reason || ''} placement="right">
          <MenuItem aria-disabled={!!reason} sx={reason ? { color: 'text.disabled' } : undefined}
            onClick={() => invoke(command)} onKeyDown={event => { if (reason && (event.key === 'Enter' || event.key === ' ')) event.preventDefault(); }}>
            <Typography component="span" variant="inherit" sx={{ flex: 1 }}>{item.text}</Typography>
            {item.shortcut && <Typography component="kbd" aria-hidden="true" variant="caption" color="text.secondary" sx={{ ml: 3 }}>{item.shortcut}</Typography>}
          </MenuItem>
        </Tooltip>;
      })}
    </Menu>
  </Stack>;
}
