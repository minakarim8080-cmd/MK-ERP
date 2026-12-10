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
  getPartyStatementReport,
  getSupplierById,
} from "@/lib/parties/queries";

export const metadata: Metadata = {
  title: "كشف حساب مورد",
};

interface SupplierDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function SupplierDetailPage({
  params,
}: SupplierDetailPageProps) {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return <SetupNoticeBanner isConfigured={session.isConfigured} />;
  }

  const { id } = await params;
  const tenant = session.activeTenant;
  const [supplier, statement, coa] = await Promise.all([
    getSupplierById(tenant.id, id),
    getPartyStatementReport(tenant.id, "supplier", id),
    getChartOfAccountsData(tenant.id),
  ]);

  if (!supplier) notFound();

  const canPostOpening = hasTenantPermission(session, "parties.opening_balance");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              {supplier.name_ar}
            </h1>
            <Badge variant="brand">{supplier.code}</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {supplier.name_en} • شروط السداد: {supplier.payment_terms_days} يوم
          </p>
        </div>

        <Link
          href="/parties/suppliers"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <ArrowRight className="h-4 w-4" />
          <span>العودة لدليل الموردين</span>
        </Link>
      </div>

      <PartiesSubNav />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card className="p-5">
          <p className="text-xs text-slate-500">الرصيد المستحق للمورد (AP)</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(supplier.current_balance ?? 0, tenant.currency_code)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">التسجيل الضريبي</p>
          <p className="mt-2 font-mono text-lg font-bold text-slate-900 dark:text-slate-100">
            {supplier.tax_registration_number ?? "غير مسجّل"}
          </p>
        </Card>
      </div>

      {canPostOpening ? (
        <PartyOpeningBalanceForm
          partyType="supplier"
          partyId={supplier.id}
          defaultPartyGlId={supplier.payable_gl_account_id}
          glAccounts={coa.accounts}
          branches={session.branches}
          currencyCode={tenant.currency_code}
        />
      ) : null}

      <Card className="overflow-hidden">
        <CardHeader
          title="كشف حساب المورد (Supplier Statement)"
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
                <th className="px-4 py-3">مدين (سداد)</th>
                <th className="px-4 py-3">دائن (استحقاق)</th>
                <th className="px-4 py-3">الرصيد</th>
                <th className="px-4 py-3">القيد</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {statement.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-slate-500">
                    لا توجد حركات مسجّلة على حساب المورد حتى الآن.
                  </td>
                </tr>
              ) : (
                statement.map((row) => (
                  <tr key={row.entry_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 tabular-nums">{row.entry_date}</td>
                    <td className="px-4 py-3 tabular-nums text-slate-500">{row.due_date}</td>
                    <td className="px-4 py-3 font-mono">{row.reference_number ?? "—"}</td>
                    <td className="px-4 py-3">{row.description}</td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-emerald-700">
                      {row.debit > 0 ? formatAmountOnly(row.debit) : "—"}
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums">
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
