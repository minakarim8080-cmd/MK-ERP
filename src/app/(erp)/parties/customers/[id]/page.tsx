import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { PartiesSubNav } from "@/components/parties/PartiesSubNav";
import { PartyOpeningBalanceForm } from "@/components/parties/PartyOpeningBalanceForm";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { formatAmountOnly, formatMoney } from "@/lib/accounting/format";
import { getChartOfAccountsData } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import {
  getCustomerById,
  getPartyStatementReport,
} from "@/lib/parties/queries";

export const metadata: Metadata = {
  title: "كشف حساب عميل",
};

interface CustomerDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function CustomerDetailPage({
  params,
}: CustomerDetailPageProps) {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return <SetupNoticeBanner isConfigured={session.isConfigured} />;
  }

  const { id } = await params;
  const tenant = session.activeTenant;
  const [customer, statement, coa] = await Promise.all([
    getCustomerById(tenant.id, id),
    getPartyStatementReport(tenant.id, "customer", id),
    getChartOfAccountsData(tenant.id),
  ]);

  if (!customer) notFound();

  const balance = customer.current_balance ?? 0;
  const utilization =
    customer.credit_limit > 0
      ? Math.min(100, Math.round((balance / customer.credit_limit) * 100))
      : 0;
  const canPostOpening = hasTenantPermission(session, "parties.opening_balance");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              {customer.name_ar}
            </h1>
            <Badge variant="brand">{customer.code}</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {customer.name_en} • مهلة السداد: {customer.payment_terms_days} يوم
          </p>
        </div>

        <Link
          href="/parties/customers"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <ArrowRight className="h-4 w-4" />
          <span>العودة لدليل العملاء</span>
        </Link>
      </div>

      <PartiesSubNav />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs text-slate-500">الرصيد الحالي المستحق</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(balance, tenant.currency_code)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">حد الائتمان المعتمد</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(customer.credit_limit, tenant.currency_code)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">نسبة استهلاك حد الائتمان</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {utilization}%
          </p>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={
                utilization >= 90 ? "h-full bg-rose-600" : "h-full bg-brand-600"
              }
              style={{ width: `${utilization}%` }}
            />
          </div>
        </Card>
      </div>

      {canPostOpening ? (
        <PartyOpeningBalanceForm
          partyType="customer"
          partyId={customer.id}
          defaultPartyGlId={customer.receivable_gl_account_id}
          glAccounts={coa.accounts}
          branches={session.branches}
          currencyCode={tenant.currency_code}
        />
      ) : null}

      <Card className="overflow-hidden">
        <CardHeader
          title="كشف حساب العميل (Customer Statement)"
          subtitle="كل حركة مرتبطة مباشرة بقيد مرحّل في الأستاذ العام"
          action={<Badge variant="brand">{statement.length} حركة</Badge>}
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70">
                <th className="px-4 py-3">التاريخ</th>
                <th className="px-4 py-3">الاستحقاق</th>
                <th className="px-4 py-3">المرجع</th>
                <th className="px-4 py-3">البيان</th>
                <th className="px-4 py-3">مدين</th>
                <th className="px-4 py-3">دائن</th>
                <th className="px-4 py-3">الرصيد</th>
                <th className="px-4 py-3">القيد</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {statement.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-slate-500">
                    لا توجد حركات مسجّلة على حساب العميل حتى الآن.
                  </td>
                </tr>
              ) : (
                statement.map((row) => (
                  <tr key={row.entry_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 tabular-nums">{row.entry_date}</td>
                    <td className="px-4 py-3 tabular-nums text-slate-500">{row.due_date}</td>
                    <td className="px-4 py-3 font-mono">{row.reference_number ?? "—"}</td>
                    <td className="px-4 py-3">{row.description}</td>
                    <td className="px-4 py-3 font-semibold tabular-nums">
                      {row.debit > 0 ? formatAmountOnly(row.debit) : "—"}
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-emerald-700">
                      {row.credit > 0 ? formatAmountOnly(row.credit) : "—"}
                    </td>
                    <td className="px-4 py-3 font-bold tabular-nums">
                      {formatMoney(row.running_balance, tenant.currency_code)}
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/accounting/journals/${row.journal_entry_id}`}
                        className="font-semibold text-brand-700 hover:underline"
                      >
                        القيد
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
