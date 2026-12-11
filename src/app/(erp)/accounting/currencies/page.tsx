import type { Metadata } from "next";
import { AccountingSubNav } from "@/components/accounting/AccountingSubNav";
import { CurrenciesAndFxManager } from "@/components/accounting/CurrenciesAndFxManager";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getChartOfAccountsData } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getCurrenciesAndFxData } from "@/lib/finance/phase3-queries";

export const metadata: Metadata = {
  title: "العملات وأسعار الصرف | MK ERP",
};

export default async function AccountingCurrenciesPage() {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">العملات وأسعار الصرف</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const [fxData, coaData] = await Promise.all([
    getCurrenciesAndFxData(tenant.id),
    getChartOfAccountsData(tenant.id),
  ]);

  const postableAccounts = coaData.accounts.filter(
    (a) => a.is_postable && a.is_active
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          تعدد العملات وأسعار الصرف وإعادة التقييم — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إدارة العملات النشطة، أسعار الصرف المؤرّخة، وتشغيل قيود فروق إعادة
          التقييم غير المحققة وفق معيار IAS 21.
        </p>
      </div>

      <AccountingSubNav />

      <CurrenciesAndFxManager
        baseCurrencyCode={tenant.currency_code}
        currencies={fxData.currencies}
        exchangeRates={fxData.exchangeRates}
        revaluationRuns={fxData.revaluationRuns}
        postableAccounts={postableAccounts}
        branches={session.branches}
        canManageFx={hasTenantPermission(session, "accounting.fx.manage")}
        canPostJournal={hasTenantPermission(session, "accounting.journals.post")}
      />
    </div>
  );
}
