import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Checkbox } from './Checkbox';

export interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T, any>[];
  getRowId?: (row: T, index: number) => string;
  onRowClick?: (row: T, index: number) => void;
  rowClassName?: (row: T) => string | undefined;
  selectedIds?: Set<string>;
  onSelectedIdsChange?: (next: Set<string>) => void;
  empty?: ReactNode;
  maxHeight?: number | string;
  estimateRowHeight?: number;
  className?: string;
  initialSorting?: SortingState;
  ariaLabel?: string;
}

const SELECT_COLUMN_ID = '__select';

/**
 * Dense, sortable, virtualized table (TanStack Table + Virtual). Rows use a
 * fixed height for smooth scrolling; cell content is truncated.
 */
export function DataTable<T>({
  data,
  columns,
  getRowId,
  onRowClick,
  rowClassName,
  selectedIds,
  onSelectedIdsChange,
  empty,
  maxHeight = '560px',
  estimateRowHeight = 44,
  className,
  initialSorting,
  ariaLabel,
}: DataTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting ?? []);
  const [internalSelection, setInternalSelection] = useState<RowSelectionState>({});
  const selectionEnabled = Boolean(onSelectedIdsChange);

  const rowSelection = useMemo<RowSelectionState>(
    () => (selectedIds ? Object.fromEntries([...selectedIds].map((id) => [id, true])) : internalSelection),
    [selectedIds, internalSelection],
  );

  const allColumns = useMemo<ColumnDef<T, any>[]>(() => {
    if (!selectionEnabled) return columns;
    const selectColumn: ColumnDef<T, any> = {
      id: SELECT_COLUMN_ID,
      size: 36,
      enableSorting: false,
      header: ({ table }) => {
        const state = table.getIsAllRowsSelected() ? true : table.getIsSomeRowsSelected() ? 'indeterminate' : false;
        return (
          <Checkbox
            aria-label="Select all rows"
            checked={state}
            onCheckedChange={(value) => table.toggleAllRowsSelected(value === true)}
          />
        );
      },
      cell: ({ row }) => (
        <Checkbox
          aria-label={`Select row ${row.id}`}
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(value === true)}
          onClick={(event) => event.stopPropagation()}
        />
      ),
    };
    return [selectColumn, ...columns];
  }, [columns, selectionEnabled]);

  const table = useReactTable<T>({
    data,
    columns: allColumns,
    state: { sorting, rowSelection },
    onSortingChange: setSorting,
    onRowSelectionChange: (updater) => {
      const next = typeof updater === 'function' ? updater(rowSelection) : updater;
      setInternalSelection(next);
      onSelectedIdsChange?.(new Set(Object.keys(next).filter((key) => next[key])));
    },
    getRowId: (row, index) => (getRowId ? getRowId(row, index) : String(index)),
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    enableRowSelection: selectionEnabled,
    enableSortingRemoval: true,
  });

  const rows = table.getRowModel().rows;
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer<HTMLDivElement, HTMLTableRowElement>({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimateRowHeight,
    overscan: 8,
  });
  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();
  const paddingTop = virtualItems.length ? virtualItems[0].start : 0;
  const paddingBottom = virtualItems.length ? totalSize - virtualItems[virtualItems.length - 1]!.end : 0;
  const colCount = table.getAllLeafColumns().length;
  const headerGroups = table.getHeaderGroups();

  return (
    <div
      ref={scrollRef}
      className={cn('overflow-auto rounded-xl border border-line bg-surface', className)}
      style={{ maxHeight }}
    >
      <table className="w-full border-separate border-spacing-0 text-left text-[12.5px]" aria-label={ariaLabel}>
        <thead className="sticky top-0 z-10">
          {headerGroups.map((headerGroup) => (
            <tr key={headerGroup.id}>
              {headerGroup.headers.map((header) => {
                const canSort = header.column.getCanSort() && header.column.id !== SELECT_COLUMN_ID;
                const sort = header.column.getIsSorted();
                const width = header.column.id === SELECT_COLUMN_ID ? 40 : header.column.columnDef.size;
                return (
                  <th
                    key={header.id}
                    scope="col"
                    style={width ? { width, minWidth: width } : undefined}
                    className={cn(
                      'whitespace-nowrap border-b border-line bg-surface-2 px-3 py-2 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-fg-3',
                      header.column.id === SELECT_COLUMN_ID && 'px-3',
                    )}
                  >
                    {canSort ? (
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className="-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 uppercase tracking-[0.06em] transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        title="Toggle sort"
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {sort === 'asc' ? (
                          <ArrowUp className="h-3 w-3" />
                        ) : sort === 'desc' ? (
                          <ArrowDown className="h-3 w-3" />
                        ) : (
                          <ChevronsUpDown className="h-3 w-3 opacity-45" />
                        )}
                      </button>
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={colCount || 1} className="px-4 py-12 text-center text-xs text-fg-3">
                {empty ?? 'No rows to show.'}
              </td>
            </tr>
          ) : (
            <>
              {paddingTop > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={colCount} style={{ height: paddingTop, padding: 0, border: 0 }} />
                </tr>
              )}
              {virtualItems.map((virtualRow) => {
                const row = rows[virtualRow.index];
                if (!row) return null;
                return (
                  <tr
                    key={row.id}
                    data-index={virtualRow.index}
                    style={{ height: virtualRow.size }}
                    onClick={onRowClick ? () => onRowClick(row.original, row.index) : undefined}
                    aria-selected={selectionEnabled ? row.getIsSelected() : undefined}
                    className={cn(
                      'transition-colors hover:bg-surface-2/80',
                      onRowClick && 'cursor-pointer',
                      row.getIsSelected() && 'bg-accent-soft/50 hover:bg-accent-soft/70',
                      rowClassName?.(row.original),
                    )}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td
                        key={cell.id}
                        style={{ height: virtualRow.size }}
                        className="overflow-hidden border-b border-line px-3 align-middle text-fg-2"
                      >
                        {cell.column.id === SELECT_COLUMN_ID ? (
                          flexRender(cell.column.columnDef.cell, cell.getContext())
                        ) : (
                          <div className="truncate">{flexRender(cell.column.columnDef.cell, cell.getContext())}</div>
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
              {paddingBottom > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={colCount} style={{ height: paddingBottom, padding: 0, border: 0 }} />
                </tr>
              )}
            </>
          )}
        </tbody>
      </table>
    </div>
  );
}
