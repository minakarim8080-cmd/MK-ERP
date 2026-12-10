import type { Metadata } from "next";
import { AccountingSubNav } from "@/components/accounting/AccountingSubNav";
import { CostCentersManager } from "@/components/accounting/CostCentersManager";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getCostCenterAnalysisReport,
  getCostCenters,
} from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "مراكز التكلفة",
};

export default async function CostCentersPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">مراكز التكلفة</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const canManage = hasTenantPermission(
    session,
    "accounting.cost_centers.manage"
  );
  const canViewReports = hasTenantPermission(
    session,
    "accounting.reports.read"
  );

  const [costCenters, analysis] = await Promise.all([
    getCostCenters(tenant.id),
    canViewReports
      ? getCostCenterAnalysisReport(tenant.id, {
          branchId:
            session.activeBranchId !== "all" ? session.activeBranchId : null,
        })
      : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          مراكز التكلفة وتحليلها — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          تُدار مراكز التكلفة كبُعد تحليلي منفصل عن الفروع لقياس المصروفات
          والإيرادات بدقة.
        </p>
      </div>

      <AccountingSubNav />

      <CostCentersManager
        costCenters={costCenters}
        analysis={analysis}
        currencyCode={tenant.currency_code}
        canManage={canManage}
      />
    </div>
  );
}
