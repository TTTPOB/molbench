// A react fucntioncal component that renders a table
// where each row contains a key-value pair of an object
// it uses mui

import { Table, TableBody, TableCell, TableRow } from '@mui/material';
import React from 'react';

function ObjectTable({ object }: { object: Readonly<Record<string, React.ReactNode>> }) {
  return (

    <Table sx={{ my: 2 }}>

      <TableBody>
        {Object.keys(object).map((key) => (
          <TableRow key={key}>
            <TableCell sx={{ py: 0.5 }}><strong>{key}</strong></TableCell>
            <TableCell sx={{ py: 0.5 }}>{object[key]}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>

  );
}

export default React.memo(ObjectTable);
