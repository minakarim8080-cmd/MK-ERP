import type { Metadata } from "next";
import { AccountingSubNav } from "@/components/accounting/AccountingSubNav";
import { FiscalPeriodsManager } from "@/components/accounting/FiscalPeriodsManager";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getFiscalYearsAndPeriods } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getFiscalYearClosingContext } from "@/lib/wave5/queries";

export const metadata: Metadata = {
  title: "السنوات والفترات المالية",
};

export default async function FiscalYearsPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">
          السنوات والفترات المالية
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const [data, closingCtx] = await Promise.all([
    getFiscalYearsAndPeriods(session.activeTenant.id),
    getFiscalYearClosingContext(session.activeTenant.id),
  ]);
  const canManage = hasTenantPermission(session, "accounting.fiscal.manage");
  const canReopen = hasTenantPermission(session, "accounting.fiscal.reopen");
  const canPostJournals = hasTenantPermission(session, "accounting.journals.post");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          السنوات والفترات المالية — {session.activeTenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          التحكم في فتح وإغلاق وقفل الفترات الشهرية ومنع الترحيل بأثر رجعي في
          الفترات المغلقة مع تسجيل كل إجراء في سجل التدقيق.
        </p>
      </div>

      <AccountingSubNav />

      <FiscalPeriodsManager
        fiscalYears={data.fiscalYears}
        fiscalPeriods={data.fiscalPeriods}
        canManage={canManage}
        canReopen={canReopen}
        canPostJournals={canPostJournals}
        equityAccounts={closingCtx.equityAccounts}
        closingMap={closingCtx.closingMap}
      />
    </div>
  );
}
