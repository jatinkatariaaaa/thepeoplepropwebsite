"use client";

import { useState, type ReactNode } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getPaginationRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  flexRender,
  ColumnDef,
  OnChangeFn,
  PaginationState,
  SortingState,
} from "@tanstack/react-table";
import { Search, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ArrowUpDown } from "lucide-react";

interface AdminTableProps<T> {
  data: T[];
  columns: ColumnDef<T>[];
  searchable?: boolean;
  renderItem?: (item: T) => ReactNode;
  listTitle?: string;
  globalFilter?: string;
  setGlobalFilter?: (value: string) => void;
  pageSize?: number;
  loading?: boolean;
  serverControls?: {
    total: number;
    pagination: PaginationState;
    sorting: SortingState;
    onPaginationChange: OnChangeFn<PaginationState>;
    onSortingChange: OnChangeFn<SortingState>;
  };
}

export function AdminTable<T>({
  data,
  columns,
  searchable = true,
  renderItem,
  listTitle = "List",
  globalFilter,
  setGlobalFilter,
  pageSize = 10,
  loading = false,
  serverControls,
}: AdminTableProps<T>) {
  const [ledger, setLedger] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [internalGlobalFilter, setInternalGlobalFilter] = useState("");

  const activeGlobalFilter = globalFilter !== undefined ? globalFilter : internalGlobalFilter;
  const activeSetGlobalFilter = setGlobalFilter !== undefined ? setGlobalFilter : setInternalGlobalFilter;

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    manualPagination: Boolean(serverControls),
    manualSorting: Boolean(serverControls),
    rowCount: serverControls?.total,
    state: {
      sorting: serverControls?.sorting ?? sorting,
      globalFilter: activeGlobalFilter,
      ...(serverControls && { pagination: serverControls.pagination }),
    },
    onSortingChange: serverControls?.onSortingChange ?? setSorting,
    onGlobalFilterChange: activeSetGlobalFilter,
    ...(serverControls && { onPaginationChange: serverControls.onPaginationChange }),
    initialState: {
      pagination: { pageSize },
    },
  });
  const total = serverControls?.total ?? table.getFilteredRowModel().rows.length;

  return (
    <div className="admin-records w-full min-w-0">
      {(searchable || renderItem) && <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      {searchable && (
        <div className="relative w-full sm:w-96">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ink-400)]" />
          <input
            type="text"
            placeholder="Search all columns..."
            value={activeGlobalFilter}
            onChange={(e) => activeSetGlobalFilter(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-white border border-[var(--border)] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ink-950)] transition-all"
          />
        </div>
      )}

      {renderItem && <div className="ops-tabs">
        <button type="button" aria-pressed={!ledger} onClick={() => setLedger(false)}>{listTitle}</button>
        <button type="button" aria-pressed={ledger} onClick={() => setLedger(true)}>Table</button>
      </div>}
      </div>}
      <div className="record-surface">
        {renderItem && !ledger && !loading && table.getRowModel().rows.length > 0 ? (
          <ul className="record-list">{table.getRowModel().rows.map(row => <li key={row.id}>{renderItem(row.original)}</li>)}</ul>
        ) : (
        <div className="record-scroll" tabIndex={0} role="region" aria-label="Results table">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-[var(--paper-2)] border-b border-[var(--border)] text-[var(--ink-500)] font-semibold">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <th
                      key={header.id}
                      className={`px-6 py-4 cursor-pointer select-none ${header.column.getCanSort() ? "hover:text-[var(--ink-950)]" : ""}`}
                      onClick={header.column.getToggleSortingHandler()}
                    >
                      <div className="flex items-center gap-2">
                        {flexRender(
                          header.column.columnDef.header,
                          header.getContext()
                        )}
                        {header.column.getCanSort() && (
                          <ArrowUpDown className="w-3 h-3 opacity-50" />
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-[var(--ink-950)]">
              {loading ? (
                <tr>
                  <td colSpan={columns.length} className="px-6 py-12 text-center text-[var(--ink-400)]">
                    <div className="flex justify-center items-center">
                      <div className="w-6 h-6 border-2 border-[var(--ink-200)] border-t-[var(--ink-950)] rounded-full animate-spin"></div>
                    </div>
                  </td>
                </tr>
              ) : table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} className="px-6 py-12 text-center text-[var(--ink-400)]">
                    No results found
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[var(--paper-2)] transition-colors">
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-6 py-4" data-label={typeof cell.column.columnDef.header === "string" ? cell.column.columnDef.header : undefined}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        )}

        {/* Pagination */}
        {(table.getPageCount() > 1 || Boolean(serverControls && total)) && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 border-t border-[var(--border)] bg-[var(--paper-2)] rounded-b-2xl">
            <div className="text-sm text-[var(--ink-500)]" aria-live="polite">
              Showing{" "}
              <span className="font-medium text-[var(--ink-950)]">
                {table.getState().pagination.pageIndex * table.getState().pagination.pageSize + 1}
              </span>{" "}
              to{" "}
              <span className="font-medium text-[var(--ink-950)]">
                {Math.min(
                  (table.getState().pagination.pageIndex + 1) * table.getState().pagination.pageSize,
                  total
                )}
              </span>{" "}
              of <span className="font-medium text-[var(--ink-950)]">{total}</span> results
            </div>
            <div className="flex items-center gap-1">
              <button
                aria-label="First page"
                onClick={() => table.setPageIndex(0)}
                disabled={loading || !table.getCanPreviousPage()}
                className="p-1 rounded text-[var(--ink-500)] hover:text-[var(--ink-950)] hover:bg-[var(--border)] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ChevronsLeft className="w-5 h-5" />
              </button>
              <button
                aria-label="Previous page"
                onClick={() => table.previousPage()}
                disabled={loading || !table.getCanPreviousPage()}
                className="p-1 rounded text-[var(--ink-500)] hover:text-[var(--ink-950)] hover:bg-[var(--border)] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                aria-label="Next page"
                onClick={() => table.nextPage()}
                disabled={loading || !table.getCanNextPage()}
                className="p-1 rounded text-[var(--ink-500)] hover:text-[var(--ink-950)] hover:bg-[var(--border)] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
              <button
                aria-label="Last page"
                onClick={() => table.setPageIndex(table.getPageCount() - 1)}
                disabled={loading || !table.getCanNextPage()}
                className="p-1 rounded text-[var(--ink-500)] hover:text-[var(--ink-950)] hover:bg-[var(--border)] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ChevronsRight className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
