"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { formatDate, formatMoney, JOURNAL_STATUS_LABELS } from "@/lib/accounting/format";
import type { SalesInvoiceRecord } from "@/types";

interface SalesInvoicesTableProps {
  rows: SalesInvoiceRecord[];
  currencyCode: string;
}

export function SalesInvoicesTable({
  rows,
  currencyCode,
}: SalesInvoicesTableProps) {
  const columns: DataTableColumn<SalesInvoiceRecord>[] = [
    {
      id: "number",
      header: "رقم الفاتورة",
      accessor: (r) => r.invoice_number ?? "",
      sortable: true,
      render: (r) => (
        <Link
          href={`/sales/${r.id}`}
          className="font-mono text-xs font-bold text-brand-700 hover:underline dark:text-brand-300"
        >
          {r.invoice_number ?? (
            <span aria-label="بدون رقم" title="مسودة — لم يُخصَّص رقم بعد">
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
            الاستحقاق: {formatDate(r.due_date)}
          </p>
        </div>
      ),
    },
    {
      id: "customer",
      header: "العميل",
      accessor: (r) => `${r.customer_code ?? ""} ${r.customer_name_ar ?? ""}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">
            {r.customer_name_ar}
          </p>
          <p className="text-[11px] text-slate-500">
            {r.payment_mode === "credit" ? "آجل" : "نقدي"}
            {r.branch_name ? ` • ${r.branch_name}` : ""}
          </p>
        </div>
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
      id: "cogs",
      header: "التكلفة (COGS)",
      accessor: (r) => r.total_cogs,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
          {formatMoney(r.total_cogs, currencyCode)}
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
      exportFilename="mk-erp-sales-invoices"
      emptyMessage="لا توجد فواتير مبيعات بعد. أنشئ فاتورة مبيعات جديدة للبدء."
    />
  );
}
