"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  Download,
  Printer,
  Search,
} from "lucide-react";
import { logReportExportAction } from "@/app/actions/phase4-operations";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { SHELL_STRINGS } from "@/lib/i18n/dictionary";
import { cn } from "@/lib/utils";

export interface DataTableColumn<T> {
  id: string;
  header: string;
  accessor: (row: T) => string | number | null | undefined;
  render?: (row: T) => ReactNode;
  sortable?: boolean;
  align?: "start" | "center" | "end";
  defaultVisible?: boolean;
}

interface DataTableProps<T> {
  rows: T[];
  columns: DataTableColumn<T>[];
  getRowId: (row: T) => string;
  exportFilename?: string;
  exportReportKey?: string;
  emptyMessage?: string;
  isLoading?: boolean;
  errorMessage?: string | null;
  selectable?: boolean;
  bulkActions?: (selectedIds: string[], clearSelection: () => void) => ReactNode;
  toolbarExtra?: ReactNode;
  pageSizeOptions?: number[];
}

export function DataTable<T>({
  rows,
  columns,
  getRowId,
  exportFilename = "mk-erp-export",
  exportReportKey,
  emptyMessage,
  isLoading = false,
  errorMessage = null,
  selectable = false,
  bulkActions,
  toolbarExtra,
  pageSizeOptions = [10, 25, 50],
}: DataTableProps<T>) {
  const { locale, pushToast } = useUiPreferences();
  const t = SHELL_STRINGS[locale];

  const [search, setSearch] = useState("");
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [pageSize, setPageSize] = useState(pageSizeOptions[0] ?? 10);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showColumnPicker, setShowColumnPicker] = useState(false);
  const [visibleColIds, setVisibleColIds] = useState<string[]>(() =>
    columns
      .filter((col) => col.defaultVisible !== false)
      .map((col) => col.id)
  );

  const activeColumns = useMemo(
    () => columns.filter((col) => visibleColIds.includes(col.id)),
    [columns, visibleColIds]
  );

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    let result = rows;

    if (q) {
      result = rows.filter((row) =>
        columns.some((col) => {
          const val = col.accessor(row);
          return val !== null && val !== undefined && String(val).toLowerCase().includes(q);
        })
      );
    }

    if (sortCol) {
      const colDef = columns.find((c) => c.id === sortCol);
      if (colDef) {
        result = [...result].sort((a, b) => {
          const va = colDef.accessor(a) ?? "";
          const vb = colDef.accessor(b) ?? "";
          if (typeof va === "number" && typeof vb === "number") {
            return sortDir === "asc" ? va - vb : vb - va;
          }
          const cmp = String(va).localeCompare(String(vb), locale);
          return sortDir === "asc" ? cmp : -cmp;
        });
      }
    }

    return result;
  }, [rows, columns, search, sortCol, sortDir, locale]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredAndSorted.slice(start, start + pageSize);
  }, [filteredAndSorted, safePage, pageSize]);

  const toggleSort = (colId: string) => {
    if (sortCol === colId) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(colId);
      setSortDir("asc");
    }
  };

  const toggleColumnVisibility = (colId: string) => {
    setVisibleColIds((prev) => {
      if (prev.includes(colId)) {
        return prev.length <= 1 ? prev : prev.filter((id) => id !== colId);
      }
      return [...prev, colId];
    });
  };

  const allPageSelected =
    pageRows.length > 0 &&
    pageRows.every((row) => selectedIds.includes(getRowId(row)));

  const toggleAllOnPage = () => {
    if (allPageSelected) {
      const pageIdSet = new Set(pageRows.map(getRowId));
      setSelectedIds((prev) => prev.filter((id) => !pageIdSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...pageRows.map(getRowId)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleExportCsv = () => {
    const escapeCell = (val: string | number | null | undefined) => {
      const raw = val === null || val === undefined ? "" : String(val);
      const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };

    const headerLine = activeColumns.map((c) => escapeCell(c.header)).join(",");
    const dataLines = filteredAndSorted.map((row) =>
      activeColumns.map((c) => escapeCell(c.accessor(row))).join(",")
    );

    // UTF-8 BOM guarantees clean Arabic rendering in Microsoft Excel
    const csvContent = `\uFEFF${[headerLine, ...dataLines].join("\r\n")}`;
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${exportFilename}.csv`;
    link.click();
    URL.revokeObjectURL(url);

    void logReportExportAction({
      reportKey: exportReportKey ?? exportFilename,
      format: "csv",
      rowCount: filteredAndSorted.length,
      filters: search.trim() ? { search: search.trim() } : {},
    });

    pushToast({
      title: locale === "ar" ? "تم تصدير البيانات" : "Export completed",
      description: `${exportFilename}.csv (${filteredAndSorted.length})`,
      variant: "success",
    });
  };

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2.5 px-5 pt-4">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] max-w-xs flex-1">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={t.searchTable}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-3 pr-9 text-xs text-slate-800 transition-colors focus:border-brand-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          {toolbarExtra}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Column Visibility */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowColumnPicker((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Columns3 className="h-3.5 w-3.5" />
              <span>{t.columns}</span>
            </button>
            {showColumnPicker ? (
              <div className="absolute left-0 z-20 mt-1.5 w-52 rounded-xl border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                {columns.map((col) => (
                  <label
                    key={col.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <input
                      type="checkbox"
                      checked={visibleColIds.includes(col.id)}
                      onChange={() => toggleColumnVisibility(col.id)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                    />
                    <span className="truncate">{col.header}</span>
                  </label>
                ))}
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t.exportCsv}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{t.print}</span>
          </button>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectable && selectedIds.length > 0 ? (
        <div className="no-print mx-5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-200 bg-brand-50/80 px-3.5 py-2 text-xs text-brand-900 dark:border-brand-800 dark:bg-brand-900/30 dark:text-brand-100">
          <span className="font-semibold">
            {t.selectedCount}: {selectedIds.length}
          </span>
          <div className="flex items-center gap-2">
            {bulkActions?.(selectedIds, () => setSelectedIds([]))}
          </div>
        </div>
      ) : null}

      {/* Error State */}
      {errorMessage ? (
        <div className="mx-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {errorMessage}
        </div>
      ) : null}

      {/* Table */}
      <div className="overflow-x-auto overscroll-x-contain">
        <table className="w-full min-w-[680px] border-collapse text-xs">
          <thead>
            <tr className="border-y border-slate-200 bg-slate-50/90 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
              {selectable ? (
                <th className="no-print w-10 px-4 py-3 text-center">
                  <input
                    type="checkbox"
                    aria-label="تحديد الكل"
                    checked={allPageSelected}
                    onChange={toggleAllOnPage}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                  />
                </th>
              ) : null}

              {activeColumns.map((col) => {
                const isSorted = sortCol === col.id;
                return (
                  <th
                    key={col.id}
                    className={cn(
                      "px-4 py-3",
                      col.align === "center"
                        ? "text-center"
                        : col.align === "end"
                          ? "text-end"
                          : "text-start"
                    )}
                  >
                    {col.sortable !== false ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.id)}
                        className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDir === "asc" ? (
                            <ArrowUp className="h-3 w-3" />
                          ) : (
                            <ArrowDown className="h-3 w-3" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-40" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {isLoading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i}>
                  <td
                    colSpan={activeColumns.length + (selectable ? 1 : 0)}
                    className="px-5 py-3.5"
                  >
                    <div className="h-4 w-full animate-pulse rounded bg-slate-200/70 dark:bg-slate-800" />
                  </td>
                </tr>
              ))
            ) : pageRows.length === 0 ? (
              <tr>
                <td
                  colSpan={activeColumns.length + (selectable ? 1 : 0)}
                  className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                >
                  {emptyMessage ?? t.noResults}
                </td>
              </tr>
            ) : (
              pageRows.map((row) => {
                const id = getRowId(row);
                const isSelected = selectedIds.includes(id);
                return (
                  <tr
                    key={id}
                    className={cn(
                      "transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/50",
                      isSelected && "bg-brand-50/50 dark:bg-brand-900/20"
                    )}
                  >
                    {selectable ? (
                      <td className="no-print px-4 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleRow(id)}
                          aria-label={`تحديد الصف ${id}`}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                        />
                      </td>
                    ) : null}

                    {activeColumns.map((col) => (
                      <td
                        key={col.id}
                        className={cn(
                          "px-4 py-3 text-slate-800 dark:text-slate-200",
                          col.align === "center"
                            ? "text-center"
                            : col.align === "end"
                              ? "text-end"
                              : "text-start"
                        )}
                      >
                        {col.render ? col.render(row) : (col.accessor(row) ?? "—")}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
        <div className="flex items-center gap-2">
          <span className="tabular-nums">
            {t.pageOf} {safePage} / {totalPages} ({filteredAndSorted.length})
          </span>
          <select
            aria-label="عدد الصفوف"
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="rounded border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            {pageSizeOptions.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-md border border-slate-200 px-3 py-1 font-medium hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {t.prev}
          </button>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-md border border-slate-200 px-3 py-1 font-medium hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {t.next}
          </button>
        </div>
      </div>
    </div>
  );
}
