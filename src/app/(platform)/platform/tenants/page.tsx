import type { Metadata } from "next";
import { TenantsManager } from "@/components/platform-admin/TenantsManager";
import { getPlatformTenantUsage } from "@/lib/platform/queries";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { SubscriptionPlanRecord } from "@/types";

export const metadata: Metadata = {
  title: "الشركات المشتركة | إدارة المنصة",
};

export default async function PlatformTenantsPage() {
  if (!isSupabaseConfigured()) return null;

  const supabase = await createSupabaseServerClient();

  const [usageRows, plansRes] = await Promise.all([
    getPlatformTenantUsage(),
    supabase
      .from("subscription_plans")
      .select(
        "id, code, name, name_ar, description_ar, max_branches, max_users, trial_days, monthly_price_egp, annual_price_egp, currency_code, billing_interval, grace_period_days, allowed_modules, version_number, features, is_active"
      )
      .order("max_branches", { ascending: true }),
  ]);

  const plans = (plansRes.data ?? []) as SubscriptionPlanRecord[];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          إدارة الشركات المشتركة والاشتراكات (Tenants)
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          متابعة الاستخدام الفعلي لكل شركة، إدارة الباقات وحالات الاشتراك، وتأسيس
          شركات جديدة ديناميكيًا.
        </p>
      </div>

      <TenantsManager tenants={usageRows} plans={plans} />
    </div>
  );
}
