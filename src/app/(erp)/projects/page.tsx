import type { Metadata } from "next";
import { ProjectsWorkbench } from "@/components/projects/ProjectsWorkbench";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
  isModuleEnabled,
} from "@/lib/auth/session-context";
import { getProjectsWorkbenchData } from "@/lib/wave5/queries";

export const metadata: Metadata = {
  title: "إدارة المشاريع وساعات العمل | MK ERP",
};

export default async function ProjectsPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          إدارة المشاريع والمهام وساعات العمل
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!isModuleEnabled(session, "projects")) {
    return (
      <Card className="p-6 text-sm text-amber-700">
        وحدة إدارة المشاريع معطّلة حاليًا لهذه الشركة. يمكن تفعيلها من إعدادات الوحدات.
      </Card>
    );
  }

  if (!hasTenantPermission(session, "projects.read")) {
    return <AccessStateNotice variant="permission_denied" />;
  }

  const tenant = session.activeTenant;
  const data = await getProjectsWorkbenchData(tenant.id, session.activeBranchId);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            إدارة المشاريع والمهام وساعات العمل — {tenant.name}
          </h1>
          <Badge variant="brand">Projects + Timesheets + Direct Invoicing</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          تتبع مراحل التنفيذ، تكاليف العمالة الفعلية، وتسجيل الساعات وتحويلها مباشرة إلى فواتير مبيعات.
        </p>
      </div>

      <ProjectsWorkbench
        projects={data.projects}
        tasks={data.tasks}
        timesheets={data.timesheets}
        customers={data.customers}
        employees={data.employees}
        branches={data.branches}
        costCenters={data.costCenters}
        accounts={data.accounts}
        serviceItems={data.serviceItems}
        currencyCode={tenant.currency_code}
        activeBranchId={session.activeBranchId}
        canManage={hasTenantPermission(session, "projects.manage")}
        canBill={
          hasTenantPermission(session, "projects.bill") &&
          hasTenantPermission(session, "sales.create")
        }
      />
    </div>
  );
}
