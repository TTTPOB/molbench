import { FormHelperText } from '@mui/material';
import React from 'react';

function CustomFormHelperText({ children }: React.PropsWithChildren) {
  return (
    <FormHelperText component="span">{children}</FormHelperText>
  );
}

export default CustomFormHelperText;
