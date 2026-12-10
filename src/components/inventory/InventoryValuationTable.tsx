"use client";

import { Badge } from "@/components/ui/Badge";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { formatAmountOnly, formatMoney } from "@/lib/accounting/format";
import type { InventoryValuationRow } from "@/types";

interface InventoryValuationTableProps {
  rows: InventoryValuationRow[];
  currencyCode: string;
}

export function InventoryValuationTable({
  rows,
  currencyCode,
}: InventoryValuationTableProps) {
  const columns: DataTableColumn<InventoryValuationRow>[] = [
    {
      id: "sku",
      header: "SKU / الباركود",
      accessor: (r) => `${r.sku} ${r.barcode ?? ""}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
            {r.sku}
          </p>
          {r.barcode ? (
            <p className="font-mono text-[10px] text-slate-500">{r.barcode}</p>
          ) : null}
        </div>
      ),
    },
    {
      id: "item_name",
      header: "الصنف",
      accessor: (r) => r.item_name_ar,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">
            {r.item_name_ar}
          </p>
          <p className="text-[11px] text-slate-500">{r.item_name_en}</p>
        </div>
      ),
    },
    {
      id: "warehouse",
      header: "المستودع / الفرع",
      accessor: (r) => `${r.warehouse_name_ar} ${r.branch_name ?? ""}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
            {r.warehouse_name_ar} ({r.warehouse_code})
          </p>
          {r.branch_name ? (
            <p className="text-[11px] text-slate-500">{r.branch_name}</p>
          ) : null}
        </div>
      ),
    },
    {
      id: "qty_on_hand",
      header: "الكمية المتاحة",
      accessor: (r) => r.qty_on_hand,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-semibold tabular-nums">
          {formatAmountOnly(r.qty_on_hand)}
        </span>
      ),
    },
    {
      id: "avg_unit_cost",
      header: "متوسط التكلفة (WAC)",
      accessor: (r) => r.avg_unit_cost,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
          {formatMoney(r.avg_unit_cost, currencyCode)}
        </span>
      ),
    },
    {
      id: "total_value",
      header: "القيمة الإجمالية",
      accessor: (r) => r.total_value,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-bold tabular-nums text-brand-700 dark:text-brand-300">
          {formatMoney(r.total_value, currencyCode)}
        </span>
      ),
    },
    {
      id: "status",
      header: "حالة المخزون",
      accessor: (r) => (r.is_low_stock ? "منخفض" : "متوفر"),
      sortable: true,
      render: (r) =>
        r.is_low_stock ? (
          <Badge variant="rose">حد الطلب ({formatAmountOnly(r.min_stock_level)})</Badge>
        ) : (
          <Badge variant="emerald">متوفر</Badge>
        ),
    },
  ];

  return (
    <DataTable
      rows={rows}
      columns={columns}
      getRowId={(r) => `${r.warehouse_id}-${r.item_id}`}
      exportFilename="mk-erp-inventory-valuation"
      emptyMessage="لا توجد أرصدة مخزنية مسجلة بعد. ابدأ بتعريف الأصناف والمستودعات ثم تسجيل رصيد افتتاحي أو فاتورة مشتريات."
    />
  );
}
