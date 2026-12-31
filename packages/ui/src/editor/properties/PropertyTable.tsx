import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, IconButton, Divider, MenuItem, Popover, Stack, TableBody, TableCell, TableHead, TableRow, TableSortLabel, TextField, Tooltip, Typography } from '@mui/material';
import ContentCopy from '@mui/icons-material/ContentCopy';
import FilterList from '@mui/icons-material/FilterList';
import ViewColumn from '@mui/icons-material/ViewColumn';
import { columnFilteringFeature, columnResizingFeature, columnSizingFeature, columnVisibilityFeature, createFilteredRowModel, createSortedRowModel, globalFilteringFeature, rowSelectionFeature, rowSortingFeature, sortFn_alphanumeric, sortFn_basic, tableFeatures, useTable, type ColumnDef, type Row, type RowSelectionState, type SortingState, type ColumnVisibilityState } from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { tsvCell } from '../tsvCell';
import { ContextMenuSurface } from '../ContextMenuSurface';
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
  selectionSummary?: (record: T | undefined) => string;
  recordMenu?: (record: T, close: () => void, reportError: (message: string) => void) => React.ReactNode;
  selectionActions?: (records: readonly T[]) => React.ReactNode;
  initialSorting?: SortingState;
  initialSelection?: RowSelectionState;
  checks?: PropertyTableChecks;
  readingState?: PropertyTableReadingState;
}
export interface PropertyTableChecks { selection?: RowSelectionState }
/** In-memory reading state outlives the current visit, unlike actionable checks. */
export interface PropertyTableReadingState {
  query?: string;
  sorting?: SortingState;
  filters?: Record<string, PropertyColumnFilter>;
  showFilters?: boolean;
  scrollTop?: number;
  scrollLeft?: number;
  viewportWidth?: number;
}
const features = tableFeatures({ columnFilteringFeature, columnResizingFeature, columnSizingFeature, columnVisibilityFeature, globalFilteringFeature, rowSelectionFeature, rowSortingFeature, filteredRowModel: createFilteredRowModel(), sortedRowModel: createSortedRowModel(), sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic } });
interface VirtualRowProps<T extends object> {
  row: Row<typeof features, T>; index: number; selected: boolean; active: boolean;
  columns: readonly PropertyTableColumn<T>[]; label: string;
  onSelect: (row: Row<typeof features, T>, range: boolean, toggle: boolean) => void;
  onEdit?: (record: T) => void;
  onCellFocus: (rowId: string, columnId: string) => void;
  onCellMenu: (row: Row<typeof features, T>, columnId: string | null, event: React.MouseEvent) => void;
}
interface VirtualBodyProps<T extends object> {
  rows: readonly Row<typeof features, T>[]; scroll: React.RefObject<HTMLDivElement>; density: number; initialOffset?: number; activeId?: string | null; emptyLabel: string;
  columns: readonly PropertyTableColumn<T>[]; rowLabel: (record: T) => string;
  RowComponent: React.ComponentType<VirtualRowProps<T>>;
  onSelect: VirtualRowProps<T>['onSelect']; onEdit: VirtualRowProps<T>['onEdit'];
  onCellFocus: VirtualRowProps<T>['onCellFocus']; onCellMenu: VirtualRowProps<T>['onCellMenu'];
}
function VirtualBody<T extends object>({ rows, scroll, density, initialOffset, activeId, emptyLabel, columns, rowLabel, RowComponent, onSelect, onEdit, onCellFocus, onCellMenu }: VirtualBodyProps<T>) {
  const { t } = useTranslation();
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => scroll.current, estimateSize: () => density, overscan: 8, initialOffset });
  useEffect(() => { virtual.measure(); }, [density, virtual]);
  const items = virtual.getVirtualItems(), first = items[0], last = items.at(-1);
  const spacer = (height: number, key: string) => height > 0 ? <TableRow key={key} aria-hidden><TableCell colSpan={columns.length + 1} sx={{ p: 0, border: 0, height }} /></TableRow> : null;
  return <TableBody>
    {spacer(first?.start ?? 0, 'before')}
    {items.map(item => { const row = rows[item.index]; return row ? <RowComponent key={row.id} row={row} index={item.index} selected={row.getIsSelected()} active={row.id === activeId} columns={columns}
      label={t('ui:propertyTable.selectRow', { name: rowLabel(row.original) })} onSelect={onSelect} onEdit={onEdit} onCellFocus={onCellFocus} onCellMenu={onCellMenu} /> : null; })}
    {spacer(virtual.getTotalSize() - (last?.end ?? 0), 'after')}
    {!rows.length && <TableRow><TableCell colSpan={columns.length + 1}>{emptyLabel}</TableCell></TableRow>}
  </TableBody>;
}
type CopyTarget<T> = { rowId: string; record: T; columnId: string | null; left: number; top: number };
const textOperators: readonly ColumnFilterOperator[] = ['contains', 'notContains', 'startsWith', 'endsWith', 'equal', 'notEqual', 'empty', 'notEmpty', 'inList', 'notInList'];
const numberOperators: readonly ColumnFilterOperator[] = ['equal', 'notEqual', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notEmpty', 'inList', 'notInList'];
const initialFilter = (numeric?: boolean): PropertyColumnFilter => ({ operator: numeric ? 'equal' : 'contains', value: '', upper: '' });
const isActiveFilter = (filter: PropertyColumnFilter) => filter.operator === 'empty' || filter.operator === 'notEmpty' || (filter.value !== '' && (filter.operator !== 'between' || filter.upper !== ''));
/** One local table state and row model; no biological analysis or document writes. */
export default function PropertyTable<T extends object>({ label, records, columns, getRowId, rowLabel, onActivate, onEdit, activeId, toolbar, selectionSummary, selectionActions, recordMenu, initialSorting = [], initialSelection = {}, checks, readingState }: PropertyTableProps<T>) {
  const { t } = useTranslation();
  const cursor = useDragCursor();
  const [query, setQuery] = useState(readingState?.query ?? '');
  const [sorting, setSorting] = useState<SortingState>(readingState?.sorting ?? initialSorting);
  const [selection, setSelection] = useState<RowSelectionState>(checks?.selection ?? initialSelection);
  useLayoutEffect(() => { if (checks) checks.selection = selection; }, [checks, selection]);
  const [visibility, setVisibility] = useState<ColumnVisibilityState>({});
  const [filters, setFilters] = useState<Record<string, PropertyColumnFilter>>(readingState?.filters ?? {});
  const [showFilters, setShowFilters] = useState(readingState?.showFilters ?? false);
  const [density, setDensity] = useState(32);
  const [displayAnchor, setDisplayAnchor] = useState<HTMLElement | null>(null);
  const [copyTarget, setCopyTarget] = useState<CopyTarget<T> | null>(null);
  const [copyError, setCopyError] = useState('');
  const [copied, setCopied] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const [initialOffset] = useState(readingState?.scrollTop ?? 0);
  useLayoutEffect(() => {
    const element = scroll.current;
    if (!element || !readingState) return;
    element.scrollTop = readingState.scrollTop ?? 0;
    element.scrollLeft = readingState.viewportWidth === element.clientWidth ? readingState.scrollLeft ?? 0 : 0;
  }, [readingState]);
  useLayoutEffect(() => {
    if (readingState) Object.assign(readingState, { query, sorting, filters, showFilters });
  }, [readingState, query, sorting, filters, showFilters]);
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
  // TanStack keys filtered rows on globalFilter, not on column visibility. With no
  // searchable columns it skips filtering, so reject hidden cells in the predicate.
  const globalFilter = useMemo(() => query ? { terms, visibility } : undefined, [query, terms, visibility]);
  const table = useTable<typeof features, T>({
    features,
    data: inputs.data, columns: inputs.columns, getRowId, state: { sorting, rowSelection: selection, columnVisibility: visibility, globalFilter, columnFilters },
    onSortingChange: setSorting, onRowSelectionChange: setSelection, onColumnVisibilityChange: setVisibility,
    getColumnCanGlobalFilter: () => true,
    globalFilterFn: (row, id, search: NonNullable<typeof globalFilter>) => search.visibility[id] !== false && matchesPropertySearch(row.getValue<PropertyCellValue>(id), search.terms),
    columnResizeMode: 'onChange', enableMultiSort: true,
  });
  // Materialize the table's own display accessor cache when its inputs change, not on the first keystroke.
  useMemo(() => { const coreRows = table.getCoreRowModel().rows; for (let index = 0; index < inputs.data.length; index++) for (const column of columns) coreRows[index].getValue(column.id); }, [table, inputs, columns]);
  const rowColumns = useMemo(() => columns.filter(column => visibility[column.id] !== false), [columns, visibility]);
  const rows = table.getRowModel().rows;
  const selected = useMemo(() => rows.filter(row => selection[row.id]), [rows, selection]);
  // Narrowing the result set must not leave latent checks for a later bulk action.
  useLayoutEffect(() => {
    if (selected.length !== Object.keys(selection).length) {
      setSelection(Object.fromEntries(selected.map(row => [row.id, true])));
    }
    if (selectionAnchor.current && !rows.some(row => row.id === selectionAnchor.current)) selectionAnchor.current = null;
  }, [rows, selected, selection]);
  const summary = selectionSummary?.(selected.length === 1 ? selected[0].original : undefined);
  const allChecked = rows.length > 0 && selected.length === rows.length;
  const partiallyChecked = selected.length > 0 && !allChecked;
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
  const closeMenu = useCallback(() => setCopyTarget(null), []);
  const openCellMenu = useCallback<VirtualRowProps<T>['onCellMenu']>((row, columnId, event) => {
    if (event.shiftKey) return;
    event.preventDefault(); event.stopPropagation();
    setCopyError(''); setCopied(false);
    setCopyTarget({ rowId: row.id, record: row.original, columnId, left: event.clientX, top: event.clientY });
  }, []);
  const RecordRow = useMemo(() => React.memo(function RecordRow({ row, index, selected, active, columns, label, onSelect, onEdit, onCellFocus, onCellMenu }: VirtualRowProps<T>) {
    return <TableRow hover tabIndex={0} aria-rowindex={index + 2} aria-selected={selected} selected={selected || active} sx={{ cursor: 'pointer' }}
      onContextMenu={event => onCellMenu(row, null, event)}
      onClick={event => onSelect(row, event.shiftKey, event.ctrlKey || event.metaKey)} onDoubleClick={() => onEdit?.(row.original)}
      onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onSelect(row, event.shiftKey, event.ctrlKey || event.metaKey); } }}>
      <TableCell padding="none" align="center"><Checkbox size="small" sx={{ p: 0.5 }} checked={selected} inputProps={{ 'aria-label': label }}
        onClick={event => { event.stopPropagation(); onSelect(row, event.shiftKey, true); }} /></TableCell>
      {columns.map((column, columnIndex) => {
        const value = row.getValue<PropertyCellValue>(column.id);
        const cellProps = { title: value === null ? undefined : String(value), 'aria-colindex': columnIndex + 2,
          onClick: () => onCellFocus(row.id, column.id), onContextMenu: (event: React.MouseEvent) => onCellMenu(row, column.id, event) };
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
  const columnId = copyTarget?.columnId;
  return <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}
    onScrollCapture={event => {
      const element = scroll.current;
      if (readingState && element && event.target === element) {
        readingState.scrollTop = element.scrollTop;
        readingState.scrollLeft = element.scrollLeft;
        readingState.viewportWidth = element.clientWidth;
      }
    }}
    onKeyDown={event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && !(event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]'))) {
        event.preventDefault(); event.stopPropagation();
        const cell = focusedCell.current, row = cell ? table.getRowModel().rowsById[cell.rowId] : undefined;
        if (selected.length) void copy(selected, copyColumnIds, true);
        else if (cell && row) void copy([row], [cell.columnId], false);
      }
    }}>
    <Stack direction="row" alignItems="center" flexWrap="wrap" sx={{ p: 'var(--property-toolbar-padding, 8px)', gap: 'var(--property-toolbar-gap, 8px)' }}>
      {toolbar}
      <TextField size="small" placeholder={t('ove:table.searchPlaceholder')} inputProps={{ 'aria-label': t('ove:table.searchPlaceholder') }} value={query} onChange={event => setQuery(event.target.value)} sx={{ flex: '1 1 180px' }} />
      <Stack direction="row" alignItems="center" sx={{ flexWrap: 'wrap', maxWidth: '100%' }}>
      <Tooltip title={t('ove:table.filter')}><IconButton aria-label={t('ove:table.filter')} aria-pressed={showFilters} onClick={() => setShowFilters(value => !value)}><FilterList /></IconButton></Tooltip>
      <Tooltip title={t('ove:table.tableDisplayOptions')}><IconButton aria-label={t('ove:table.tableDisplayOptions')} aria-haspopup="dialog" aria-expanded={!!displayAnchor} onClick={event => setDisplayAnchor(event.currentTarget)}><ViewColumn /></IconButton></Tooltip>
      <Tooltip title={t('ove:table.copyRows')}><span><IconButton aria-label={t('ove:table.copyRows')} disabled={!selected.length} onClick={() => void copy(selected, copyColumnIds, true)}><ContentCopy /></IconButton></span></Tooltip>
      {selectionActions?.(selected.map(row => row.original))}
      </Stack>
      <Typography variant="caption" role="status">{t('ui:propertyTable.count', { label, shown: rows.length, total: records.length, selected: selected.length })}</Typography>
      {copied && <Typography variant="caption" role="status">{t('ui:propertyTable.copied')}</Typography>}
    </Stack>
    {summary && <Typography variant="caption" noWrap role="status" title={summary} sx={{ px: 1, flexShrink: 0 }}>{summary}</Typography>}
    {copyError && <Alert severity="error" onClose={() => setCopyError('')}>{copyError}</Alert>}
    {showFilters && <Box sx={{ p: 1, maxHeight: "min(240px, 42%)", flexShrink: 0, overflowY: 'auto', borderBottom: 1, borderColor: 'divider' }}>
      {columns.map(column => {
        const filter = filters[column.id] ?? initialFilter(column.numeric);
        const operators = column.numeric ? numberOperators : textOperators;
        return <Stack key={column.id} direction="row" gap={1} flexWrap="wrap" alignItems="last baseline" sx={{ mb: 1 }}>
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
    <DataTable fill containerRef={scroll} stickyHeader aria-label={label} aria-rowcount={rows.length + 1} sx={{ tableLayout: 'fixed', width: '100%', minWidth: table.getTotalSize() + 34, '& td': { typography: 'body1', borderBottom: 1, borderColor: 'divider', verticalAlign: 'inherit' }, '& th:first-of-type, & tr[aria-rowindex] td:first-of-type': { px: 0, position: 'sticky', left: 0 }, '& th:first-of-type': { zIndex: 3 }, '& tr[aria-rowindex] td:first-of-type': { bgcolor: 'background.paper', zIndex: 1 }, '& th:not(:first-of-type), & td:not(:first-of-type)': { px: .5, textAlign: 'left', textOverflow: 'ellipsis' }, '& tbody tr[aria-rowindex] td': { py: 0, height: density, maxHeight: density, whiteSpace: 'nowrap', overflow: 'hidden' } }}>
      <TableHead><TableRow>
        <TableCell padding="none" align="center" sx={{ width: 34 }}><Checkbox size="small" sx={{ p: 0.5 }} disabled={!rows.length} checked={allChecked} indeterminate={partiallyChecked}
          inputProps={{ 'aria-label': t('ui:propertyTable.selectAll'), 'aria-checked': partiallyChecked ? 'mixed' : allChecked }}
          onChange={(_, checked) => {
            selectionAnchor.current = null;
            setSelection(checked ? Object.fromEntries(rows.map(row => [row.id, true])) : {});
          }} /></TableCell>
        {table.getFlatHeaders().map(header => { const column = header.column; return <TableCell key={column.id} sx={{ position: 'sticky', width: column.getSize() }} sortDirection={column.getIsSorted() || false}>
          <TableSortLabel hideSortIcon sx={{ fontSize: 13, overflowWrap: 'anywhere', '& .MuiTableSortLabel-icon': { mx: 0, width: 14 } }} active={!!column.getIsSorted()} direction={column.getIsSorted() || 'asc'} onClick={column.getToggleSortingHandler()}>{columnMap.get(column.id)?.label}
            {sorting.length > 1 && column.getIsSorted() && <Typography component="span" variant="caption" sx={{ ml: .5 }}>{column.getSortIndex() + 1}</Typography>}
          </TableSortLabel>
          <Box role="separator" aria-orientation="vertical" aria-valuemin={70} aria-valuenow={column.getSize()} aria-label={t('ui:propertyTable.resize', { column: columnMap.get(column.id)?.label })} tabIndex={0}
            onMouseDown={event => { if (event.button !== 0) return; cursor.lock(event.currentTarget, 'col-resize'); header.getResizeHandler()(event); }}
            onTouchStart={header.getResizeHandler()}
            onKeyDown={event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); table.setColumnSizing(current => ({ ...current, [column.id]: Math.max(70, column.getSize() + (event.key === 'ArrowRight' ? 10 : -10)) })); } }}
            sx={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 6, cursor: 'col-resize', touchAction: 'none', '&:hover, &:focus-visible': { bgcolor: 'primary.light' } }} />
        </TableCell>; })}
      </TableRow></TableHead>
      <VirtualBody rows={rows} scroll={scroll} density={density} initialOffset={initialOffset} activeId={activeId} emptyLabel={records.length ? t('ove:table.noRowsFound') : t('ove:table.noData')} columns={rowColumns} rowLabel={rowLabel} RowComponent={RecordRow}
        onSelect={selectRow} onEdit={onEdit} onCellFocus={focusCell} onCellMenu={openCellMenu} />
    </DataTable>
    <Popover open={!!displayAnchor} anchorEl={displayAnchor} onClose={() => setDisplayAnchor(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{ paper: { role: 'dialog', 'aria-modal': true, 'aria-label': t('ove:table.tableDisplayOptions') } }}>
      <Stack sx={{ px: 2, py: 1 }}>
        {table.getAllLeafColumns().map((column, index) => <FormControlLabel key={column.id} label={columnMap.get(column.id)?.label}
          control={<Checkbox autoFocus={index === 0} checked={column.getIsVisible()} onChange={column.getToggleVisibilityHandler()} />} />)}
        <TextField select SelectProps={{ native: true }} size="small" sx={{ my: 1 }} label={t('ove:table.displayDensity')} value={density} onChange={event => setDensity(Number(event.target.value))}>
          <option value={32}>{t('ove:table.compact')}</option><option value={40}>{t('ove:table.normal')}</option><option value={48}>{t('ove:table.comfortable')}</option>
        </TextField>
        <Button onClick={() => { table.resetColumnVisibility(); table.resetColumnSizing(); }}>{t('ove:table.resetColumnVisibilities')}</Button>
      </Stack>
    </Popover>
    {copyTarget && targetRow && targetRow.original === copyTarget.record && <ContextMenuSurface position={{ top: copyTarget.top, left: copyTarget.left }} onClose={closeMenu}>
      {recordMenu?.(targetRow.original, closeMenu, setCopyError)}
      {recordMenu && <Divider />}
      {columnId && <MenuItem onClick={() => void copy([targetRow], [columnId], false)}>{t('ove:table.copyCell')}</MenuItem>}
      {columnId && <MenuItem onClick={() => void copy(rows, [columnId], true)}>{t('ove:table.copyColumn')}</MenuItem>}
      {columnId && <MenuItem disabled={!selected.length} onClick={() => void copy(selected, [columnId], true)}>{t('ove:table.copyColumnSelected')}</MenuItem>}
      <MenuItem onClick={() => void copy([targetRow], copyColumnIds, true)}>{t('ove:table.copyRow')}</MenuItem>
      <MenuItem disabled={!selected.length} onClick={() => void copy(selected, copyColumnIds, true)}>{t('ove:table.copyRows')}</MenuItem>
      <MenuItem onClick={() => void copy(rows, copyColumnIds, true)}>{t('ove:table.copyTable')}</MenuItem>
    </ContextMenuSurface>}
  </Box>;
}
