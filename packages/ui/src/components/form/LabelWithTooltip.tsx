import React from 'react';
import { Tooltip } from '@mui/material';
import InfoIcon from '@mui/icons-material/Info';

function LabelWithTooltip({ label, tooltip }: { label: React.ReactNode; tooltip: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      <span>{label}</span>
      <Tooltip disableInteractive={false} title={<span style={{ fontSize: '1.4em' }}>{tooltip}</span>} arrow placement="right">
        <InfoIcon fontSize="small" color="primary" sx={{ marginLeft: '0.25em' }} />
      </Tooltip>
    </div>
  );
}

export default React.memo(LabelWithTooltip);
