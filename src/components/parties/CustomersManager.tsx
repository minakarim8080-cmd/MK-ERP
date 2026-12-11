"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Plus, Tag, Users } from "lucide-react";
import {
  createCustomerAction,
  createPriceListAction,
  type PartyActionState,
} from "@/app/actions/parties";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { PartyCsvImportModal } from "@/components/parties/PartyCsvImportModal";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  BranchRecord,
  CustomerRecord,
  PriceListRecord,
} from "@/types";

const INITIAL_STATE: PartyActionState = { status: "idle", message: null };

interface CustomersManagerProps {
  customers: CustomerRecord[];
  priceLists: PriceListRecord[];
  branches: BranchRecord[];
  glAccounts: AccountRecord[];
  currencyCode: string;
  canManage: boolean;
}

export function CustomersManager({
  customers,
  priceLists,
  branches,
  glAccounts,
  currencyCode,
  canManage,
}: CustomersManagerProps) {
  const [custState, custAction, isCreatingCust] = useActionState(
    createCustomerAction,
    INITIAL_STATE
  );
  const [plState, plAction, isCreatingPl] = useActionState(
    createPriceListAction,
    INITIAL_STATE
  );

  const receivableAccounts = glAccounts.filter(
    (a) => a.is_active && a.is_postable && a.account_type_code === "asset"
  );

  const columns: DataTableColumn<CustomerRecord>[] = [
    {
      id: "code",
      header: "الكود",
      accessor: (r) => r.code,
      render: (r) => (
        <Link
          href={`/parties/customers/${r.id}`}
          className="font-mono font-bold text-brand-800 hover:underline dark:text-brand-300"
        >
          {r.code}
        </Link>
      ),
    },
    {
      id: "name_ar",
      header: "اسم العميل",
      accessor: (r) => `${r.name_ar} ${r.name_en}`,
      render: (r) => (
        <Link href={`/parties/customers/${r.id}`} className="hover:underline">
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
      id: "credit_limit",
      header: "حد الائتمان",
      accessor: (r) => r.credit_limit,
      render: (r) => (
        <span className="tabular-nums">
          {formatMoney(r.credit_limit, currencyCode)}
        </span>
      ),
    },
    {
      id: "payment_terms_days",
      header: "مهلة السداد",
      accessor: (r) => r.payment_terms_days,
      render: (r) => <span className="tabular-nums">{r.payment_terms_days} يوم</span>,
    },
    {
      id: "current_balance",
      header: "الرصيد الحالي",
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
          href={`/parties/customers/${r.id}`}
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
          title="دليل العملاء (Customers Directory)"
          subtitle="أرصدة العملاء مشتقة مباشرة من دفتر الأستاذ المساعد والقيود المرحّلة"
          action={
            <div className="flex items-center gap-2">
              {canManage ? <PartyCsvImportModal partyType="customer" /> : null}
              <Badge variant="brand">{customers.length} عميل</Badge>
            </div>
          }
        />
        <DataTable
          rows={customers}
          columns={columns}
          getRowId={(r) => r.id}
          exportFilename="mk-erp-customers"
          emptyMessage="لا يوجد عملاء مسجّلون بعد."
        />
      </Card>

      <div className="space-y-6 xl:col-span-4">
        <Card>
          <CardHeader
            title="إضافة عميل جديد"
            action={<Users className="h-4 w-4 text-brand-600" />}
          />
          {canManage ? (
            <form action={custAction} className="space-y-3 p-5">
              {custState.message ? (
                <div
                  className={
                    custState.status === "success"
                      ? "rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
                      : "rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700"
                  }
                >
                  {custState.message}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <input
                  name="code"
                  type="text"
                  required
                  dir="ltr"
                  placeholder="CUST-001"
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
                placeholder="اسم العميل (عربي) *"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                name="name_en"
                type="text"
                required
                dir="ltr"
                placeholder="Customer Name (English) *"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-xs dark:border-slate-700 dark:bg-slate-800"
              />

              <div className="grid grid-cols-2 gap-3">
                <input
                  name="credit_limit"
                  type="number"
                  step="0.01"
                  min="0"
                  dir="ltr"
                  placeholder="حد الائتمان"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  name="payment_terms_days"
                  type="number"
                  min="0"
                  dir="ltr"
                  placeholder="مهلة السداد (أيام)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <input
                name="tax_registration_number"
                type="text"
                dir="ltr"
                placeholder="رقم التسجيل الضريبي (اختياري)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />

              <select
                name="price_list_id"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">قائمة الأسعار (اختياري)</option>
                {priceLists.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.code} — {pl.name_ar} ({pl.default_discount_percent}%)
                  </option>
                ))}
              </select>

              <select
                name="branch_id"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">الفرع التابع له (اختياري)</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name_ar || b.name}
                  </option>
                ))}
              </select>

              <select
                name="receivable_gl_account_id"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">حساب ذمم العملاء في الأستاذ العام (اختياري)</option>
                {receivableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>

              <button
                type="submit"
                disabled={isCreatingCust}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                <span>{isCreatingCust ? "جاري الحفظ..." : "تسجيل العميل"}</span>
              </button>
            </form>
          ) : (
            <div className="p-5 text-xs text-slate-500">
              يتطلب صلاحية <code className="font-mono">customers.manage</code>.
            </div>
          )}
        </Card>

        {/* Price Lists Quick Form */}
        <Card>
          <CardHeader
            title="قوائم الأسعار (Price Lists)"
            action={<Tag className="h-4 w-4 text-brand-600" />}
          />
          {canManage ? (
            <form action={plAction} className="space-y-3 p-5">
              {plState.message ? (
                <div
                  className={
                    plState.status === "success"
                      ? "rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
                      : "rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700"
                  }
                >
                  {plState.message}
                </div>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                <input
                  name="code"
                  type="text"
                  required
                  dir="ltr"
                  placeholder="WHOLESALE"
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-left font-mono text-xs uppercase dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  name="default_discount_percent"
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  dir="ltr"
                  placeholder="خصم %"
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <input
                name="name_ar"
                type="text"
                required
                placeholder="اسم القائمة (مثل: أسعار الجملة)"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                name="name_en"
                type="text"
                required
                dir="ltr"
                placeholder="Wholesale Price List"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-left text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="submit"
                disabled={isCreatingPl}
                className="w-full rounded-lg border border-brand-200 bg-brand-50 py-2 text-xs font-semibold text-brand-800 hover:bg-brand-100"
              >
                إضافة قائمة أسعار
              </button>
            </form>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
