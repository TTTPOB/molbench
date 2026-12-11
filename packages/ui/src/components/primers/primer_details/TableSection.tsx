import React from 'react';
import { TableCell, TableRow } from '@mui/material';

type TableSectionProps = { title?: React.ReactNode; values: readonly (readonly [string, React.ReactNode, React.ReactNode?])[] };

export default function TableSection({ title, values }: TableSectionProps) {
  return (
    <>
      {title && <TableRow><TableCell sx={{ fontWeight: 600, textAlign: 'center', fontSize: 16 }} colSpan={3}>{title}</TableCell></TableRow>}
      {values.map((value) => (
        <TableRow key={value[0]}>
          <TableCell width="50%" sx={{ fontWeight: 'bold', textAlign: 'right' }}>{value[0]}</TableCell>
          <TableCell colSpan={value[2] ? 1 : 2} sx={{ width: '1px', whiteSpace: 'nowrap' }}>{value[1]}</TableCell>
          {value[2] && <TableCell>{value[2]}</TableCell>}
        </TableRow>
      ))}
    </>
  );
}
