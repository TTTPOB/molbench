import React from 'react';
import { Button, Tooltip } from '@mui/material';
import type { ButtonProps } from '@mui/material';

type Props = Omit<ButtonProps, 'aria-describedby'> & { disabledReason?: string };

/**
 * A button that is disabled with a stated reason. MUI shows no tooltip on a disabled control, so the
 * tooltip sits on a wrapper, and the same reason is the button's accessible description.
 */
export default function ButtonWithDisabledReason({ disabledReason, disabled, ...props }: Props) {
  const reasonId = React.useId();
  return <>
    <Tooltip title={disabledReason ?? ''}><span><Button {...props} disabled={disabled || !!disabledReason} aria-describedby={disabledReason ? reasonId : undefined} /></span></Tooltip>
    {disabledReason && <span id={reasonId} hidden>{disabledReason}</span>}
  </>;
}
