import Link from "next/link";
import {
  AlertTriangle,
  Crown,
  Database,
  FileClock,
  FilePlus,
  MonitorSmartphone,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { BranchPerformance } from "@/components/dashboard/BranchPerformance";
import { HomeAppsWorkspace } from "@/components/dashboard/HomeAppsWorkspace";
import {
  KpiGrid,
  type FoundationStatCard,
} from "@/components/dashboard/KpiGrid";
import { RecentTransactionsTable } from "@/components/dashboard/RecentTransactionsTable";
import {
  SetupChecklistCard,
  type TenantSetupStatus,
} from "@/components/dashboard/SetupChecklistCard";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { MsHubLogo } from "@/components/ui/MsHubLogo";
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
  setupStatus?: TenantSetupStatus;
  hasPostedActivity?: boolean;
}

export function DashboardView({
  session,
  membersCount,
  rolesCount,
  recentLogs,
  kpis,
  setupStatus,
  hasPostedActivity = true,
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
  const canManageSetup =
    session.activeMembership.permissions.includes("tenant.settings.manage") ||
    session.activeMembership.permissions.includes("accounting.coa.manage");

  const showMoney = (amount: number) =>
    !hasPostedActivity && amount === 0 ? "—" : formatMoney(amount, currency);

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

  // Live financial telemetry & SVG curves
  const cashVal = Math.max(0, Number(kpis.cash_and_bank_balance || 0));
  const arVal = Math.max(0, Number(kpis.total_receivables || 0));
  const invVal = Math.max(0, Number(kpis.inventory_value || 0));
  const totalCurrentAssets = cashVal + arVal + invVal;

  const rev = Math.max(0, Number(kpis.total_revenue || 0));
  const exp = Math.max(0, Number(kpis.total_expenses || 0));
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

  // Deterministic normalized Y coordinates (18..96) for the FinTech Area Spline
  const normScale = Math.max(rev, exp, cashVal, arVal, 1);
  const yCash = Math.round(92 - (cashVal / normScale) * 58);
  const yRev = Math.round(92 - (rev / normScale) * 66);
  const yAr = Math.round(92 - (arVal / normScale) * 54);
  const yExp = Math.round(95 - (exp / normScale) * 48);

  const primarySpline = `M 16 ${Math.min(96, yCash + 18)} C 95 ${Math.min(96, yCash + 14)}, 145 ${yAr}, 225 ${yAr} C 305 ${yAr}, 345 ${yRev}, 420 ${yRev} C 460 ${yRev}, 485 ${yCash}, 504 ${yCash}`;
  const secondarySpline = `M 16 98 C 110 92, 180 ${yExp + 6}, 260 ${yExp} C 340 ${yExp - 4}, 420 ${Math.min(98, yExp + 8)}, 504 ${yExp}`;

  return (
    <div className="space-y-6">
      {setupStatus ? (
        <SetupChecklistCard
          setupStatus={setupStatus}
          canManageSetup={canManageSetup}
        />
      ) : null}

      {/* Row 1: Asymmetric FinTech Bento Command Center (8 + 4) */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* 8-Column North-Star FinTech Liquidity & Area Spline Hero Bento Card */}
        <Card className="relative overflow-hidden p-6 xl:col-span-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -end-20 h-64 w-64 rounded-full bg-brand-500/10 blur-3xl dark:bg-brand-500/20"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 start-12 h-56 w-56 rounded-full bg-emerald-500/10 blur-3xl dark:bg-emerald-500/15"
          />

          <div className="relative z-10 flex flex-col justify-between gap-5">
            {/* Top Context + Quick Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-xl">
                  {tenant.name}
                </h1>
                <span className="rounded-full bg-brand-50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-brand-700 ring-1 ring-brand-200/80 dark:bg-brand-950/60 dark:text-brand-300 dark:ring-brand-800">
                  {currency}
                </span>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {branchLabel}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                  <span>دفتر الأستاذ المباشر</span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/sales/new"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-brand-700 via-brand-600 to-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm shadow-brand-600/25 transition-all hover:brightness-110"
                >
                  <FilePlus className="h-3.5 w-3.5" />
                  <span>فاتورة مبيعات</span>
                </Link>
                <Link
                  href="/pos"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition-colors hover:border-brand-300 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <MonitorSmartphone className="h-3.5 w-3.5 text-brand-600" />
                  <span>POS</span>
                </Link>
                <Link
                  href="/ai"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-bold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>المساعد الذكي</span>
                </Link>
              </div>
            </div>

            {/* North-Star Metric + Net Profit Pill */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  السيولة الفورية بالخزائن والبنوك (المركز النقدي الصافي)
                </p>
                <p className="mt-1 font-mono text-3xl font-extrabold tracking-tight text-slate-950 tabular-nums dark:text-white sm:text-4xl">
                  {showMoney(kpis.cash_and_bank_balance)}
                </p>
                {!hasPostedActivity ? (
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    لا توجد حركات مرحّلة بعد
                  </p>
                ) : null}
              </div>

              <div className="flex items-center gap-2 rounded-2xl border border-emerald-200/80 bg-emerald-50/80 px-3.5 py-2 dark:border-emerald-900 dark:bg-emerald-950/40">
                <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                    {hasPostedActivity
                      ? `صافي الربح التشغيلي (هامش ${netMarginPct}%)`
                      : "صافي الربح التشغيلي"}
                  </p>
                  <p className="font-mono text-sm font-extrabold text-emerald-800 tabular-nums dark:text-emerald-200">
                    {showMoney(kpis.net_profit)}
                  </p>
                </div>
              </div>
            </div>

            {/* Smooth Dual-Curve SVG FinTech Area Chart */}
            <div className="relative rounded-2xl border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="mb-1.5 flex items-center justify-between px-1 text-[10px] font-semibold text-slate-400">
                <span className="inline-flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 text-brand-700 dark:text-brand-300">
                    <span className="h-2 w-2 rounded-full bg-brand-600" />
                    مؤشر الإيرادات والسيولة
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    منحنى المصروفات
                  </span>
                </span>
                <Link href="/reports" className="text-brand-600 hover:underline dark:text-brand-400">
                  التقارير المالية الكاملة ←
                </Link>
              </div>

              <svg
                viewBox="0 0 520 116"
                className={
                  !hasPostedActivity
                    ? "h-28 w-full overflow-visible opacity-20"
                    : "h-28 w-full overflow-visible"
                }
              >
                <defs>
                  <linearGradient id="mkSplineArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2563EB" stopOpacity="0.24" />
                    <stop offset="100%" stopColor="#2563EB" stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                {/* Dashed grid lines */}
                <line x1="16" y1="26" x2="504" y2="26" stroke="currentColor" strokeOpacity="0.07" strokeDasharray="4 4" />
                <line x1="16" y1="60" x2="504" y2="60" stroke="currentColor" strokeOpacity="0.07" strokeDasharray="4 4" />
                <line x1="16" y1="94" x2="504" y2="94" stroke="currentColor" strokeOpacity="0.07" strokeDasharray="4 4" />

                {/* Area fill under primary spline */}
                <path
                  d={`${primarySpline} L 504 112 L 16 112 Z`}
                  fill="url(#mkSplineArea)"
                />
                {/* Secondary spline */}
                <path
                  d={secondarySpline}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                {/* Primary Royal Cobalt spline */}
                <path
                  d={primarySpline}
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
                {/* Glowing endpoint node */}
                <circle cx="504" cy={yCash} r="6" fill="#2563EB" fillOpacity="0.22" />
                <circle cx="504" cy={yCash} r="3.5" fill="#2563EB" stroke="white" strokeWidth="1.5" />
              </svg>

              {!hasPostedActivity ? (
                <div className="absolute inset-x-3 bottom-3 top-9 flex flex-col items-center justify-center gap-2 rounded-xl bg-white/75 px-4 text-center backdrop-blur-[1px] dark:bg-slate-950/75">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    لا توجد حركات مرحّلة لعرض المنحنى المالي بعد
                  </p>
                  <Link
                    href="/sales/new"
                    className="inline-flex items-center gap-1 rounded-lg bg-brand-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-brand-800"
                  >
                    <FilePlus className="h-3.5 w-3.5" />
                    <span>إنشاء أول فاتورة مبيعات</span>
                  </Link>
                </div>
              ) : null}
            </div>

            {/* Bottom 3-Column Bento Sub-Metrics */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-slate-100 bg-white/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-[11px] font-medium text-slate-500">إيرادات الفترة</p>
                <p className="mt-1 font-mono text-base font-extrabold text-slate-900 tabular-nums dark:text-white">
                  {showMoney(rev)}
                </p>
                <p className="mt-0.5 text-[10px] text-slate-400">
                  {hasPostedActivity ? `مصروفات: ${formatMoney(exp, currency)}` : "لا توجد حركات مرحّلة بعد"}
                </p>
              </div>
              <div className="rounded-2xl border border-slate-100 bg-white/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-[11px] font-medium text-slate-500">ذمم العملاء (AR)</p>
                <p className="mt-1 font-mono text-base font-extrabold text-brand-700 tabular-nums dark:text-brand-300">
                  {showMoney(arVal)}
                </p>
                <p className="mt-0.5 text-[10px] text-slate-400">
                  {hasPostedActivity ? `موردون (AP): ${formatMoney(pay, currency)}` : "لا توجد حركات مرحّلة بعد"}
                </p>
              </div>
              <div className="rounded-2xl border border-slate-100 bg-white/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-[11px] font-medium text-slate-500">قيمة المخزون (IAS 2)</p>
                <p className="mt-1 font-mono text-base font-extrabold text-amber-700 tabular-nums dark:text-amber-300">
                  {showMoney(invVal)}
                </p>
                <p className="mt-0.5 text-[10px] text-slate-400">
                  {hasPostedActivity ? "متوسط مرجح + FIFO" : "لا توجد حركات مرحّلة بعد"}
                </p>
              </div>
            </div>
          </div>
        </Card>

        {/* 4-Column Asset Composition Donut & Operational Alerts Bento Card */}
        <Card className="flex flex-col justify-between p-6 xl:col-span-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                هيكل الأصول والالتزامات
              </h2>
              <Badge variant="brand">تغطية {coverageRatio}x</Badge>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              توزيع الأصول المتداولة وموقف الموردين
            </p>
          </div>

          <div className="my-5 flex items-center justify-center">
            <div className="relative flex h-36 w-36 items-center justify-center">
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
                      stroke="#2563EB"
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
                      stroke="#10B981"
                      strokeWidth="12"
                      strokeDasharray={`${arArc} ${ringCirc}`}
                      strokeDashoffset={-cashArc}
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r={ringRadius}
                      fill="none"
                      stroke="#F59E0B"
                      strokeWidth="12"
                      strokeDasharray={`${invArc} ${ringCirc}`}
                      strokeDashoffset={-(cashArc + arArc)}
                    />
                  </>
                ) : null}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[10px] font-medium text-slate-400">إجمالي الأصول</span>
                <span className="font-mono text-xs font-extrabold text-slate-900 dark:text-slate-100">
                  {totalCurrentAssets > 0
                    ? formatMoney(totalCurrentAssets, currency)
                    : "—"}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="h-2.5 w-2.5 rounded-full bg-brand-600" />
                <span>النقدية والبنوك</span>
              </span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {showMoney(cashVal)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                <span>ذمم العملاء</span>
              </span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {showMoney(arVal)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                <span>المخزون السلعي</span>
              </span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {showMoney(invVal)}
              </span>
            </div>

            <div className="mt-2 rounded-xl bg-slate-50/90 p-2.5 dark:bg-slate-800/50">
              <div className="mb-1 flex justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>ملاءة تغطية الموردين</span>
                <span className="font-mono text-brand-700 dark:text-brand-300">
                  {Math.min(100, Math.round((liq / maxPos) * 100))}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div
                  className="h-full rounded-full bg-gradient-to-l from-brand-600 to-emerald-500"
                  style={{ width: `${Math.min(100, Math.round((liq / maxPos) * 100))}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
              <Link
                href="/inventory"
                className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-2.5 py-2 hover:border-rose-200 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />
                  <span>نواقص</span>
                </span>
                <span className="font-mono font-bold text-rose-600">
                  {kpis.low_stock_count}
                </span>
              </Link>
              <Link
                href="/approvals"
                className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-2.5 py-2 hover:border-amber-200 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <FileClock className="h-3.5 w-3.5 text-amber-500" />
                  <span>مسودات</span>
                </span>
                <span className="font-mono font-bold text-amber-600">
                  {kpis.pending_drafts_count}
                </span>
              </Link>
            </div>
          </div>
        </Card>
      </section>

      {/* Row 2: MK Signature Tactile Bento Apps Hub */}
      <HomeAppsWorkspace tenantName={tenant.name} />

      {/* Row 3: Foundation Stats + Recent Transactions & Branch Performance */}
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

      {/* MS.HUB Digital Designer & Who We Are Panel */}
      <Card className="flex flex-col justify-between gap-4 border-[#185ADB]/20 bg-gradient-to-l from-white via-[#F6F9FF] to-[#FFF6F4] p-5 dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-4">
          <MsHubLogo
            size="md"
            subtitle="Designed & Engineered for Enterprise Growth"
          />
          <div className="border-s border-slate-200 ps-4 dark:border-slate-800">
            <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
              من نحن — MS.HUB Digital للتحول الرقمي ونظم المؤسسات
            </p>
            <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
              تطوير موديولات ERP، خدمات مالية ومحاسبية، ذكاء اصطناعي وأتمتة أعمال متكاملة.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/about"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#163A9E] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#185ADB]"
          >
            <span>عن الشركة والمصمم</span>
          </Link>
          <a
            href="https://mshubdigital.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F06A4E]/40 bg-white px-3.5 py-2 font-mono text-xs font-bold text-[#F06A4E] transition-colors hover:bg-[#FFF3F0] dark:bg-slate-900"
            dir="ltr"
          >
            <span>mshubdigital.com</span>
          </a>
        </div>
      </Card>
    </div>
  );
}
