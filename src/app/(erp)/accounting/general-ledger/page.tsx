import type { Metadata } from "next";
import Link from "next/link";
import { AccountingSubNav } from "@/components/accounting/AccountingSubNav";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { formatAmountOnly, formatMoney } from "@/lib/accounting/format";
import {
  getChartOfAccountsData,
  getCostCenters,
  getGeneralLedgerReport,
} from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "الأستاذ العام",
};

interface GeneralLedgerPageProps {
  searchParams: Promise<{
    accountId?: string;
    fromDate?: string;
    toDate?: string;
    branchId?: string;
    costCenterId?: string;
  }>;
}

export default async function GeneralLedgerPage({
  searchParams,
}: GeneralLedgerPageProps) {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">الأستاذ العام</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const canRead = hasTenantPermission(session, "accounting.reports.read");
  if (!canRead) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        ليست لديك صلاحية الاطلاع على تقارير المحاسبة (
        <code className="font-mono text-xs">accounting.reports.read</code>).
      </div>
    );
  }

  const params = await searchParams;
  const effectiveBranchId =
    params.branchId ??
    (session.activeBranchId !== "all" ? session.activeBranchId : "");

  const [coa, costCenters, rows] = await Promise.all([
    getChartOfAccountsData(tenant.id),
    getCostCenters(tenant.id),
    getGeneralLedgerReport(tenant.id, {
      accountId: params.accountId || null,
      fromDate: params.fromDate || null,
      toDate: params.toDate || null,
      branchId: effectiveBranchId || null,
      costCenterId: params.costCenterId || null,
    }),
  ]);

  const totalDebit = rows.reduce((s, r) => s + r.base_debit, 0);
  const totalCredit = rows.reduce((s, r) => s + r.base_credit, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          دفتر الأستاذ العام وحركة الحسابات — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          كشف تفصيلي بالحركات المرحّلة والرصيد التراكمي حسب الحساب، التاريخ،
          الفرع، ومركز التكلفة.
        </p>
      </div>

      <AccountingSubNav />

      <Card className="overflow-hidden">
        <CardHeader
          title="تصفية الأستاذ العام (General Ledger)"
          subtitle="محسوب مباشرة من سطور القيود المرحّلة فقط"
          action={<Badge variant="brand">{rows.length} حركة</Badge>}
        />

        <form
          method="get"
          className="grid grid-cols-1 gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-4 sm:grid-cols-2 lg:grid-cols-6"
        >
          <select
            name="accountId"
            defaultValue={params.accountId ?? ""}
            aria-label="الحساب"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          >
            <option value="">جميع الحسابات</option>
            {coa.accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.account_code} — {acc.account_name_ar}
              </option>
            ))}
          </select>

          <select
            name="branchId"
            defaultValue={effectiveBranchId}
            aria-label="الفرع"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          >
            <option value="">جميع الفروع</option>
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
              عرض
            </button>
            <Link
              href="/accounting/general-ledger"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
            >
              مسح
            </Link>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <th className="px-4 py-3">التاريخ</th>
                <th className="px-4 py-3">رقم القيد</th>
                <th className="px-4 py-3">الحساب</th>
                <th className="px-4 py-3">الفرع</th>
                <th className="px-4 py-3">مركز التكلفة</th>
                <th className="px-4 py-3">البيان</th>
                <th className="px-4 py-3">مدين</th>
                <th className="px-4 py-3">دائن</th>
                <th className="px-4 py-3">الرصيد التراكمي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-5 py-10 text-center text-xs text-slate-500"
                  >
                    لا توجد حركات مرحّلة مطابقة لمعايير التصفية الحالية.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.line_id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 tabular-nums text-slate-600">
                      {row.entry_date}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-brand-800">
                      <Link
                        href={`/accounting/journals/${row.journal_entry_id}`}
                        className="hover:underline"
                      >
                        {row.entry_number}
                      </Link>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {row.account_code} — {row.account_name_ar}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {row.branch_name ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {row.cost_center_name ?? "—"}
                    </td>
                    <td className="max-w-[220px] truncate px-4 py-3 text-slate-700">
                      {row.line_description}
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-slate-900">
                      {row.base_debit > 0 ? formatAmountOnly(row.base_debit) : "—"}
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-slate-900">
                      {row.base_credit > 0 ? formatAmountOnly(row.base_credit) : "—"}
                    </td>
                    <td className="px-4 py-3 font-bold tabular-nums text-slate-950">
                      {formatMoney(row.running_balance, tenant.currency_code)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {rows.length > 0 ? (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                  <td colSpan={6} className="px-4 py-3 text-left">
                    إجمالي الحركات المعروضة
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {formatMoney(totalDebit, tenant.currency_code)}
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {formatMoney(totalCredit, tenant.currency_code)}
                  </td>
                  <td className="px-4 py-3" />
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </Card>
    </div>
  );
}
