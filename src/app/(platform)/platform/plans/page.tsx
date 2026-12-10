import type { Metadata } from "next";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import {
  getPlatformTenantUsage,
  getSubscriptionEvents,
} from "@/lib/platform/queries";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { SubscriptionPlanRecord } from "@/types";

export const metadata: Metadata = {
  title: "باقات الاشتراك | إدارة المنصة",
};

export default async function PlatformPlansPage() {
  if (!isSupabaseConfigured()) return null;

  const supabase = await createSupabaseServerClient();
  const [plansRes, usageRows, events] = await Promise.all([
    supabase
      .from("subscription_plans")
      .select(
        "id, code, name, name_ar, description_ar, max_branches, max_users, trial_days, monthly_price_egp, features, is_active"
      )
      .order("max_branches", { ascending: true }),
    getPlatformTenantUsage(),
    getSubscriptionEvents(20),
  ]);

  const plans = (plansRes.data ?? []) as SubscriptionPlanRecord[];

  const tenantCountsByPlan = new Map<
    string,
    { total: number; active: number; trial: number }
  >();
  for (const row of usageRows) {
    if (!row.plan_id) continue;
    const prev = tenantCountsByPlan.get(row.plan_id) ?? {
      total: 0,
      active: 0,
      trial: 0,
    };
    prev.total += 1;
    if (row.subscription_status === "active") prev.active += 1;
    if (row.subscription_status === "trial") prev.trial += 1;
    tenantCountsByPlan.set(row.plan_id, prev);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          باقات الاشتراك وحدود الاستخدام (SaaS Readiness)
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          توزيع الشركات المشتركة على كل باقة، حدود الفروع والمستخدمين، وسجل
          التغييرات التاريخي للاشتراكات.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {plans.map((plan) => {
          const counts = tenantCountsByPlan.get(plan.id) ?? {
            total: 0,
            active: 0,
            trial: 0,
          };
          return (
            <Card key={plan.id}>
              <CardHeader
                title={plan.name_ar}
                subtitle={plan.name}
                action={<Badge variant="brand">{plan.code}</Badge>}
              />
              <div className="space-y-3 p-5 text-sm">
                {plan.description_ar ? (
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {plan.description_ar}
                  </p>
                ) : null}
                <dl className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                  <div className="flex justify-between py-2">
                    <dt className="text-slate-500">الشركات المشتركة</dt>
                    <dd className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                      {counts.total} ({counts.active} نشط / {counts.trial} تجريبي)
                    </dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-slate-500">الحد الأقصى للفروع</dt>
                    <dd className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      {plan.max_branches}
                    </dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-slate-500">الحد الأقصى للمستخدمين</dt>
                    <dd className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      {plan.max_users}
                    </dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-slate-500">مدة الفترة التجريبية</dt>
                    <dd className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      {plan.trial_days} يوم
                    </dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-slate-500">السعر الشهري المرجعي</dt>
                    <dd className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      {Number(plan.monthly_price_egp ?? 0).toFixed(2)} EGP
                    </dd>
                  </div>
                </dl>
              </div>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader
          title="سجل تغييرات الباقات والاشتراكات"
          subtitle="آخر 20 حدث اشتراك مسجل على مستوى منصة MK ERP"
        />
        {events.length === 0 ? (
          <p className="p-6 text-center text-xs text-slate-500">
            لا توجد أحداث مسجلة بعد.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                  <th className="px-5 py-3">الشركة</th>
                  <th className="px-4 py-3">الحدث</th>
                  <th className="px-4 py-3">الباقة</th>
                  <th className="px-4 py-3">الانتقال</th>
                  <th className="px-4 py-3">الحدود</th>
                  <th className="px-5 py-3">التاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {events.map((ev) => (
                  <tr key={ev.id}>
                    <td className="px-5 py-3 font-semibold text-slate-900 dark:text-slate-100">
                      {ev.tenant_name}
                    </td>
                    <td className="px-4 py-3 font-mono text-indigo-700 dark:text-indigo-300">
                      {ev.event_type}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {ev.plan_name_ar ?? "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                      {ev.previous_status ? `${ev.previous_status} → ` : ""}
                      {ev.new_status ?? "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                      {ev.max_branches_snapshot ?? "-"} فروع /{" "}
                      {ev.max_users_snapshot ?? "-"} مستخدم
                    </td>
                    <td className="px-5 py-3 font-mono text-slate-500">
                      {new Date(ev.created_at).toLocaleDateString("ar-EG")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
