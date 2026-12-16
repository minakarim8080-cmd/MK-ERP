"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { formatDate, formatMoney, JOURNAL_STATUS_LABELS } from "@/lib/accounting/format";
import type { PurchaseInvoiceRecord } from "@/types";

interface PurchaseInvoicesTableProps {
  rows: PurchaseInvoiceRecord[];
  currencyCode: string;
}

export function PurchaseInvoicesTable({
  rows,
  currencyCode,
}: PurchaseInvoicesTableProps) {
  const columns: DataTableColumn<PurchaseInvoiceRecord>[] = [
    {
      id: "number",
      header: "رقم الفاتورة",
      accessor: (r) => r.invoice_number ?? "مسودة",
      sortable: true,
      render: (r) => (
        <Link
          href={`/purchases/${r.id}`}
          className="font-mono text-xs font-bold text-brand-700 hover:underline dark:text-brand-300"
        >
          {r.invoice_number ?? (
            <span
              className="text-slate-400"
              aria-label="بدون رقم"
              title="مسودة — لم يُخصَّص رقم بعد"
            >
              —
            </span>
          )}
        </Link>
      ),
    },
    {
      id: "date",
      header: "التاريخ / الاستحقاق",
      accessor: (r) => r.invoice_date,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-mono text-xs">{formatDate(r.invoice_date)}</p>
          <p className="font-mono text-[10px] text-slate-500">
            استحقاق: {formatDate(r.due_date)}
          </p>
        </div>
      ),
    },
    {
      id: "supplier",
      header: "المورد",
      accessor: (r) => `${r.supplier_code ?? ""} ${r.supplier_name_ar ?? ""}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">
            {r.supplier_name_ar}
          </p>
          <p className="text-[11px] text-slate-500">
            {r.payment_mode === "credit" ? "آجل" : "نقدي"}
            {r.warehouse_name_ar ? ` • ${r.warehouse_name_ar}` : ""}
          </p>
        </div>
      ),
    },
    {
      id: "tax_total",
      header: "ضريبة المدخلات",
      accessor: (r) => r.tax_total,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
          {formatMoney(r.tax_total, currencyCode)}
        </span>
      ),
    },
    {
      id: "grand_total",
      header: "الإجمالي",
      accessor: (r) => r.grand_total,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-bold tabular-nums">
          {formatMoney(r.grand_total, currencyCode)}
        </span>
      ),
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => JOURNAL_STATUS_LABELS[r.status]?.label ?? r.status,
      render: (r) => {
        const meta = JOURNAL_STATUS_LABELS[r.status] ?? {
          label: r.status,
          variant: "slate" as const,
        };
        return <Badge variant={meta.variant}>{meta.label}</Badge>;
      },
    },
  ];

  return (
    <DataTable
      rows={rows}
      columns={columns}
      getRowId={(r) => r.id}
      exportFilename="mk-erp-purchase-invoices"
      emptyMessage="لا توجد فواتير مشتريات بعد. أنشئ فاتورة مشتريات جديدة للبدء."
    />
  );
}
