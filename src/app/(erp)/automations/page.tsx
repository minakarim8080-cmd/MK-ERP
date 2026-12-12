import type { Metadata } from "next";
import { AutomationsWorkbench } from "@/components/automations/AutomationsWorkbench";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getAutomationsWorkbenchData } from "@/lib/automations/queries";

export const metadata: Metadata = {
  title: "الأتمتة والفواتير المتكررة | MK ERP",
};

export default async function AutomationsPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          الأتمتة والفواتير والقيود المتكررة
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!hasTenantPermission(session, "automations.read")) {
    return <AccessStateNotice variant="permission_denied" />;
  }

  const tenant = session.activeTenant;
  const data = await getAutomationsWorkbenchData(
    tenant.id,
    session.activeBranchId
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          الأتمتة والفواتير والقيود المتكررة — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          جدولة عقود المبيعات المتكررة، الإيجارات، والاستحقاقات الشهرية مع
          الترحيل التلقائي ومنع التكرار.
        </p>
      </div>

      <AutomationsWorkbench
        templates={data.templates}
        executionLogs={data.executionLogs}
        accounts={data.accounts}
        customers={data.customers}
        items={data.items}
        warehouses={data.warehouses}
        branches={data.branches}
        costCenters={data.costCenters}
        currencyCode={tenant.currency_code}
        activeBranchId={session.activeBranchId}
        canManage={hasTenantPermission(session, "automations.manage")}
        isTenantWritable={session.isTenantWritable}
      />
    </div>
  );
}
