import type { Metadata } from "next";
import Link from "next/link";
import {
  Activity,
  Building2,
  CreditCard,
  Database,
  GitBranch,
  Lock,
  ShieldCheck,
  Users,
} from "lucide-react";
import { RecentTransactionsTable } from "@/components/dashboard/RecentTransactionsTable";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import {
  getPlatformBillingOverview,
  getPlatformSystemHealth,
  getSubscriptionEvents,
} from "@/lib/platform/queries";
import { formatMoney } from "@/lib/accounting/format";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AuditLogRecord } from "@/types";

export const metadata: Metadata = {
  title: "إدارة منصة MK ERP",
};

const EVENT_LABELS: Record<string, string> = {
  trial_started: "بدء فترة تجريبية",
  plan_changed: "تغيير الباقة",
  status_changed: "تعديل الحالة",
  quota_adjusted: "تعديل الحدود",
  renewed: "تجديد / تفعيل",
  suspended: "إيقاف مؤقت",
  checkout_started: "بدء دفع",
  checkout_completed: "اكتمال دفع",
  payment_failed: "فشل سداد",
  grace_started: "بدء مهلة سماح",
  canceled: "إلغاء اشتراك",
  reactivated: "إعادة تفعيل",
  invoice_issued: "إصدار فاتورة",
  refunded: "استرداد",
};

export default async function PlatformOverviewPage() {
  if (!isSupabaseConfigured()) return null;

  const supabase = await createSupabaseServerClient();

  const [health, billingOverview, subEvents, plansRes, auditRes] =
    await Promise.all([
      getPlatformSystemHealth(),
      getPlatformBillingOverview(),
      getSubscriptionEvents(8),
      supabase
        .from("subscription_plans")
        .select("id", { count: "exact", head: true }),
      supabase
        .from("audit_logs")
        .select(
          "id, tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata, created_at"
        )
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

  const dbSizeMb = health
    ? (health.db_size_bytes / (1024 * 1024)).toFixed(2)
    : "0.00";
  const rlsPct =
    health && health.total_tables > 0
      ? Math.round((health.rls_enabled_tables / health.total_tables) * 100)
      : 100;

  const cards = [
    {
      label: "إجمالي الشركات (Tenants)",
      value: health?.total_tenants ?? 0,
      sub: `نشط: ${health?.active_tenants ?? 0} • تجريبي: ${health?.trial_tenants ?? 0} • موقوف/متأخر: ${(health?.suspended_tenants ?? 0) + (health?.past_due_tenants ?? 0)}`,
      icon: Building2,
      href: "/platform/tenants",
    },
    {
      label: "الفروع والمستخدمون عبر المنصة",
      value: `${health?.total_branches ?? 0} فرع`,
      sub: `${health?.total_users ?? 0} حساب مستخدم نشط`,
      icon: GitBranch,
      href: "/platform/tenants",
    },
    {
      label: "حجم العمليات والرقابة",
      value: health?.total_posted_journals ?? 0,
      sub: `قيد محاسبي مرحّل • ${health?.total_audit_logs ?? 0} سجل تدقيق`,
      icon: Activity,
      href: "/platform/audit",
    },
    {
      label: "الإيراد الشهري المتكرر (MRR)",
      value: `${formatMoney(billingOverview?.mrr_egp ?? 0)} EGP`,
      sub: `التحصيل (30ي): ${formatMoney(billingOverview?.collected_30d_egp ?? 0)} • باقات: ${plansRes.count ?? 0}`,
      icon: CreditCard,
      href: "/platform/plans",
    },
  ];

  const recentLogs = (auditRes.data ?? []) as AuditLogRecord[];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            نظرة عامة على منصة MK ERP
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            بيئة حوكمة مستقلة لمالك المنصة: الشركات، الاشتراكات، صحة النظام،
            وسجل التدقيق العام.
          </p>
        </div>
        <Link
          href="/platform/tenants"
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800"
        >
          <Building2 className="h-4 w-4" />
          <span>إدارة الشركات والاشتراكات</span>
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Link key={card.label} href={card.href}>
              <Card className="p-5 transition-shadow hover:shadow-md">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-medium text-slate-500">
                      {card.label}
                    </p>
                    <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                      {card.value}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">{card.sub}</p>
                  </div>
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>

      {/* System Health & Security + Subscription Events */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader
            title="صحة النظام والعزل الأمني (System Health)"
            subtitle="فحص حي من PostgreSQL لجداول العزل وحجم البيانات"
            action={
              <Badge variant={rlsPct === 100 ? "emerald" : "rose"}>
                RLS {rlsPct}%
              </Badge>
            }
          />
          <div className="divide-y divide-slate-100 p-5 text-sm dark:divide-slate-800">
            <div className="flex items-center justify-between py-2.5">
              <span className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                الجداول المحمية بـ RLS
              </span>
              <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                {health?.rls_enabled_tables ?? 0} / {health?.total_tables ?? 0}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <Database className="h-4 w-4 text-indigo-600" />
                حجم قاعدة البيانات الفعلي
              </span>
              <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                {dbSizeMb} MB
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <Users className="h-4 w-4 text-brand-600" />
                توزيع الاشتراكات (نشط / تجريبي)
              </span>
              <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                {health?.active_tenants ?? 0} / {health?.trial_tenants ?? 0}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <Lock className="h-4 w-4 text-amber-600" />
                شركات موقوفة أو متأخرة السداد
              </span>
              <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                {(health?.suspended_tenants ?? 0) + (health?.past_due_tenants ?? 0)}
              </span>
            </div>
          </div>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader
            title="أحدث أحداث الاشتراكات والباقات"
            subtitle="سجل غير قابل للتعديل لترقيات الباقات وتغييرات الحالة"
            action={
              <Link
                href="/platform/plans"
                className="text-xs font-semibold text-indigo-700 hover:underline dark:text-indigo-300"
              >
                عرض الباقات
              </Link>
            }
          />
          {subEvents.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              لم يتم تسجيل أحداث اشتراكات بعد.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 px-5 py-2 dark:divide-slate-800">
              {subEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {ev.tenant_name} —{" "}
                      <span className="text-indigo-700 dark:text-indigo-300">
                        {EVENT_LABELS[ev.event_type] ?? ev.event_type}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {ev.previous_status ? `${ev.previous_status} ← ` : ""}
                      {ev.new_status ?? "—"}
                      {ev.plan_name_ar ? ` • ${ev.plan_name_ar}` : ""}
                      {ev.notes ? ` • ${ev.notes}` : ""}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {new Date(ev.created_at).toLocaleDateString("ar-EG")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <RecentTransactionsTable logs={recentLogs} showViewAll={false} />
    </div>
  );
}
