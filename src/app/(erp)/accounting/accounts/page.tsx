import type { Metadata } from "next";
import { AccountingSubNav } from "@/components/accounting/AccountingSubNav";
import { ChartOfAccountsManager } from "@/components/accounting/ChartOfAccountsManager";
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
        <h1 className="text-2xl font-bold text-slate-900">شجرة الحسابات</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const data = await getChartOfAccountsData(session.activeTenant.id);
  const canManage = hasTenantPermission(session, "accounting.coa.manage");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          شجرة الحسابات — {session.activeTenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          إدارة الحسابات الهرمية باللغتين العربية والإنجليزية ومنع الترحيل على
          الحسابات الرئيسية أو الموقوفة.
        </p>
      </div>

      <AccountingSubNav />

      <ChartOfAccountsManager
        accounts={data.accounts}
        accountTypes={data.accountTypes}
        canManage={canManage}
      />
    </div>
  );
}
