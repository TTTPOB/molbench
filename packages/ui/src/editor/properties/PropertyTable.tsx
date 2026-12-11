import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, IconButton, Menu, MenuItem, Stack, TableBody, TableCell, TableHead, TableRow, TableSortLabel, TextField, Tooltip, Typography } from '@mui/material';
import ContentCopy from '@mui/icons-material/ContentCopy';
import FilterList from '@mui/icons-material/FilterList';
import ViewColumn from '@mui/icons-material/ViewColumn';
import { columnFilteringFeature, columnResizingFeature, columnSizingFeature, columnVisibilityFeature, createFilteredRowModel, createSortedRowModel, globalFilteringFeature, rowSelectionFeature, rowSortingFeature, sortFn_alphanumeric, sortFn_basic, tableFeatures, useTable, type ColumnDef, type Row, type RowSelectionState, type SortingState, type ColumnVisibilityState } from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import DataTable from '../../components/DataTable';
import useDragCursor from '../../hooks/useDragCursor';
import { matchesPropertyFilter, matchesPropertySearch, parsePropertySearch, type PropertyCellValue, type PropertyColumnFilter, type ColumnFilterOperator } from './propertyTableQuery';

export interface PropertyTableColumn<T extends object> {
  id: string;
  label: string;
  copyHeader: string;
  value: (record: T) => PropertyCellValue;
  render?: (record: T) => React.ReactNode;
  numeric?: boolean;
  width?: number;
}
export interface PropertyTableProps<T extends object> {
  label: string;
  records: readonly T[];
  columns: readonly PropertyTableColumn<T>[];
  getRowId: (record: T) => string;
  rowLabel: (record: T) => string;
  onActivate?: (record: T) => void;
  onEdit?: (record: T) => void;
  activeId?: string | null;
  toolbar?: React.ReactNode;
  selectionActions?: (records: readonly T[]) => React.ReactNode;
  initialSorting?: SortingState;
  initialSelection?: RowSelectionState;
}
const features = tableFeatures({ columnFilteringFeature, columnResizingFeature, columnSizingFeature, columnVisibilityFeature, globalFilteringFeature, rowSelectionFeature, rowSortingFeature, filteredRowModel: createFilteredRowModel(), sortedRowModel: createSortedRowModel(), sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic } });
interface VirtualRowProps<T extends object> {
  row: Row<typeof features, T>; index: number; selected: boolean; active: boolean;
  columns: readonly PropertyTableColumn<T>[]; label: string;
  onSelect: (row: Row<typeof features, T>, range: boolean, toggle: boolean) => void;
  onEdit?: (record: T) => void;
  onCellFocus: (rowId: string, columnId: string) => void;
  onCellMenu: (rowId: string, columnId: string, event: React.MouseEvent) => void;
}
interface VirtualBodyProps<T extends object> {
  rows: readonly Row<typeof features, T>[]; scroll: React.RefObject<HTMLDivElement>; density: number; activeId?: string | null; emptyLabel: string;
  columns: readonly PropertyTableColumn<T>[]; rowLabel: (record: T) => string;
  RowComponent: React.ComponentType<VirtualRowProps<T>>;
  onSelect: VirtualRowProps<T>['onSelect']; onEdit: VirtualRowProps<T>['onEdit'];
  onCellFocus: VirtualRowProps<T>['onCellFocus']; onCellMenu: VirtualRowProps<T>['onCellMenu'];
}
function VirtualBody<T extends object>({ rows, scroll, density, activeId, emptyLabel, columns, rowLabel, RowComponent, onSelect, onEdit, onCellFocus, onCellMenu }: VirtualBodyProps<T>) {
  const { t } = useTranslation();
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => scroll.current, estimateSize: () => density, overscan: 8 });
  useEffect(() => { virtual.measure(); }, [density, virtual]);
  const items = virtual.getVirtualItems(), first = items[0], last = items.at(-1);
  const spacer = (height: number, key: string) => height > 0 ? <TableRow key={key} aria-hidden><TableCell colSpan={columns.length + 1} sx={{ p: 0, border: 0, height }} /></TableRow> : null;
  return <TableBody>
    {spacer(first?.start ?? 0, 'before')}
    {items.map(item => { const row = rows[item.index]; return row ? <RowComponent key={row.id} row={row} index={item.index} selected={row.getIsSelected()} active={row.id === activeId} columns={columns}
      label={t('ui:propertyTable.selectRow', { name: rowLabel(row.original) })} onSelect={onSelect} onEdit={onEdit} onCellFocus={onCellFocus} onCellMenu={onCellMenu} /> : null; })}
    {spacer(last ? virtual.getTotalSize() - last.end : 0, 'after')}
    {!rows.length && <TableRow><TableCell colSpan={columns.length + 1}>{emptyLabel}</TableCell></TableRow>}
  </TableBody>;
}
type CopyTarget = { rowId: string; columnId: string; x: number; y: number };
const textOperators: readonly ColumnFilterOperator[] = ['contains', 'notContains', 'startsWith', 'endsWith', 'equal', 'notEqual', 'empty', 'notEmpty', 'inList', 'notInList'];
const numberOperators: readonly ColumnFilterOperator[] = ['equal', 'notEqual', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notEmpty', 'inList', 'notInList'];
const initialFilter = (numeric?: boolean): PropertyColumnFilter => ({ operator: numeric ? 'equal' : 'contains', value: '', upper: '' });
const isActiveFilter = (filter: PropertyColumnFilter) => filter.operator === 'empty' || filter.operator === 'notEmpty' || (filter.value !== '' && (filter.operator !== 'between' || filter.upper !== ''));
const tsvCell = (value: PropertyCellValue): string => {
  const text = String(value ?? '');
  return /[\t\r\n"]/u.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
};

/** One local table state and row model; no biological analysis or document writes. */
export default function PropertyTable<T extends object>({ label, records, columns, getRowId, rowLabel, onActivate, onEdit, activeId, toolbar, selectionActions, initialSorting = [], initialSelection = {} }: PropertyTableProps<T>) {
  const { t } = useTranslation();
  const cursor = useDragCursor();
  const [query, setQuery] = useState('');
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [selection, setSelection] = useState<RowSelectionState>(initialSelection);
  const [visibility, setVisibility] = useState<ColumnVisibilityState>({});
  const [filters, setFilters] = useState<Record<string, PropertyColumnFilter>>({});
  const [showFilters, setShowFilters] = useState(false);
  const [density, setDensity] = useState(32);
  const [displayAnchor, setDisplayAnchor] = useState<HTMLElement | null>(null);
  const [copyTarget, setCopyTarget] = useState<CopyTarget | null>(null);
  const [copyError, setCopyError] = useState('');
  const [copied, setCopied] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const selectionAnchor = useRef<string | null>(null);
  const focusedCell = useRef<{ rowId: string; columnId: string } | null>(null);
  const terms = useMemo(() => parsePropertySearch(query), [query]);
  const columnMap = useMemo(() => new Map(columns.map(column => [column.id, column])), [columns]);
  const definitions = useMemo<ColumnDef<typeof features, T>[]>(() => columns.map(column => ({
    id: column.id, header: column.label, accessorFn: column.value, size: column.width ?? 160, minSize: 70,
    sortFn: column.numeric ? 'basic' : 'alphanumeric', sortDescFirst: false,
    filterFn: (row, id, filter: PropertyColumnFilter) => matchesPropertyFilter(row.getValue<PropertyCellValue>(id), filter),
  })), [columns]);
  // A new accessor definition must also give TanStack new core rows, invalidating its own value cache.
  const inputs = useMemo(() => ({ data: [...records], columns: definitions }), [records, definitions]);
  const columnFilters = useMemo(() => Object.entries(filters).filter(([, filter]) => isActiveFilter(filter)).map(([id, value]) => ({ id, value })), [filters]);
  const globalFilterFn = useCallback((row: Row<typeof features, T>, id: string) => matchesPropertySearch(row.getValue<PropertyCellValue>(id), terms), [terms]);
  const hasNumericTerm = useMemo(() => terms.some(term => term.numeric !== null), [terms]);
  const getColumnCanGlobalFilter = useCallback((column: { id: string }) => visibility[column.id] !== false && (hasNumericTerm || !columnMap.get(column.id)?.numeric), [visibility, hasNumericTerm, columnMap]);
  const table = useTable<typeof features, T>({
    features,
    data: inputs.data, columns: inputs.columns, getRowId, state: { sorting, rowSelection: selection, columnVisibility: visibility, globalFilter: query, columnFilters },
    onSortingChange: setSorting, onRowSelectionChange: setSelection, onColumnVisibilityChange: setVisibility, onGlobalFilterChange: setQuery,
    globalFilterFn, getColumnCanGlobalFilter, columnResizeMode: 'onChange', enableMultiSort: true,
  });
  // Materialize the table's own display accessor cache when its inputs change, not on the first keystroke.
  useMemo(() => { const coreRows = table.getCoreRowModel().rows; for (let index = 0; index < inputs.data.length; index++) for (const column of columns) coreRows[index].getValue(column.id); }, [table, inputs, columns]);
  const rowColumns = useMemo(() => columns.filter(column => visibility[column.id] !== false), [columns, visibility]);
  const rows = table.getRowModel().rows;
  const selected = useMemo(() => rows.filter(row => selection[row.id]), [rows, selection]);
  const visibleColumns = table.getVisibleLeafColumns();
  const setFilter = (id: string, patch: Partial<PropertyColumnFilter>, numeric?: boolean) => setFilters(current => ({ ...current, [id]: { ...(current[id] ?? initialFilter(numeric)), ...patch } }));
  const selectRow = useCallback((row: Row<typeof features, T>, range: boolean, toggle: boolean) => {
    const anchorIndex = rows.findIndex(item => item.id === selectionAnchor.current), index = rows.indexOf(row);
    if (range && anchorIndex >= 0) setSelection(current => ({ ...current, ...Object.fromEntries(rows.slice(Math.min(index, anchorIndex), Math.max(index, anchorIndex) + 1).map(item => [item.id, true])) }));
    else if (toggle) row.toggleSelected();
    else { setSelection({ [row.id]: true }); onActivate?.(row.original); }
    selectionAnchor.current = row.id;
  }, [rows, onActivate]);
  const focusCell = useCallback((rowId: string, columnId: string) => { focusedCell.current = { rowId, columnId }; }, []);
  const openCellMenu = useCallback((rowId: string, columnId: string, event: React.MouseEvent) => {
    event.preventDefault(); event.stopPropagation(); focusedCell.current = { rowId, columnId }; setCopyTarget({ rowId, columnId, x: event.clientX, y: event.clientY });
  }, []);
  const RecordRow = useMemo(() => React.memo(function RecordRow({ row, index, selected, active, columns, label, onSelect, onEdit, onCellFocus, onCellMenu }: VirtualRowProps<T>) {
    return <TableRow hover tabIndex={0} aria-rowindex={index + 2} aria-selected={selected} selected={selected || active} sx={{ cursor: 'pointer' }}
      onClick={event => onSelect(row, event.shiftKey, event.ctrlKey || event.metaKey)} onDoubleClick={() => onEdit?.(row.original)}
      onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onSelect(row, event.shiftKey, event.ctrlKey || event.metaKey); } }}>
      <TableCell padding="checkbox"><Checkbox size="small" checked={selected} inputProps={{ 'aria-label': label }}
        onClick={event => { event.stopPropagation(); onSelect(row, event.shiftKey, true); }} /></TableCell>
      {columns.map((column, columnIndex) => {
        const value = row.getValue<PropertyCellValue>(column.id);
        const cellProps = { title: value === null ? undefined : String(value), 'aria-colindex': columnIndex + 2,
          onClick: () => onCellFocus(row.id, column.id), onContextMenu: (event: React.MouseEvent) => onCellMenu(row.id, column.id, event) };
        return column.render ? <TableCell key={column.id} {...cellProps}>{column.render(row.original)}</TableCell> : <td key={column.id} {...cellProps}>{value}</td>;
      })}
    </TableRow>;
  }), []);
  const copy = async (copyRows: readonly Row<typeof features, T>[], ids: readonly string[], header: boolean) => {
    setCopyTarget(null); setCopyError(''); setCopied(false);
    const chosen = ids.flatMap(id => { const column = columnMap.get(id); return column ? [column] : []; });
    const lines = copyRows.map(row => chosen.map(column => tsvCell(column.value(row.original))).join('	'));
    if (header) lines.unshift(chosen.map(column => tsvCell(column.copyHeader)).join('	'));
    try { await navigator.clipboard.writeText(lines.join('\n')); setCopied(true); }
    catch (cause) { setCopyError(errorDisplayMessage(cause)); }
  };
  const copyColumnIds = visibleColumns.map(column => column.id);
  const targetRow = copyTarget ? table.getRowModel().rowsById[copyTarget.rowId] : undefined;
  return <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}
    onKeyDown={event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && !(event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]'))) {
        event.preventDefault(); event.stopPropagation();
        const cell = focusedCell.current, row = cell ? table.getRowModel().rowsById[cell.rowId] : undefined;
        if (selected.length) void copy(selected, copyColumnIds, true);
        else if (cell && row) void copy([row], [cell.columnId], false);
      }
    }}>
    <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap" sx={{ p: 1 }}>
      {toolbar}
      <TextField size="small" placeholder={t('ove:table.searchPlaceholder')} inputProps={{ 'aria-label': t('ove:table.searchPlaceholder') }} value={query} onChange={event => setQuery(event.target.value)} sx={{ flex: '1 1 180px' }} />
      <Tooltip title={t('ove:table.filter')}><IconButton aria-label={t('ove:table.filter')} aria-pressed={showFilters} onClick={() => setShowFilters(value => !value)}><FilterList /></IconButton></Tooltip>
      <Tooltip title={t('ove:table.tableDisplayOptions')}><IconButton aria-label={t('ove:table.tableDisplayOptions')} onClick={event => setDisplayAnchor(event.currentTarget)}><ViewColumn /></IconButton></Tooltip>
      <Tooltip title={t('ove:table.copyRows')}><span><IconButton aria-label={t('ove:table.copyRows')} disabled={!selected.length} onClick={() => void copy(selected, copyColumnIds, true)}><ContentCopy /></IconButton></span></Tooltip>
      {selectionActions?.(selected.map(row => row.original))}
      <Typography variant="caption" role="status">{t('ui:propertyTable.count', { shown: rows.length, total: records.length, selected: selected.length })}</Typography>
      {copied && <Typography variant="caption" role="status">{t('ui:propertyTable.copied')}</Typography>}
    </Stack>
    {copyError && <Alert severity="error" onClose={() => setCopyError('')}>{copyError}</Alert>}
    {showFilters && <Box sx={{ p: 1, maxHeight: 240, overflowY: 'auto', borderBottom: 1, borderColor: 'divider' }}>
      {columns.map(column => {
        const filter = filters[column.id] ?? initialFilter(column.numeric);
        const operators = column.numeric ? numberOperators : textOperators;
        return <Stack key={column.id} direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
          <Typography variant="body2" sx={{ width: 120, flexShrink: 0 }}>{column.label}</Typography>
          <TextField select SelectProps={{ native: true }} size="small" label={t('ui:propertyTable.filterOperator', { column: column.label })} value={filter.operator}
            onChange={event => { const operator = operators.find(item => item === event.target.value); if (operator) setFilter(column.id, { operator }, column.numeric); }}>
            {operators.map(operator => <option key={operator} value={operator}>{t('ui:propertyTable.operators.' + operator)}</option>)}
          </TextField>
          {!['empty', 'notEmpty'].includes(filter.operator) && <TextField size="small" label={t('ui:propertyTable.filterValue', { column: column.label })} value={filter.value}
            onChange={event => setFilter(column.id, { value: event.target.value }, column.numeric)} />}
          {filter.operator === 'between' && <TextField size="small" label={t('ui:propertyTable.filterUpper', { column: column.label })} value={filter.upper}
            onChange={event => setFilter(column.id, { upper: event.target.value }, column.numeric)} />}
        </Stack>;
      })}
      <Button onClick={() => setFilters({})}>{t('ove:table.clear')}</Button>
    </Box>}
    <DataTable fill containerRef={scroll} stickyHeader aria-label={label} aria-rowcount={rows.length + 1} sx={{ tableLayout: 'fixed', width: table.getTotalSize() + 42, minWidth: '100%', '& td': { typography: 'body1', borderBottom: 1, borderColor: 'divider', verticalAlign: 'inherit', textAlign: 'left' }, '& th, & td': { px: 1 }, '& tbody tr[aria-rowindex] td': { py: 0, height: density, maxHeight: density, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }}>
      <TableHead><TableRow>
        <TableCell padding="checkbox" sx={{ width: 42 }}><Checkbox size="small" checked={table.getIsAllRowsSelected()} indeterminate={table.getIsSomeRowsSelected()}
          inputProps={{ 'aria-label': t('ui:propertyTable.selectAll') }} onChange={table.getToggleAllRowsSelectedHandler()} /></TableCell>
        {table.getFlatHeaders().map(header => { const column = header.column; return <TableCell key={column.id} sx={{ position: 'sticky', width: column.getSize() }} sortDirection={column.getIsSorted() || false}>
          <TableSortLabel active={!!column.getIsSorted()} direction={column.getIsSorted() || 'asc'} onClick={column.getToggleSortingHandler()}>{columnMap.get(column.id)?.label}
            {sorting.length > 1 && column.getIsSorted() && <Typography component="span" variant="caption" sx={{ ml: .5 }}>{column.getSortIndex() + 1}</Typography>}
          </TableSortLabel>
          <Box role="separator" aria-orientation="vertical" aria-valuemin={70} aria-valuenow={column.getSize()} aria-label={t('ui:propertyTable.resize', { column: columnMap.get(column.id)?.label })} tabIndex={0}
            onMouseDown={event => { if (event.button !== 0) return; cursor.lock(event.currentTarget, 'col-resize'); header.getResizeHandler()(event); }}
            onTouchStart={header.getResizeHandler()}
            onKeyDown={event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); table.setColumnSizing(current => ({ ...current, [column.id]: Math.max(70, column.getSize() + (event.key === 'ArrowRight' ? 10 : -10)) })); } }}
            sx={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 6, cursor: 'col-resize', touchAction: 'none', '&:hover, &:focus-visible': { bgcolor: 'primary.light' } }} />
        </TableCell>; })}
      </TableRow></TableHead>
      <VirtualBody rows={rows} scroll={scroll} density={density} activeId={activeId} emptyLabel={records.length ? t('ove:table.noRowsFound') : t('ove:table.noData')} columns={rowColumns} rowLabel={rowLabel} RowComponent={RecordRow}
        onSelect={selectRow} onEdit={onEdit} onCellFocus={focusCell} onCellMenu={openCellMenu} />
    </DataTable>
    <Menu open={!!displayAnchor} anchorEl={displayAnchor} onClose={() => setDisplayAnchor(null)}>
      {table.getAllLeafColumns().map(column => <MenuItem key={column.id}><FormControlLabel label={columnMap.get(column.id)?.label} control={<Checkbox checked={column.getIsVisible()} onChange={column.getToggleVisibilityHandler()} />} /></MenuItem>)}
      <MenuItem><TextField select SelectProps={{ native: true }} size="small" label={t('ove:table.displayDensity')} value={density} onChange={event => setDensity(Number(event.target.value))}>
        <option value={32}>{t('ove:table.compact')}</option><option value={40}>{t('ove:table.normal')}</option><option value={48}>{t('ove:table.comfortable')}</option>
      </TextField></MenuItem>
      <MenuItem onClick={() => { table.resetColumnVisibility(); table.resetColumnSizing(); }}>{t('ove:table.resetColumnVisibilities')}</MenuItem>
    </Menu>
    <Menu open={!!copyTarget} anchorReference="anchorPosition" anchorPosition={copyTarget ? { top: copyTarget.y, left: copyTarget.x } : undefined} onClose={() => setCopyTarget(null)}>
      <MenuItem disabled={!targetRow} onClick={() => { if (targetRow && copyTarget) void copy([targetRow], [copyTarget.columnId], false); }}>{t('ove:table.copyCell')}</MenuItem>
      <MenuItem onClick={() => { if (copyTarget) void copy(rows, [copyTarget.columnId], true); }}>{t('ove:table.copyColumn')}</MenuItem>
      <MenuItem disabled={!selected.length} onClick={() => { if (copyTarget) void copy(selected, [copyTarget.columnId], true); }}>{t('ove:table.copyColumnSelected')}</MenuItem>
      <MenuItem disabled={!targetRow} onClick={() => { if (targetRow) void copy([targetRow], copyColumnIds, true); }}>{t('ove:table.copyRow')}</MenuItem>
      <MenuItem disabled={!selected.length} onClick={() => void copy(selected, copyColumnIds, true)}>{t('ove:table.copyRows')}</MenuItem>
      <MenuItem onClick={() => void copy(rows, copyColumnIds, true)}>{t('ove:table.copyTable')}</MenuItem>
    </Menu>
  </Box>;
}
