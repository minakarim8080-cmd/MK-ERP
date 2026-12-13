import type { Metadata } from "next";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { FieldOpsWorkbench } from "@/components/wave9/FieldOpsWorkbench";
import {
  getSessionContext,
  hasTenantPermission,
  isModuleEnabled,
} from "@/lib/auth/session-context";
import { getFieldOpsWorkbenchData } from "@/lib/wave9/queries";

export const metadata: Metadata = {
  title: "تتبع المناديب والزيارات الميدانية (GPS) | MK ERP",
};

export default async function FieldOpsPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant || !session.user) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          تتبع المناديب والزيارات الميدانية (GPS)
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!isModuleEnabled(session, "field_ops")) {
    return (
      <Card className="p-6 text-sm text-amber-700">
        وحدة تتبع المناديب معطّلة حاليًا لهذه الشركة. يمكنك تفعيلها من إعدادات الوحدات.
      </Card>
    );
  }

  if (
    !hasTenantPermission(session, "field_ops.read") &&
    !hasTenantPermission(session, "field_ops.checkin")
  ) {
    return <AccessStateNotice variant="permission_denied" />;
  }

  const tenant = session.activeTenant;
  const data = await getFieldOpsWorkbenchData(tenant.id, session.activeBranchId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <ErpAppIcon app="field_ops" size="md" tile />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
              تتبع المناديب والزيارات الميدانية (GPS) — {tenant.name}
            </h1>
            <Badge variant="brand">Live Radar + Haversine Geofence + Shifts</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            متابعة مواقع المناديب الحية، مسارات الحركة، التحقق الجغرافي عند وصول العميل، وإعدادات التتبع والنطاق المسموح.
          </p>
        </div>
      </div>

      {!data.migrationReady ? (
        <Card className="border-amber-200 bg-amber-50 p-5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          جداول وحدة تتبع المناديب لم تُثبّت بعد في قاعدة البيانات. يرجى تشغيل الملف{" "}
          <code className="font-mono font-bold">supabase/APPLY_WAVE9_BI_ALERTS_FIELD_OPS.sql</code>{" "}
          في Supabase SQL Editor لتفعيل الوحدة بالكامل.
        </Card>
      ) : (
        <FieldOpsWorkbench
          initialTab="radar"
          currencyCode={tenant.currency_code}
          currentUserId={session.user.id}
          initialSettings={data.settings}
          initialReps={data.reps}
          initialVisits={data.visits}
          initialPings={data.pings}
          initialCustomers={data.customers}
          employees={data.employees}
          branches={data.branches}
          members={data.members}
          recentSalesInvoices={data.recentSalesInvoices}
          canCheckin={hasTenantPermission(session, "field_ops.checkin")}
          canManage={hasTenantPermission(session, "field_ops.manage")}
        />
      )}
    </div>
  );
}
