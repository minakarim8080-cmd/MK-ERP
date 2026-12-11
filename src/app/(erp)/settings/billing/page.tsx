import type { Metadata } from "next";
import { TenantBillingPortal } from "@/components/settings/TenantBillingPortal";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getTenantBillingPortalData } from "@/lib/billing/queries";

export const metadata: Metadata = {
  title: "الاشتراك والفوترة | MK ERP",
};

export default async function TenantBillingPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string }>;
}) {
  const [session, sp] = await Promise.all([getSessionContext(), searchParams]);

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          الاشتراك والفوترة
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const canView =
    hasTenantPermission(session, "tenant.read") || session.isPlatformAdmin;
  if (!canView) {
    return (
      <Card className="p-6 text-sm text-rose-700">
        ليست لديك صلاحية عرض بيانات الاشتراك والفوترة (
        <code className="font-mono text-xs">tenant.read</code>).
      </Card>
    );
  }

  const canManageBilling =
    hasTenantPermission(session, "tenant.settings.manage") ||
    session.platformAdminRole === "super_admin" ||
    session.platformAdminRole === "billing_admin";

  const billingData = await getTenantBillingPortalData(session.activeTenant.id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          الاشتراك والفوترة — {session.activeTenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إدارة باقة الاشتراك واستهلاك الحدود والترقية بالتسوية التناسبية وسجل
          الفواتير والدفع التجريبي الآمن.
        </p>
      </div>

      <TenantBillingPortal
        tenant={session.activeTenant}
        data={billingData}
        enabledModulesCount={session.enabledModules.length}
        canManageBilling={canManageBilling}
        welcome={sp?.welcome === "1"}
      />
    </div>
  );
}
