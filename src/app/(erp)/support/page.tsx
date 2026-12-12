import type { Metadata } from "next";
import { SupportHelpdeskWorkbench } from "@/components/support/SupportHelpdeskWorkbench";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
  isModuleEnabled,
} from "@/lib/auth/session-context";
import { getSupportHelpdeskData } from "@/lib/wave5/queries";

export const metadata: Metadata = {
  title: "خدمة العملاء وتذاكر الدعم (SLA) | MK ERP",
};

export default async function SupportPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          خدمة العملاء وتذاكر الدعم الفني
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!isModuleEnabled(session, "support")) {
    return (
      <Card className="p-6 text-sm text-amber-700">
        وحدة خدمة العملاء معطّلة حاليًا لهذه الشركة. يمكن تفعيلها من إعدادات الوحدات.
      </Card>
    );
  }

  if (!hasTenantPermission(session, "support.read")) {
    return <AccessStateNotice variant="permission_denied" />;
  }

  const tenant = session.activeTenant;
  const data = await getSupportHelpdeskData(tenant.id, session.activeBranchId);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            خدمة العملاء وتذاكر الدعم الفني (Helpdesk & SLA) — {tenant.name}
          </h1>
          <Badge variant="brand">Tickets + Automated SLA Deadlines</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إدارة طلبات وشكاوى العملاء، تعيين الموظفين، ومراقبة التزامات مستوى الخدمة SLA لحظيًا.
        </p>
      </div>

      <SupportHelpdeskWorkbench
        tickets={data.tickets}
        customers={data.customers}
        projects={data.projects}
        employees={data.employees}
        branches={data.branches}
        activeBranchId={session.activeBranchId}
        canManage={hasTenantPermission(session, "support.manage")}
      />
    </div>
  );
}
