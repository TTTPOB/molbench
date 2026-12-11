import { Tab } from '@mui/material';
import type { TabProps } from '@mui/material';
import React from 'react';

const CustomTab = React.forwardRef<HTMLButtonElement, TabProps<'button'> & { index?: number }>(({ label, index, ...other }, ref) => (
  <Tab
    component="button"
    label={label}
    id={`tab-${index}`}
    aria-controls={`tab-panel-${index}`}
    ref={ref}
    {...other}
  />
));

export default CustomTab;
