"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Plus, Truck } from "lucide-react";
import {
  createSupplierAction,
  type PartyActionState,
} from "@/app/actions/parties";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { PartyCsvImportModal } from "@/components/parties/PartyCsvImportModal";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { formatMoney } from "@/lib/accounting/format";
import type { AccountRecord, SupplierRecord } from "@/types";

const INITIAL_STATE: PartyActionState = { status: "idle", message: null };

interface SuppliersManagerProps {
  suppliers: SupplierRecord[];
  glAccounts: AccountRecord[];
  currencyCode: string;
  canManage: boolean;
}

export function SuppliersManager({
  suppliers,
  glAccounts,
  currencyCode,
  canManage,
}: SuppliersManagerProps) {
  const [state, formAction, isPending] = useActionState(
    createSupplierAction,
    INITIAL_STATE
  );

  const payableAccounts = glAccounts.filter(
    (a) => a.is_active && a.is_postable && a.account_type_code === "liability"
  );

  const columns: DataTableColumn<SupplierRecord>[] = [
    {
      id: "code",
      header: "الكود",
      accessor: (r) => r.code,
      render: (r) => (
        <Link
          href={`/parties/suppliers/${r.id}`}
          className="font-mono font-bold text-brand-800 hover:underline dark:text-brand-300"
        >
          {r.code}
        </Link>
      ),
    },
    {
      id: "name_ar",
      header: "اسم المورد",
      accessor: (r) => `${r.name_ar} ${r.name_en}`,
      render: (r) => (
        <Link href={`/parties/suppliers/${r.id}`} className="hover:underline">
          <p className="font-semibold">{r.name_ar}</p>
          <p className="text-[11px] text-slate-400">{r.name_en}</p>
        </Link>
      ),
    },
    {
      id: "phone",
      header: "الهاتف",
      accessor: (r) => r.phone ?? "",
    },
    {
      id: "tax_registration_number",
      header: "التسجيل الضريبي",
      accessor: (r) => r.tax_registration_number ?? "",
    },
    {
      id: "payment_terms_days",
      header: "شروط السداد",
      accessor: (r) => r.payment_terms_days,
      render: (r) => <span className="tabular-nums">{r.payment_terms_days} يوم</span>,
    },
    {
      id: "current_balance",
      header: "الرصيد المستحق",
      accessor: (r) => r.current_balance ?? 0,
      render: (r) => (
        <span className="font-bold tabular-nums">
          {formatMoney(r.current_balance ?? 0, currencyCode)}
        </span>
      ),
    },
    {
      id: "statement",
      header: "كشف الحساب",
      sortable: false,
      accessor: (r) => r.id,
      render: (r) => (
        <Link
          href={`/parties/suppliers/${r.id}`}
          className="font-semibold text-brand-700 hover:underline dark:text-brand-300"
        >
          عرض الكشف
        </Link>
      ),
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      <Card className="overflow-hidden xl:col-span-8">
        <CardHeader
          title="دليل الموردين والمصانع (Suppliers Directory)"
          subtitle="أرصدة الموردين مشتقة لحظيًا من القيود والسندات المرحّلة"
          action={
            <div className="flex items-center gap-2">
              {canManage ? <PartyCsvImportModal partyType="supplier" /> : null}
              <Badge variant="brand">{suppliers.length} مورد</Badge>
            </div>
          }
        />
        <DataTable
          rows={suppliers}
          columns={columns}
          getRowId={(r) => r.id}
          exportFilename="mk-erp-suppliers"
          emptyMessage="لا يوجد موردون مسجّلون بعد."
        />
      </Card>

      <Card className="h-fit xl:col-span-4">
        <CardHeader
          title="إضافة مورد جديد"
          action={<Truck className="h-4 w-4 text-brand-600" />}
        />
        {canManage ? (
          <form action={formAction} className="space-y-3 p-5">
            {state.message ? (
              <div
                className={
                  state.status === "success"
                    ? "rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
                    : "rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700"
                }
              >
                {state.message}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <input
                name="code"
                type="text"
                required
                dir="ltr"
                placeholder="SUPP-001"
                className="rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-xs uppercase dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                name="phone"
                type="text"
                dir="ltr"
                placeholder="01xxxxxxxxx"
                className="rounded-lg border border-slate-300 px-3 py-2 text-left text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <input
              name="name_ar"
              type="text"
              required
              placeholder="اسم المورد / المصنع (عربي) *"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="name_en"
              type="text"
              required
              dir="ltr"
              placeholder="Supplier Name (English) *"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-xs dark:border-slate-700 dark:bg-slate-800"
            />

            <div className="grid grid-cols-2 gap-3">
              <input
                name="payment_terms_days"
                type="number"
                min="0"
                dir="ltr"
                placeholder="مهلة السداد (أيام)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                name="tax_registration_number"
                type="text"
                dir="ltr"
                placeholder="التسجيل الضريبي"
                className="rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <select
              name="payable_gl_account_id"
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">حساب الموردين في الأستاذ العام (اختياري)</option>
              {payableAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.account_code} — {a.account_name_ar}
                </option>
              ))}
            </select>

            <button
              type="submit"
              disabled={isPending}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>{isPending ? "جاري الحفظ..." : "تسجيل المورد"}</span>
            </button>
          </form>
        ) : (
          <div className="p-5 text-xs text-slate-500">
            يتطلب صلاحية <code className="font-mono">suppliers.manage</code>.
          </div>
        )}
      </Card>
    </div>
  );
}
