import type { Metadata } from "next";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { MaintenanceWorkbench } from "@/components/wave7/MaintenanceWorkbench";
import {
  getSessionContext,
  hasTenantPermission,
  isModuleEnabled,
} from "@/lib/auth/session-context";
import { getMaintenanceWorkbenchData } from "@/lib/wave7/queries";

export const metadata: Metadata = {
  title: "الصيانة وإدارة المعدات | MK ERP",
};

export default async function MaintenancePage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          الصيانة وإدارة المعدات
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!isModuleEnabled(session, "maintenance")) {
    return (
      <Card className="p-6 text-sm text-amber-700">
        وحدة الصيانة معطّلة حاليًا لهذه الشركة. يمكنك تفعيلها من إعدادات الوحدات.
      </Card>
    );
  }

  if (!hasTenantPermission(session, "maintenance.read")) {
    return <AccessStateNotice variant="permission_denied" />;
  }

  const tenant = session.activeTenant;
  const data = await getMaintenanceWorkbenchData(tenant.id, session.activeBranchId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <ErpAppIcon app="maintenance" size="md" tile />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              الصيانة وإدارة المعدات — {tenant.name}
            </h1>
            <Badge variant="brand">Preventive & Corrective CMMS</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            متابعة الماكينات والأصول، جدولة الصيانة الدورية، وحساب ساعات التوقف وقطع الغيار.
          </p>
        </div>
      </div>

      {!data.migrationReady ? (
        <Card className="border-amber-200 bg-amber-50 p-5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          جداول وحدة الصيانة لم تُثبّت بعد. يرجى تشغيل الملف{" "}
          <code className="font-mono font-bold">supabase/APPLY_WAVE7_ENTERPRISE_SUITE.sql</code>{" "}
          في Supabase SQL Editor.
        </Card>
      ) : (
        <MaintenanceWorkbench
          equipment={data.equipment}
          requests={data.requests}
          employees={data.employees}
          branches={data.branches}
          assets={data.assets}
          workCenters={data.workCenters}
          currencyCode={tenant.currency_code}
          activeBranchId={session.activeBranchId}
          canManage={hasTenantPermission(session, "maintenance.manage")}
        />
      )}
    </div>
  );
}
