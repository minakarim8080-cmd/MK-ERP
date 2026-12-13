import type { Metadata } from "next";
import Link from "next/link";
import { PlatformTenantCockpit } from "@/components/platform-admin/PlatformTenantCockpit";
import { Card } from "@/components/ui/Card";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPlatformTenantCockpitData } from "@/lib/wave10/queries";
import type { SubscriptionPlanRecord } from "@/types";

export const metadata: Metadata = {
  title: "لوحة التحكم 360° للشركة | إدارة المنصة",
};

export default async function PlatformTenantDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!isSupabaseConfigured()) return null;
  const { id } = await params;

  const supabase = await createSupabaseServerClient();
  const [cockpit, plansRes] = await Promise.all([
    getPlatformTenantCockpitData(id),
    supabase
      .from("subscription_plans")
      .select(
        "id, code, name, name_ar, description_ar, max_branches, max_users, trial_days, monthly_price_egp, annual_price_egp, currency_code, billing_interval, grace_period_days, allowed_modules, version_number, features, is_active"
      )
      .order("max_branches", { ascending: true }),
  ]);

  if (!cockpit) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
          تعذّر تحميل بيانات الشركة المطلوبة أو لم يتم تنفيذ ملف قاعدة البيانات Wave 10 بعد.
        </p>
        <p className="mt-2 text-xs text-slate-500">
          تأكد من تشغيل <code className="font-mono">supabase/APPLY_WAVE10_MSHUB_PLATFORM_CONTRACTS.sql</code> في Supabase SQL Editor.
        </p>
        <Link
          href="/platform/tenants"
          className="mt-4 inline-block rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white"
        >
          العودة لقائمة الشركات
        </Link>
      </Card>
    );
  }

  return (
    <PlatformTenantCockpit
      cockpit={cockpit}
      plans={(plansRes.data ?? []) as SubscriptionPlanRecord[]}
    />
  );
}
