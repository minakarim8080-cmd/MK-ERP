import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OnboardingWizard } from "@/components/onboarding/OnboardingWizard";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getSessionContext } from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { SubscriptionPlanRecord } from "@/types";

export const metadata: Metadata = {
  title: "تأسيس شركة جديدة | MK ERP",
};

export default async function OnboardingPage() {
  const session = await getSessionContext();

  if (!session.isConfigured) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          تأسيس شركة جديدة على MK ERP
        </h1>
        <SetupNoticeBanner isConfigured={false} />
      </div>
    );
  }

  if (!session.isAuthenticated || !session.user) {
    redirect("/login");
  }

  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("subscription_plans")
    .select(
      "id, code, name, name_ar, description_ar, max_branches, max_users, trial_days, monthly_price_egp, annual_price_egp, currency_code, grace_period_days, allowed_modules, features, is_active"
    )
    .eq("is_active", true)
    .order("max_branches", { ascending: true });

  const plans = (data ?? []) as SubscriptionPlanRecord[];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          تأسيس شركة جديدة (Self-Service SaaS Onboarding)
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          أنشئ مساحة عمل مستقلة لشركتك مع الأدوار القياسية (RBAC) والفرع الرئيسي
          وفترة تجريبية فورية.
        </p>
      </div>

      <OnboardingWizard plans={plans} userEmail={session.user.email} />
    </div>
  );
}
