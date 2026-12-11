import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { TableCell, TableRow } from '@mui/material';

import type { ThermodynamicResult } from '@molbench/protocol/schema';

type Primer3FigureProps = { figure: NonNullable<ThermodynamicResult['figure']> };

export default function Primer3Figure({ figure }: Primer3FigureProps) {
  const { t } = useTranslation('ui');
  // Keep meaningful leading alignment; trim only the unused right-hand padding.
  const rows = figure.split('\n').map(row => row.trimEnd());
  return <TableRow>
    <TableCell colSpan={3} sx={{ padding: 0, margin: 0, maxWidth: 0 }}>
      <div role="region" aria-label={t('ui:primer3_structure_diagram')} tabIndex={0} style={{ maxWidth: '100%', overflowX: 'auto' }}>
        <code style={{ display: 'block', width: 'max-content', minWidth: '100%', boxSizing: 'border-box',
          whiteSpace: 'pre', fontFamily: 'monospace', fontSize: 14, lineHeight: '20px', padding: 8 }}>
          {rows.join('\n')}
        </code>
      </div>
    </TableCell>
  </TableRow>;
}
