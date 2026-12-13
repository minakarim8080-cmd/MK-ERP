import Link from "next/link";
import {
  AlertTriangle,
  Boxes,
  Crown,
  Database,
  FileClock,
  Landmark,
  ShieldCheck,
  TrendingUp,
  Truck,
  Users,
} from "lucide-react";
import { BranchPerformance } from "@/components/dashboard/BranchPerformance";
import { HomeAppsWorkspace } from "@/components/dashboard/HomeAppsWorkspace";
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
            <li className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/50">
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
              className="inline-flex items-center gap-2 rounded-xl bg-brand-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-800"
            >
              <span>إنشاء شركتك الآن وبدء الفترة التجريبية</span>
            </Link>
            {session.isPlatformAdmin ? (
              <Link
                href="/platform"
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-800"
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

  const branchLabel =
    session.activeBranchId === "all"
      ? "جميع الفروع"
      : session.activeBranch?.name_ar || session.activeBranch?.name || "فرع";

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

  // Financial intelligence math + pure SVG donut segments
  const cashVal = Math.max(0, Number(kpis.cash_and_bank_balance || 0));
  const arVal = Math.max(0, Number(kpis.total_receivables || 0));
  const invVal = Math.max(0, Number(kpis.inventory_value || 0));
  const totalCurrentAssets = cashVal + arVal + invVal;

  const rev = Math.max(0, Number(kpis.total_revenue || 0));
  const exp = Math.max(0, Number(kpis.total_expenses || 0));
  const maxFlow = Math.max(rev, exp, 1);
  const netMarginPct = rev > 0 ? Math.round(((rev - exp) / rev) * 100) : 0;

  const liq = cashVal + arVal;
  const pay = Math.max(0, Number(kpis.total_payables || 0));
  const maxPos = Math.max(liq, pay, 1);
  const coverageRatio = pay > 0 ? (liq / pay).toFixed(2) : "∞";

  const ringRadius = 46;
  const ringCirc = 2 * Math.PI * ringRadius;
  const cashArc = totalCurrentAssets > 0 ? (cashVal / totalCurrentAssets) * ringCirc : 0;
  const arArc = totalCurrentAssets > 0 ? (arVal / totalCurrentAssets) * ringCirc : 0;
  const invArc = totalCurrentAssets > 0 ? (invVal / totalCurrentAssets) * ringCirc : 0;

  return (
    <div className="space-y-6">
      {/* Odoo-Style Floating White App Grid + Categorized Mega-Menu Workspace */}
      <HomeAppsWorkspace
        tenantName={tenant.name}
        currencyCode={currency}
        branchLabel={branchLabel}
      />

      {/* Flagship Financial KPI Cards */}
      <section aria-label="المؤشرات المالية الفورية" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="relative overflow-hidden p-5 transition-all hover:-translate-y-0.5 hover:shadow-card-hover">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-l from-teal-500 to-cyan-500" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                السيولة بالخزائن والبنوك
              </p>
              <p className="mt-2 font-mono text-xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                {formatMoney(kpis.cash_and_bank_balance, currency)}
              </p>
            </div>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-600 text-white shadow-md shadow-teal-500/20">
              <Landmark className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-[11px] text-slate-400">رصيد فعلي من الأستاذ العام</p>
        </Card>

        <Card className="relative overflow-hidden p-5 transition-all hover:-translate-y-0.5 hover:shadow-card-hover">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-l from-emerald-500 to-green-500" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                صافي الربح التشغيلي
              </p>
              <p className="mt-2 font-mono text-xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatMoney(kpis.net_profit, currency)}
              </p>
            </div>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-green-600 text-white shadow-md shadow-emerald-500/20">
              <TrendingUp className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-[11px] text-slate-400">
            إيراد {formatMoney(kpis.total_revenue, currency)} • مصروف{" "}
            {formatMoney(kpis.total_expenses, currency)}
          </p>
        </Card>

        <Card className="relative overflow-hidden p-5 transition-all hover:-translate-y-0.5 hover:shadow-card-hover">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-l from-indigo-500 to-violet-500" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                ذمم العملاء / الموردين
              </p>
              <p className="mt-2 font-mono text-xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                {formatMoney(kpis.total_receivables, currency)}
              </p>
            </div>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/20">
              <Users className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 flex items-center gap-1 text-[11px] text-slate-400">
            <Truck className="h-3 w-3" />
            <span>موردون: {formatMoney(kpis.total_payables, currency)}</span>
          </p>
        </Card>

        <Card className="relative overflow-hidden p-5 transition-all hover:-translate-y-0.5 hover:shadow-card-hover">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-l from-amber-500 to-orange-500" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                قيمة المخزون (IAS 2 WAC)
              </p>
              <p className="mt-2 font-mono text-xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                {formatMoney(kpis.inventory_value, currency)}
              </p>
            </div>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-md shadow-amber-500/20">
              <Boxes className="h-5 w-5" />
            </span>
          </div>
          <div className="mt-3 flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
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

      {/* Financial Intelligence Charts + Pure SVG Asset Composition Ring */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card className="p-5 xl:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                تحليل التدفق التشغيلي وتغطية الالتزامات
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                مقارنة مباشرة بين الإيرادات والمصروفات والمركز النقدي
              </p>
            </div>
            <Link
              href="/reports"
              className="text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400"
            >
              التقارير المالية الكاملة ←
            </Link>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                <span>الإيرادات مقابل المصروفات</span>
                <Badge variant={netMarginPct >= 0 ? "emerald" : "rose"}>
                  هامش {netMarginPct}%
                </Badge>
              </div>
              <div className="space-y-2.5">
                <div>
                  <div className="mb-1 flex justify-between text-xs text-slate-600 dark:text-slate-300">
                    <span>إيرادات الفترة</span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {formatMoney(rev, currency)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-l from-emerald-500 to-teal-500"
                      style={{ width: `${Math.min(100, Math.round((rev / maxFlow) * 100))}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs text-slate-600 dark:text-slate-300">
                    <span>مصروفات الفترة</span>
                    <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                      {formatMoney(exp, currency)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-l from-rose-500 to-orange-500"
                      style={{ width: `${Math.min(100, Math.round((exp / maxFlow) * 100))}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                <span>السيولة مقابل الموردين</span>
                <Badge variant="brand">تغطية {coverageRatio}x</Badge>
              </div>
              <div className="space-y-2.5">
                <div>
                  <div className="mb-1 flex justify-between text-xs text-slate-600 dark:text-slate-300">
                    <span>النقدية + ذمم العملاء</span>
                    <span className="font-mono font-bold text-indigo-700 dark:text-indigo-400">
                      {formatMoney(liq, currency)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-l from-indigo-500 to-sky-500"
                      style={{ width: `${Math.min(100, Math.round((liq / maxPos) * 100))}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs text-slate-600 dark:text-slate-300">
                    <span>مستحقات الموردين</span>
                    <span className="font-mono font-bold text-amber-700 dark:text-amber-400">
                      {formatMoney(pay, currency)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-l from-amber-500 to-yellow-500"
                      style={{ width: `${Math.min(100, Math.round((pay / maxPos) * 100))}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Card>

        {/* Pure SVG Asset Composition Ring */}
        <Card className="p-5 xl:col-span-5">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              هيكل الأصول المتداولة والسيولة
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              توزيع النقدية، ذمم العملاء، والمخزون من الأستاذ العام
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-around gap-5">
            <div className="relative flex h-32 w-32 shrink-0 items-center justify-center">
              <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
                <circle
                  cx="60"
                  cy="60"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="12"
                  className="text-slate-100 dark:text-slate-800"
                />
                {totalCurrentAssets > 0 ? (
                  <>
                    <circle
                      cx="60"
                      cy="60"
                      r={ringRadius}
                      fill="none"
                      stroke="#14b8a6"
                      strokeWidth="12"
                      strokeDasharray={`${cashArc} ${ringCirc}`}
                      strokeDashoffset={0}
                      strokeLinecap="round"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r={ringRadius}
                      fill="none"
                      stroke="#6366f1"
                      strokeWidth="12"
                      strokeDasharray={`${arArc} ${ringCirc}`}
                      strokeDashoffset={-cashArc}
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r={ringRadius}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="12"
                      strokeDasharray={`${invArc} ${ringCirc}`}
                      strokeDashoffset={-(cashArc + arArc)}
                    />
                  </>
                ) : null}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[10px] font-medium text-slate-400">الإجمالي</span>
                <span className="font-mono text-xs font-extrabold text-slate-900 dark:text-slate-100">
                  {totalCurrentAssets > 0
                    ? formatMoney(totalCurrentAssets, currency)
                    : "0"}
                </span>
              </div>
            </div>

            <div className="min-w-[180px] flex-1 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-full bg-teal-500" />
                  <span>النقدية والبنوك</span>
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {formatMoney(cashVal, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
                  <span>ذمم العملاء</span>
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {formatMoney(arVal, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                  <span>المخزون السلعي</span>
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {formatMoney(invVal, currency)}
                </span>
              </div>
            </div>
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
        </div>
      </div>
    </div>
  );
}
