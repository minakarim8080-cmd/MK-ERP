"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { formatMoney, JOURNAL_STATUS_LABELS } from "@/lib/accounting/format";
import { VOUCHER_TYPE_LABELS, type TreasuryVoucherRecord } from "@/types";

interface VouchersDataTableProps {
  vouchers: TreasuryVoucherRecord[];
  currencyCode: string;
}

export function VouchersDataTable({
  vouchers,
  currencyCode,
}: VouchersDataTableProps) {
  const columns: DataTableColumn<TreasuryVoucherRecord>[] = [
    {
      id: "voucher_number",
      header: "رقم السند",
      accessor: (row) => row.voucher_number ?? "مسودة",
      render: (row) => (
        <Link
          href={`/treasury/vouchers/${row.id}`}
          className="font-mono font-bold text-brand-800 hover:underline dark:text-brand-300"
        >
          {row.voucher_number ?? "مسودة"}
        </Link>
      ),
    },
    {
      id: "voucher_type",
      header: "النوع",
      accessor: (row) => VOUCHER_TYPE_LABELS[row.voucher_type].ar,
    },
    {
      id: "voucher_date",
      header: "التاريخ",
      accessor: (row) => row.voucher_date,
      render: (row) => <span className="tabular-nums">{row.voucher_date}</span>,
    },
    {
      id: "source_account",
      header: "الخزينة / البنك",
      accessor: (row) => row.source_account?.name_ar ?? "",
    },
    {
      id: "description",
      header: "البيان",
      accessor: (row) => row.description,
      render: (row) => (
        <span className="block max-w-[220px] truncate">{row.description}</span>
      ),
    },
    {
      id: "base_amount",
      header: "المبلغ",
      accessor: (row) => row.base_amount,
      render: (row) => (
        <span className="font-bold tabular-nums">
          {formatMoney(row.base_amount, currencyCode)}
        </span>
      ),
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (row) => JOURNAL_STATUS_LABELS[row.status]?.label ?? row.status,
      render: (row) => {
        const st = JOURNAL_STATUS_LABELS[row.status] ?? {
          label: row.status,
          variant: "slate" as const,
        };
        return <Badge variant={st.variant}>{st.label}</Badge>;
      },
    },
    {
      id: "journal",
      header: "القيد المحاسبي",
      sortable: false,
      accessor: (row) => row.journal_entry_id ?? "",
      render: (row) =>
        row.journal_entry_id ? (
          <Link
            href={`/accounting/journals/${row.journal_entry_id}`}
            className="font-semibold text-brand-700 hover:underline dark:text-brand-300"
          >
            عرض القيد
          </Link>
        ) : (
          <span className="text-slate-400">—</span>
        ),
    },
  ];

  return (
    <DataTable
      rows={vouchers}
      columns={columns}
      getRowId={(row) => row.id}
      exportFilename="mk-erp-treasury-vouchers"
      selectable
      emptyMessage="لا توجد سندات أو تحويلات مسجّلة حتى الآن."
    />
  );
}
