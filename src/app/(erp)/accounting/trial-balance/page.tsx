import type { Metadata } from "next";
import Link from "next/link";
import { AccountingSubNav } from "@/components/accounting/AccountingSubNav";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  ACCOUNT_TYPE_LABELS,
  formatAmountOnly,
  formatMoney,
} from "@/lib/accounting/format";
import {
  getCostCenters,
  getTrialBalanceReport,
} from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "ميزان المراجعة",
};

interface TrialBalancePageProps {
  searchParams: Promise<{
    fromDate?: string;
    toDate?: string;
    branchId?: string;
    costCenterId?: string;
  }>;
}

export default async function TrialBalancePage({
  searchParams,
}: TrialBalancePageProps) {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">ميزان المراجعة</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const canRead = hasTenantPermission(session, "accounting.reports.read");
  if (!canRead) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        ليست لديك صلاحية الاطلاع على ميزان المراجعة (
        <code className="font-mono text-xs">accounting.reports.read</code>).
      </div>
    );
  }

  const params = await searchParams;
  const effectiveBranchId =
    params.branchId ??
    (session.activeBranchId !== "all" ? session.activeBranchId : "");

  const [costCenters, rows] = await Promise.all([
    getCostCenters(tenant.id),
    getTrialBalanceReport(tenant.id, {
      fromDate: params.fromDate || null,
      toDate: params.toDate || null,
      branchId: effectiveBranchId || null,
      costCenterId: params.costCenterId || null,
    }),
  ]);

  const sumMovDebit = rows.reduce((s, r) => s + r.total_debit, 0);
  const sumMovCredit = rows.reduce((s, r) => s + r.total_credit, 0);
  const sumEndDebit = rows.reduce((s, r) => s + r.ending_debit, 0);
  const sumEndCredit = rows.reduce((s, r) => s + r.ending_credit, 0);
  const isBalanced = Math.abs(sumEndDebit - sumEndCredit) < 0.0001;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              ميزان المراجعة — {tenant.name}
            </h1>
            <Badge variant={isBalanced ? "emerald" : "rose"}>
              {isBalanced ? "متوازن (مدين = دائن)" : "يوجد فرق"}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            ميزان المراجعة بالمجاميع والأرصدة — يدعم ميزان المراجعة على مستوى
            الشركة، الفرع، ومركز التكلفة.
          </p>
        </div>
      </div>

      <AccountingSubNav />

      <Card className="overflow-hidden">
        <CardHeader
          title="تصفية ميزان المراجعة (Trial Balance)"
          subtitle="جميع الأرصدة مشتقة لحظيًا من القيود المرحّلة داخل PostgreSQL"
          action={<Badge variant="brand">{rows.length} حساب</Badge>}
        />

        <form
          method="get"
          className="grid grid-cols-1 gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-4 sm:grid-cols-2 lg:grid-cols-5"
        >
          <select
            name="branchId"
            defaultValue={effectiveBranchId}
            aria-label="الفرع"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          >
            <option value="">الشركة ككل (جميع الفروع)</option>
            {session.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name_ar || b.name}
              </option>
            ))}
          </select>

          <select
            name="costCenterId"
            defaultValue={params.costCenterId ?? ""}
            aria-label="مركز التكلفة"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          >
            <option value="">جميع مراكز التكلفة</option>
            {costCenters.map((cc) => (
              <option key={cc.id} value={cc.id}>
                {cc.code} — {cc.name_ar}
              </option>
            ))}
          </select>

          <input
            name="fromDate"
            type="date"
            defaultValue={params.fromDate ?? ""}
            aria-label="من تاريخ"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          />

          <input
            name="toDate"
            type="date"
            defaultValue={params.toDate ?? ""}
            aria-label="إلى تاريخ"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          />

          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
            >
              تحديث
            </button>
            <Link
              href="/accounting/trial-balance"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
            >
              مسح
            </Link>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <th className="px-5 py-3">الكود</th>
                <th className="px-4 py-3">اسم الحساب</th>
                <th className="px-4 py-3">التصنيف</th>
                <th className="px-4 py-3">مجموع المدين</th>
                <th className="px-4 py-3">مجموع الدائن</th>
                <th className="px-4 py-3">رصيد مدين</th>
                <th className="px-5 py-3">رصيد دائن</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-10 text-center text-xs text-slate-500"
                  >
                    لا توجد قيود مرحّلة مطابقة حتى الآن.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.account_id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3 font-mono font-bold text-slate-800">
                      {row.account_code}
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/accounting/general-ledger?accountId=${row.account_id}`}
                        className="font-semibold text-brand-800 hover:underline"
                      >
                        {row.account_name_ar}
                      </Link>
                      <p className="text-[11px] text-slate-400">
                        {row.account_name_en}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {ACCOUNT_TYPE_LABELS[row.account_type_code] ??
                        row.account_type_code}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-800">
                      {formatAmountOnly(row.total_debit)}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-800">
                      {formatAmountOnly(row.total_credit)}
                    </td>
                    <td className="px-4 py-3 font-bold tabular-nums text-slate-900">
                      {row.ending_debit > 0
                        ? formatAmountOnly(row.ending_debit)
                        : "—"}
                    </td>
                    <td className="px-5 py-3 font-bold tabular-nums text-slate-900">
                      {row.ending_credit > 0
                        ? formatAmountOnly(row.ending_credit)
                        : "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 bg-slate-100/80 font-bold text-slate-950">
                <td colSpan={3} className="px-5 py-3.5 text-left">
                  الإجمالي ({tenant.currency_code})
                </td>
                <td className="px-4 py-3.5 tabular-nums">
                  {formatMoney(sumMovDebit, tenant.currency_code)}
                </td>
                <td className="px-4 py-3.5 tabular-nums">
                  {formatMoney(sumMovCredit, tenant.currency_code)}
                </td>
                <td className="px-4 py-3.5 tabular-nums">
                  {formatMoney(sumEndDebit, tenant.currency_code)}
                </td>
                <td className="px-5 py-3.5 tabular-nums">
                  {formatMoney(sumEndCredit, tenant.currency_code)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </div>
  );
}
