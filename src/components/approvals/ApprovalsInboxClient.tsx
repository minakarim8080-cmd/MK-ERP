"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Receipt,
  ReceiptText,
  Send,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
} from "lucide-react";
import {
  approveDocumentAction,
  postDocumentAction,
} from "@/app/actions/approvals";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type { ApprovalDocumentType, PendingApprovalItem } from "@/types";

interface ApprovalsInboxClientProps {
  items: PendingApprovalItem[];
  currencyCode: string;
}

const DOC_META: Record<
  ApprovalDocumentType,
  { label: string; variant: BadgeVariant; icon: typeof FileSpreadsheet }
> = {
  journal_entry: {
    label: "قيد يومية",
    variant: "brand",
    icon: FileSpreadsheet,
  },
  treasury_voucher: {
    label: "سند خزينة/بنك",
    variant: "emerald",
    icon: ReceiptText,
  },
  expense_voucher: {
    label: "سند مصروف",
    variant: "amber",
    icon: Receipt,
  },
  sales_invoice: {
    label: "فاتورة مبيعات",
    variant: "slate",
    icon: ShoppingCart,
  },
  purchase_invoice: {
    label: "فاتورة مشتريات",
    variant: "slate",
    icon: ShoppingBag,
  },
};

export function ApprovalsInboxClient({
  items,
  currencyCode,
}: ApprovalsInboxClientProps) {
  const { pushToast } = useUiPreferences();
  const [filterType, setFilterType] = useState<ApprovalDocumentType | "all">(
    "all"
  );
  const [isPending, startTransition] = useTransition();
  const [confirmState, setConfirmState] = useState<{
    mode: "approve" | "post";
    item: PendingApprovalItem;
  } | null>(null);

  const counts = useMemo(() => {
    const map: Record<string, number> = {
      all: items.length,
      journal_entry: 0,
      treasury_voucher: 0,
      expense_voucher: 0,
      sales_invoice: 0,
      purchase_invoice: 0,
    };
    for (const item of items) {
      map[item.document_type] = (map[item.document_type] ?? 0) + 1;
    }
    return map;
  }, [items]);

  const filteredRows = useMemo(() => {
    if (filterType === "all") return items;
    return items.filter((item) => item.document_type === filterType);
  }, [items, filterType]);

  const executeConfirmedAction = () => {
    if (!confirmState) return;
    const { mode, item } = confirmState;
    startTransition(async () => {
      const res =
        mode === "approve"
          ? await approveDocumentAction(item.document_type, item.document_id)
          : await postDocumentAction(item.document_type, item.document_id);

      setConfirmState(null);
      pushToast({
        title: res.status === "success" ? "تم التنفيذ بنجاح" : "تعذّر التنفيذ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const columns: DataTableColumn<PendingApprovalItem>[] = [
    {
      id: "type",
      header: "النوع",
      accessor: (r) => DOC_META[r.document_type]?.label ?? r.document_type,
      sortable: true,
      render: (r) => {
        const meta = DOC_META[r.document_type];
        return <Badge variant={meta.variant}>{meta.label}</Badge>;
      },
    },
    {
      id: "number",
      header: "المرجع / الرقم",
      accessor: (r) => r.document_number,
      sortable: true,
      render: (r) => (
        <Link
          href={r.detail_href}
          className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300"
        >
          <span>{r.document_number}</span>
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </Link>
      ),
    },
    {
      id: "date",
      header: "التاريخ",
      accessor: (r) => r.document_date,
      sortable: true,
      render: (r) => (
        <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
          {r.document_date}
        </span>
      ),
    },
    {
      id: "title",
      header: "البيان والطرف",
      accessor: (r) => `${r.title} ${r.counterparty}`,
      render: (r) => (
        <div className="max-w-xs">
          <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
            {r.title}
          </p>
          <p className="truncate text-[11px] text-slate-500">
            {r.counterparty}
            {r.branch_name ? ` • ${r.branch_name}` : ""}
          </p>
        </div>
      ),
    },
    {
      id: "amount",
      header: "القيمة",
      accessor: (r) => r.amount,
      align: "end",
      sortable: true,
      render: (r) => (
        <span className="font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
          {formatMoney(r.amount, currencyCode)}
        </span>
      ),
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => r.status,
      sortable: true,
      render: (r) => (
        <Badge variant={r.status === "approved" ? "emerald" : "amber"}>
          {r.status === "approved" ? "معتمد (جاهز للترحيل)" : "مسودة"}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "إجراءات المراجعة",
      accessor: (r) => r.document_id,
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {r.can_approve ? (
            <button
              type="button"
              disabled={isPending}
              onClick={() => setConfirmState({ mode: "approve", item: r })}
              className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>اعتماد</span>
            </button>
          ) : null}

          {r.can_post ? (
            <button
              type="button"
              disabled={isPending}
              onClick={() => setConfirmState({ mode: "post", item: r })}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <Send className="h-3 w-3" />
              <span>ترحيل</span>
            </button>
          ) : null}

          {!r.can_approve && !r.can_post ? (
            <Link
              href={r.detail_href}
              className="text-[11px] font-medium text-slate-500 hover:text-brand-700"
            >
              معاينة
            </Link>
          ) : null}
        </div>
      ),
    },
  ];

  const filterButtons: Array<{ key: ApprovalDocumentType | "all"; label: string }> = [
    { key: "all", label: `الكل (${counts.all})` },
    { key: "journal_entry", label: `قيود اليومية (${counts.journal_entry})` },
    { key: "treasury_voucher", label: `سندات الخزينة (${counts.treasury_voucher})` },
    { key: "expense_voucher", label: `المصروفات (${counts.expense_voucher})` },
    { key: "sales_invoice", label: `المبيعات (${counts.sales_invoice})` },
    { key: "purchase_invoice", label: `المشتريات (${counts.purchase_invoice})` },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">إجمالي بانتظار المراجعة</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {counts.all}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">قيود وسندات خزينة</p>
          <p className="mt-1.5 text-2xl font-bold text-brand-700 tabular-nums dark:text-brand-300">
            {counts.journal_entry + counts.treasury_voucher}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">سندات مصروفات</p>
          <p className="mt-1.5 text-2xl font-bold text-amber-700 tabular-nums dark:text-amber-300">
            {counts.expense_voucher}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">فواتير بيع وشراء</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
            {counts.sales_invoice + counts.purchase_invoice}
          </p>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="صندوق الاعتمادات والترحيل الموحد"
          subtitle="كل المستندات المسودة أو المعتمدة بانتظار الترحيل عبر كافة الوحدات"
          action={<ShieldCheck className="h-4 w-4 text-brand-600" aria-hidden="true" />}
        />

        <div className="flex flex-wrap gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          {filterButtons.map((btn) => (
            <button
              key={btn.key}
              type="button"
              onClick={() => setFilterType(btn.key)}
              className={
                filterType === btn.key
                  ? "rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white"
                  : "rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              }
            >
              {btn.label}
            </button>
          ))}
        </div>

        <div className="p-4">
          <DataTable
            rows={filteredRows}
            columns={columns}
            getRowId={(r) => `${r.document_type}-${r.document_id}`}
            exportFilename="mk-erp-pending-approvals"
            emptyMessage="لا توجد مستندات معلقة بانتظار الاعتماد أو الترحيل حاليًا."
          />
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(confirmState)}
        destructive={false}
        isLoading={isPending}
        title={
          confirmState?.mode === "approve"
            ? "تأكيد اعتماد المستند"
            : "تأكيد الترحيل المحاسبي النهائي"
        }
        description={
          confirmState
            ? confirmState.mode === "approve"
              ? `سيتم تسجيل اعتمادك على (${confirmState.item.document_number}) تمهيدًا للترحيل النهائي.`
              : `سيتم ترحيل (${confirmState.item.document_number}) بقيمة ${formatMoney(confirmState.item.amount, currencyCode)} وتوليد القيود المحاسبية غير القابلة للتعديل. هل تريد المتابعة؟`
            : ""
        }
        confirmLabel={
          confirmState?.mode === "approve" ? "اعتماد المستند" : "ترحيل نهائي"
        }
        onConfirm={executeConfirmedAction}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
