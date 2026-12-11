import React from 'react';
import { Table, TableContainer } from '@mui/material';
import type { TableProps } from '@mui/material';

type DataTableProps = TableProps & { fill?: boolean; containerRef?: React.Ref<HTMLDivElement> };

// Use MUI TableHead/TableBody/TableRow/TableCell children. The caller supplies
// the accessible label, scope caption and a full-width empty row when needed.
export default function DataTable({ children, fill = false, containerRef, ...tableProps }: DataTableProps) {
  return <TableContainer ref={containerRef} sx={fill ? { flex: 1, minHeight: 0 } : undefined}><Table size="small" {...tableProps}>{children}</Table></TableContainer>;
}
