import type { Metadata } from "next";
import { AccountingSubNav } from "@/components/accounting/AccountingSubNav";
import { FixedAssetsWorkbench } from "@/components/accounting/FixedAssetsWorkbench";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getFixedAssetsWorkbenchData } from "@/lib/accounting/assets-budgets-queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "الأصول الثابتة والإهلاك | MK ERP",
};

export default async function FixedAssetsPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          الأصول الثابتة والإهلاك الآلي (IAS 16)
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const canRead = hasTenantPermission(session, "accounting.assets.read");
  if (!canRead) {
    return (
      <div className="space-y-4">
        <AccountingSubNav />
        <AccessStateNotice variant="permission_denied" />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const data = await getFixedAssetsWorkbenchData(
    tenant.id,
    session.activeBranchId
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          الأصول الثابتة والإهلاك الآلي (IAS 16) — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إدارة سجل الأصول، الرسملة، تشغيل الإهلاك الشهري التلقائي في قيود
          متوازنة، والاستبعاد مع حساب أرباح وخسائر التخلص.
        </p>
      </div>

      <AccountingSubNav />

      <FixedAssetsWorkbench
        categories={data.categories}
        assets={data.assets}
        depreciationHistory={data.depreciationHistory}
        openPeriods={data.openPeriods}
        accounts={data.accounts}
        branches={data.branches}
        costCenters={data.costCenters}
        currencyCode={tenant.currency_code}
        activeBranchId={session.activeBranchId}
        canManage={hasTenantPermission(session, "accounting.assets.manage")}
        canDepreciate={hasTenantPermission(
          session,
          "accounting.assets.depreciate"
        )}
        isTenantWritable={session.isTenantWritable}
      />
    </div>
  );
}
