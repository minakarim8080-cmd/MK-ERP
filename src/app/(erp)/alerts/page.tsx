import type { Metadata } from "next";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { AlertsRemindersWorkbench } from "@/components/wave9/AlertsRemindersWorkbench";
import {
  getSessionContext,
  hasTenantPermission,
  isModuleEnabled,
} from "@/lib/auth/session-context";
import { getAlertsRemindersWorkbenchData } from "@/lib/wave9/queries";

export const metadata: Metadata = {
  title: "التنبيهات والتذكيرات الذكية | MK ERP",
};

export default async function AlertsPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant || !session.user) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          التنبيهات والتذكيرات الذكية
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!isModuleEnabled(session, "alerts")) {
    return (
      <Card className="p-6 text-sm text-amber-700">
        وحدة التنبيهات والتذكيرات الذكية معطّلة حاليًا لهذه الشركة. يمكنك تفعيلها من إعدادات الوحدات.
      </Card>
    );
  }

  if (!hasTenantPermission(session, "alerts.read")) {
    return <AccessStateNotice variant="permission_denied" />;
  }

  const tenant = session.activeTenant;
  const data = await getAlertsRemindersWorkbenchData(tenant.id, session.user.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <ErpAppIcon app="alerts" size="md" tile />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
              التنبيهات والتذكيرات الذكية — {tenant.name}
            </h1>
            <Badge variant="brand">Custom Rules + Reminders + Quiet Hours</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            تخصيص قواعد الإنذار المبكر للمخزون والذمم والاعتمادات والـ SLA، وجدولة التذكيرات المتكررة وتفضيلات التنبيه.
          </p>
        </div>
      </div>

      {!data.migrationReady ? (
        <Card className="border-amber-200 bg-amber-50 p-5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          جداول وحدة التنبيهات والتذكيرات الذكية لم تُثبّت بعد في قاعدة البيانات. يرجى تشغيل الملف{" "}
          <code className="font-mono font-bold">supabase/APPLY_WAVE9_BI_ALERTS_FIELD_OPS.sql</code>{" "}
          في Supabase SQL Editor لتفعيل الوحدة بالكامل.
        </Card>
      ) : (
        <AlertsRemindersWorkbench
          initialNotifications={data.notifications}
          initialRules={data.rules}
          initialReminders={data.reminders}
          initialPreferences={data.preferences}
          members={data.members}
          canManageRules={hasTenantPermission(session, "alerts.manage")}
        />
      )}
    </div>
  );
}
