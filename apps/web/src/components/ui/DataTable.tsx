/**
 * Props:
 * | Prop        | Type                             | Default | Description                             |
 * |-------------|----------------------------------|---------|-----------------------------------------|
 * | data        | TData[]                          | -       | Page rows from server                   |
 * | columns     | ColumnDef<TData, any>[]          | -       | TanStack Table column definitions       |
 * | page        | number                           | 1       | 1-based current page                    |
 * | pageSize    | number                           | 25      | Rows per page                           |
 * | total       | number                           | -       | Total matching rows on server           |
 * | onPageChange| (page: number) => void           | -       | Server pagination callback              |
 * | totals      | Record<string, string \| number> | -       | Optional summary row keyed by column id |
 * | bulkActions | ReactNode                        | -       | Actions rendered when rows are selected |
 * | loading     | boolean                          | false   | Shows TableSkeleton                     |
 * | emptyState  | ReactNode                        | -       | Rendered when data.length === 0         |
 */
import { useState, type ReactNode } from 'react';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type VisibilityState,
} from '@tanstack/react-table';
import { cn } from '../../lib/cn';
import { Button } from './Button';
import { Icon } from './Icon';
import { TableSkeleton } from './Skeletons';

export interface DataTableProps<TData> {
  data: TData[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<TData, any>[];
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  totals?: Record<string, ReactNode>;
  enableSelection?: boolean;
  bulkActions?: (selectedRows: TData[], clearSelection: () => void) => ReactNode;
  loading?: boolean;
  emptyState?: ReactNode;
  className?: string;
}

export function DataTable<TData>({
  data,
  columns,
  page,
  pageSize,
  total,
  onPageChange,
  totals,
  enableSelection = false,
  bulkActions,
  loading = false,
  emptyState,
  className,
}: DataTableProps<TData>) {
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [chooserOpen, setChooserOpen] = useState(false);

  const selectionCol: ColumnDef<TData, unknown> = {
    id: '_select',
    header: ({ table }) => (
      <input
        type="checkbox"
        aria-label="Select all rows"
        checked={table.getIsAllRowsSelected()}
        onChange={table.getToggleAllRowsSelectedHandler()}
        className="rounded-sm border-outline-variant text-primary focus:ring-primary"
      />
    ),
    cell: ({ row }) => (
      <input
        type="checkbox"
        aria-label="Select row"
        checked={row.getIsSelected()}
        onChange={row.getToggleSelectedHandler()}
        className="rounded-sm border-outline-variant text-primary focus:ring-primary"
      />
    ),
  };

  const table = useReactTable({
    data,
    columns: enableSelection ? [selectionCol, ...columns] : columns,
    state: { rowSelection, columnVisibility },
    onRowSelectionChange: setRowSelection,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  });

  if (loading) {
    return <TableSkeleton rows={5} columns={Math.min(6, columns.length)} className={className} />;
  }

  if (data.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }

  const selectedRows = table.getSelectedRowModel().rows.map((r) => r.original);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div
      className={cn(
        'bg-surface border border-outline-variant rounded shadow-card overflow-hidden flex flex-col',
        className,
      )}
    >
      {/* Toolbar: Bulk selection bar or Column Chooser */}
      <div className="px-gutter-lg py-gutter-sm bg-surface-low border-b border-outline-variant flex items-center justify-between gap-gutter-md min-h-[40px]">
        {selectedRows.length > 0 && bulkActions ? (
          <div className="flex items-center gap-gutter-md">
            <span className="font-label text-label-md text-primary tabular-nums">
              {selectedRows.length} selected
            </span>
            {bulkActions(selectedRows, () => setRowSelection({}))}
          </div>
        ) : (
          <span className="font-body text-body-sm text-surface-variant tabular-nums">
            Showing {data.length} of {total}
          </span>
        )}

        <div className="relative">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setChooserOpen((v) => !v)}
            leftIcon={<Icon name="view_column" className="text-body-md" />}
          >
            Columns
          </Button>
          {chooserOpen && (
            <div className="absolute end-0 mt-1 w-48 bg-surface border border-outline-variant rounded-md shadow-popover p-gutter-sm z-30 flex flex-col gap-1">
              {table
                .getAllLeafColumns()
                .filter((col) => col.id !== '_select' && col.getCanHide())
                .map((col) => (
                  <label
                    key={col.id}
                    className="flex items-center gap-2 px-2 py-1 rounded-sm hover:bg-surface-container cursor-pointer font-body text-body-sm text-surface-on-surface"
                  >
                    <input
                      type="checkbox"
                      checked={col.getIsVisible()}
                      onChange={col.getToggleVisibilityHandler()}
                      className="rounded-sm border-outline-variant text-primary focus:ring-primary"
                    />
                    <span className="truncate">
                      {typeof col.columnDef.header === 'string' ? col.columnDef.header : col.id}
                    </span>
                  </label>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Table Scroll Container */}
      <div className="overflow-x-auto max-h-[540px]">
        <table className="w-full border-collapse text-start">
          <thead className="sticky top-0 z-10 bg-surface-low border-b border-outline-variant">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((header) => {
                  const meta = header.column.columnDef.meta as { align?: 'end' } | undefined;
                  return (
                    <th
                      key={header.id}
                      className={cn(
                        'h-9 px-gutter-md font-label text-label-sm text-surface-variant whitespace-nowrap',
                        meta?.align === 'end' ? 'text-end' : 'text-start',
                      )}
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                className="h-9 hover:bg-surface-low/70 transition-colors duration-state"
              >
                {row.getVisibleCells().map((cell) => {
                  const meta = cell.column.columnDef.meta as { align?: 'end' } | undefined;
                  return (
                    <td
                      key={cell.id}
                      className={cn(
                        'h-9 px-gutter-md font-body text-body-sm text-surface-on-surface whitespace-nowrap',
                        meta?.align === 'end' && 'text-end tabular-nums',
                      )}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          {totals && (
            <tfoot className="bg-surface-low border-t border-outline-variant font-label text-label-md">
              <tr className="h-9">
                {table.getVisibleLeafColumns().map((col) => {
                  const meta = col.columnDef.meta as { align?: 'end' } | undefined;
                  return (
                    <td
                      key={col.id}
                      className={cn(
                        'px-gutter-md text-surface-on-surface whitespace-nowrap',
                        meta?.align === 'end' ? 'text-end tabular-nums' : 'text-start',
                      )}
                    >
                      {totals[col.id] ?? ''}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Server-side Pagination */}
      <footer className="px-gutter-lg py-gutter-sm bg-surface-low border-t border-outline-variant flex items-center justify-between gap-gutter-md">
        <span className="font-body text-body-sm text-surface-variant tabular-nums">
          Page {page} of {totalPages}
        </span>
        <div className="flex items-center gap-gutter-xs">
          <Button
            size="sm"
            variant="secondary"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            Previous
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            Next
          </Button>
        </div>
      </footer>
    </div>
  );
}
