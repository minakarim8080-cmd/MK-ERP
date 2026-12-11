import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Boxes,
  ChartNoAxesCombined,
  Crown,
  Database,
  FileClock,
  Landmark,
  Layers3,
  ShieldCheck,
  TrendingUp,
  Truck,
  Users,
} from "lucide-react";
import { BranchPerformance } from "@/components/dashboard/BranchPerformance";
import {
  KpiGrid,
  type FoundationStatCard,
} from "@/components/dashboard/KpiGrid";
import { RecentTransactionsTable } from "@/components/dashboard/RecentTransactionsTable";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AuditLogRecord,
  ExecutiveDashboardKpis,
  ResolvedSessionContext,
} from "@/types";

const SUBSCRIPTION_LABELS: Record<string, string> = {
  trial: "فترة تجريبية",
  active: "نشط",
  past_due: "متأخر السداد",
  grace_period: "مهلة سماح",
  suspended: "موقوف",
  canceled: "ملغى",
  archived: "مؤرشف",
};

const ACTIVE_ERP_MODULES = [
  { label: "نقاط البيع السريعة (POS)", href: "/pos" },
  { label: "المبيعات والفوترة", href: "/sales/new" },
  { label: "المشتريات والتوريدات", href: "/purchases/new" },
  { label: "المخزون والمستودعات (IAS 2)", href: "/inventory" },
  { label: "المصروفات التشغيلية", href: "/expenses" },
  { label: "الخزائن والبنوك", href: "/treasury" },
  { label: "التقارير المالية (IFRS)", href: "/reports" },
];

interface DashboardViewProps {
  session: ResolvedSessionContext;
  membersCount: number;
  rolesCount: number;
  recentLogs: AuditLogRecord[];
  kpis: ExecutiveDashboardKpis;
}

export function DashboardView({
  session,
  membersCount,
  rolesCount,
  recentLogs,
  kpis,
}: DashboardViewProps) {
  if (!session.isConfigured) {
    return (
      <div className="space-y-6">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              منصة MK ERP — تأسيس البنية متعددة المستأجرين
            </h1>
            <Badge variant="brand">Multi-Tenant SaaS</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            منصة ERP سحابية تجارية متعددة الشركات بعزل كامل عبر Supabase
            PostgreSQL وRow Level Security.
          </p>
        </div>

        <SetupNoticeBanner isConfigured={false} />

        <Card>
          <CardHeader
            title="خطوات تفعيل البيئة الحقيقية"
            subtitle="تم إزالة جميع البيانات المالية الوهمية لضمان نظافة البنية الإنتاجية"
            action={
              <Database className="h-4 w-4 text-slate-400" aria-hidden="true" />
            }
          />
          <ol className="space-y-3 p-5 text-sm text-slate-700 dark:text-slate-300">
            <li className="rounded-lg border border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/50">
              <strong>1. إعداد مفاتيح Supabase:</strong> انسخ{" "}
              <code className="font-mono text-xs">.env.example</code> إلى{" "}
              <code className="font-mono text-xs">.env.local</code> وأضف مفاتيح
              مشروعك.
            </li>
          </ol>
        </Card>
      </div>
    );
  }

  if (!session.activeTenant || !session.activeMembership) {
    return (
      <div className="space-y-6">
        <Card className="p-8 text-center">
          <ShieldCheck className="mx-auto h-10 w-10 text-brand-600" />
          <h1 className="mt-4 text-xl font-bold text-slate-900 dark:text-slate-100">
            حسابك غير مرتبط بشركة نشطة حتى الآن
          </h1>
          <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600 dark:text-slate-400">
            تم التحقق من هويتك عبر Supabase Auth، لكن لم يتم تعيين عضوية نشطة
            لك داخل أي شركة (Tenant) بعد. تواصل مع مدير شركتك أو مسؤول منصة MK
            ERP.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/onboarding"
              className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-800"
            >
              <span>إنشاء شركتك الآن وبدء الفترة التجريبية</span>
            </Link>
            {session.isPlatformAdmin ? (
              <Link
                href="/platform"
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-800"
              >
                <Crown className="h-4 w-4" />
                <span>الانتقال إلى لوحة إدارة منصة MK ERP</span>
              </Link>
            ) : null}
          </div>
        </Card>
      </div>
    );
  }

  const tenant = session.activeTenant;
  const currency = tenant.currency_code;
  const canManageBranches =
    session.activeMembership.permissions.includes("branches.manage");

  const stats: FoundationStatCard[] = [
    {
      id: "branches",
      title: "الفروع المصرح بها",
      value: `${session.branches.length} / ${tenant.max_branches}`,
      subtitle: "الحد الأقصى للفروع حسب الباقة الحالية",
      accent: "brand",
    },
    {
      id: "members",
      title: "المستخدمون والعضويات",
      value: `${membersCount} / ${tenant.max_users}`,
      subtitle: "إجمالي العضويات النشطة داخل الشركة",
      accent: "emerald",
    },
    {
      id: "roles",
      title: "الأدوار الوظيفية (RBAC)",
      value: `${rolesCount}`,
      subtitle: `دورك الحالي: ${session.activeMembership.roleNameAr}`,
      accent: "slate",
    },
    {
      id: "plan",
      title: "حالة الاشتراك والباقة",
      value:
        SUBSCRIPTION_LABELS[tenant.subscription_status] ??
        tenant.subscription_status,
      subtitle: tenant.plan?.name_ar ?? "باقة MK ERP",
      accent: tenant.subscription_status === "active" ? "emerald" : "amber",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {tenant.name}
            </h1>
            <Badge variant="brand">MK ERP</Badge>
            <Badge variant="slate">{currency}</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {tenant.legal_name ? `${tenant.legal_name} — ` : ""}
            النطاق الحالي:{" "}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {session.activeBranchId === "all"
                ? "جميع فروع الشركة"
                : session.activeBranch?.name_ar || session.activeBranch?.name}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/reports"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <ChartNoAxesCombined className="h-3.5 w-3.5" />
            <span>التقارير المالية IFRS</span>
          </Link>
          {canManageBranches ? (
            <Link
              href="/settings/branches"
              className="rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-800"
            >
              إدارة الفروع
            </Link>
          ) : null}
        </div>
      </div>

      {/* Live Financial & Operational KPIs (100% Real DB Records) */}
      <section aria-label="المؤشرات المالية الفورية" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>السيولة بالخزائن والبنوك</span>
            <Landmark className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(kpis.cash_and_bank_balance, currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">رصيد فعلي من الأستاذ العام</p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>صافي الربح التشغيلي</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMoney(kpis.net_profit, currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            إيراد {formatMoney(kpis.total_revenue, currency)} • مصروف{" "}
            {formatMoney(kpis.total_expenses, currency)}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>ذمم العملاء / الموردين</span>
            <Users className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(kpis.total_receivables, currency)}
          </p>
          <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-400">
            <Truck className="h-3 w-3" />
            <span>موردون: {formatMoney(kpis.total_payables, currency)}</span>
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>قيمة المخزون (IAS 2 WAC)</span>
            <Boxes className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(kpis.inventory_value, currency)}
          </p>
          <div className="mt-1 flex items-center gap-3 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <AlertTriangle className="h-3 w-3 text-rose-500" />
              نواقص: {kpis.low_stock_count}
            </span>
            <span className="inline-flex items-center gap-1">
              <FileClock className="h-3 w-3 text-amber-500" />
              مسودات: {kpis.pending_drafts_count}
            </span>
          </div>
        </Card>
      </section>

      <KpiGrid stats={stats} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-6 xl:col-span-8">
          <RecentTransactionsTable logs={recentLogs} />
        </div>

        <div className="space-y-6 xl:col-span-4">
          <BranchPerformance
            branches={session.branches}
            activeBranchId={session.activeBranchId}
            canManageBranches={canManageBranches}
          />

          <Card>
            <CardHeader
              title="وحدات MK ERP النشطة"
              subtitle="وصول سريع لكافة الوحدات التشغيلية والمالية"
              action={
                <Layers3
                  className="h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
              }
            />
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {ACTIVE_ERP_MODULES.map((mod) => (
                <Link
                  key={mod.href}
                  href={mod.href}
                  className="flex items-center justify-between px-5 py-3 text-sm text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <span className="font-medium">{mod.label}</span>
                  <ArrowLeft className="h-4 w-4 text-slate-400" />
                </Link>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
