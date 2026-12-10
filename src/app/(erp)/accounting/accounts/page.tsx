import type { Metadata } from "next";
import { AccountingSubNav } from "@/components/accounting/AccountingSubNav";
import { CoaWorkbench } from "@/components/accounting/coa/CoaWorkbench";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getChartOfAccountsData } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "شجرة الحسابات",
};

export default async function ChartOfAccountsPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          شجرة الحسابات
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const data = await getChartOfAccountsData(session.activeTenant.id);
  const canManage = hasTenantPermission(session, "accounting.coa.manage");
  const canImport = hasTenantPermission(session, "accounting.coa.import");
  const canExport = hasTenantPermission(session, "accounting.coa.export");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          شجرة الحسابات — {session.activeTenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إدارة شجرة الحسابات الهرمية، والتحقق من جودة الاستيراد، وتتبع
          التدقيق المحاسبي ومنع الترحيل على الحسابات التجميعية أو الموقوفة.
        </p>
      </div>

      <AccountingSubNav />

      <CoaWorkbench
        accounts={data.accounts}
        accountTypes={data.accountTypes}
        templates={data.templates}
        auditLogs={data.auditLogs}
        currencyCode={session.activeTenant.currency_code}
        canManage={canManage}
        canImport={canImport}
        canExport={canExport}
      />
    </div>
  );
}
