import type { Metadata } from "next";
import { PlatformPlansManager } from "@/components/platform-admin/PlatformPlansManager";
import { getSessionContext } from "@/lib/auth/session-context";
import { getPlatformPlansAndBillingData } from "@/lib/billing/queries";
import {
  getPlatformTenantUsage,
  getSubscriptionEvents,
} from "@/lib/platform/queries";
import { isSupabaseConfigured } from "@/lib/supabase/client";

export const metadata: Metadata = {
  title: "الباقات والفوترة | إدارة المنصة",
};

export default async function PlatformPlansPage() {
  if (!isSupabaseConfigured()) return null;

  const [session, billingData, usageRows, subscriptionEvents] =
    await Promise.all([
      getSessionContext(),
      getPlatformPlansAndBillingData(),
      getPlatformTenantUsage(),
      getSubscriptionEvents(25),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          الباقات، التسعير، وفوترة المنصة (SaaS Billing & Plans)
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إدارة كتالوج الباقات والحدود وإصدارات التسعير التاريخية، مراقبة الإيرادات
          المتكررة والتحصيل، وسجل Webhooks الآمن.
        </p>
      </div>

      <PlatformPlansManager
        adminRole={session.platformAdminRole ?? "support_admin"}
        plans={billingData.plans}
        versions={billingData.versions}
        invoices={billingData.invoices}
        webhookEvents={billingData.webhookEvents}
        overview={billingData.overview}
        usageRows={usageRows}
        subscriptionEvents={subscriptionEvents}
      />
    </div>
  );
}
