import type { Metadata } from "next";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { IntegrationsHubWorkbench } from "@/components/settings/IntegrationsHubWorkbench";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getIntegrationsHubData } from "@/lib/integrations/queries";
import { getTreasuryAccounts } from "@/lib/treasury/queries";

export const metadata: Metadata = {
  title: "مركز الربط الخارجي وبوابات الدفع | MK ERP",
};

export default async function ExternalIntegrationsSettingsPage() {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">مركز الربط الخارجي وبوابات الدفع</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const canRead = hasTenantPermission(session, "integrations.read");
  const canManage = hasTenantPermission(session, "integrations.manage");

  if (!canRead && !canManage) {
    return (
      <AccessStateNotice
        variant="permission_denied"
        title="صلاحية غير متاحة"
        description="يتطلب استعراض إعدادات بوابات الدفع والربط الخارجي صلاحية integrations.read."
      />
    );
  }

  const [hub, treasuryAccounts] = await Promise.all([
    getIntegrationsHubData(session.activeTenant.id),
    getTreasuryAccounts(session.activeTenant.id),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          مركز الربط الخارجي وبوابات الدفع والتواصل — {session.activeTenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          فعّل فقط ما تحتاجه شركتك: روابط الدفع الإلكتروني للفواتير، إرسال البريد، واتساب للأعمال، توقيع ETA الحي، والأرشيف السحابي.
        </p>
      </div>

      <IntegrationsHubWorkbench
        migrationReady={hub.migrationReady}
        integrations={hub.integrations}
        dispatchLogs={hub.dispatchLogs}
        treasuryAccounts={treasuryAccounts}
        canManage={canManage}
      />
    </div>
  );
}
