import type { Metadata } from "next";
import Link from "next/link";
import {
  BookOpen,
  CalendarRange,
  FileSpreadsheet,
  FolderTree,
  PieChart,
  Plus,
  Scale,
} from "lucide-react";
import { AccountingSubNav } from "@/components/accounting/AccountingSubNav";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  formatMoney,
  JOURNAL_STATUS_LABELS,
} from "@/lib/accounting/format";
import {
  getAccountingOverview,
  getTrialBalanceReport,
} from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "المحاسبة المالية",
};

export default async function AccountingDashboardPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">المحاسبة المالية</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const canCreateJournal = hasTenantPermission(
    session,
    "accounting.journals.create"
  );
  const canViewReports = hasTenantPermission(
    session,
    "accounting.reports.read"
  );

  const [overview, trialBalance] = await Promise.all([
    getAccountingOverview(tenant.id),
    canViewReports
      ? getTrialBalanceReport(tenant.id, {
          branchId:
            session.activeBranchId !== "all" ? session.activeBranchId : null,
        })
      : Promise.resolve([]),
  ]);

  const tbDebit = trialBalance.reduce((sum, r) => sum + r.ending_debit, 0);
  const tbCredit = trialBalance.reduce((sum, r) => sum + r.ending_credit, 0);
  const isBalanced = Math.abs(tbDebit - tbCredit) < 0.0001;

  const statCards = [
    {
      title: "الحسابات النشطة (COA)",
      value: String(overview.activeAccountsCount),
      subtitle: "شجرة حسابات مستقلة للشركة",
      icon: FolderTree,
      href: "/accounting/accounts",
    },
    {
      title: "القيود المرحّلة",
      value: String(overview.postedJournalsCount),
      subtitle: `${overview.draftJournalsCount} مسودات بانتظار المراجعة/الترحيل`,
      icon: FileSpreadsheet,
      href: "/accounting/journals",
    },
    {
      title: "الفترات المالية المفتوحة",
      value: String(overview.openPeriods.length),
      subtitle: overview.openPeriods[0]?.name_ar ?? "لم يتم إنشاء سنة مالية بعد",
      icon: CalendarRange,
      href: "/accounting/fiscal-years",
    },
    {
      title: "مراكز التكلفة النشطة",
      value: String(overview.activeCostCentersCount),
      subtitle: "بُعد تحليلي مستقل عن الفروع",
      icon: PieChart,
      href: "/cost-centers",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              لوحة المحاسبة المالية
            </h1>
            <Badge variant="brand">القيد المزدوج — Double-Entry</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            محرك المحاسبة المركزي لشركة{" "}
            <span className="font-semibold text-slate-900">{tenant.name}</span>{" "}
            — جميع الأرصدة محسوبة مباشرة من القيود المرحّلة فقط.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/accounting/trial-balance"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Scale className="h-4 w-4" aria-hidden="true" />
            <span>ميزان المراجعة</span>
          </Link>
          {canCreateJournal ? (
            <Link
              href="/accounting/journals/new"
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-800"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>قيد يومية جديد</span>
            </Link>
          ) : null}
        </div>
      </div>

      <AccountingSubNav />

      {/* Core Metrics */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link key={card.title} href={card.href}>
              <Card className="p-5 transition-shadow hover:shadow-md">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-slate-500">
                      {card.title}
                    </p>
                    <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                      {card.value}
                    </p>
                  </div>
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                </div>
                <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                  {card.subtitle}
                </p>
              </Card>
            </Link>
          );
        })}
      </section>

      {/* Trial Balance Integrity Check + Recent Journals */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card className="overflow-hidden xl:col-span-8">
          <CardHeader
            title="أحدث قيود اليومية"
            subtitle="السجل الفعلي للقيود المسوّدة والمرحّلة والمعكوسة"
            action={
              <Link
                href="/accounting/journals"
                className="text-xs font-semibold text-brand-700 hover:underline"
              >
                عرض السجل الكامل
              </Link>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3">رقم القيد</th>
                  <th className="px-4 py-3">التاريخ</th>
                  <th className="px-4 py-3">البيان</th>
                  <th className="px-4 py-3">الإجمالي</th>
                  <th className="px-5 py-3">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.recentJournals.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-5 py-10 text-center text-xs text-slate-500"
                    >
                      لا توجد قيود يومية مسجّلة بعد. ابدأ بإنشاء سنة مالية وشجرة
                      الحسابات ثم تسجيل أول قيد.
                    </td>
                  </tr>
                ) : (
                  overview.recentJournals.map((je) => {
                    const st = JOURNAL_STATUS_LABELS[je.status] ?? {
                      label: je.status,
                      variant: "slate" as const,
                    };
                    return (
                      <tr key={je.id} className="hover:bg-slate-50/80">
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-brand-800">
                          <Link
                            href={`/accounting/journals/${je.id}`}
                            className="hover:underline"
                          >
                            {je.entry_number ?? "مسودة"}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 tabular-nums">
                          {je.entry_date}
                        </td>
                        <td className="max-w-[240px] truncate px-4 py-3 text-xs text-slate-800">
                          {je.description}
                        </td>
                        <td className="px-4 py-3 text-xs font-bold text-slate-900 tabular-nums">
                          {formatMoney(je.total_debit, tenant.currency_code)}
                        </td>
                        <td className="px-5 py-3">
                          <Badge variant={st.variant}>{st.label}</Badge>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="xl:col-span-4">
          <CardHeader
            title="توازن ميزان المراجعة"
            subtitle="فحص فوري من سطور القيود المرحّلة"
            action={
              <Badge variant={isBalanced ? "emerald" : "rose"}>
                {isBalanced ? "متوازن" : "غير متوازن"}
              </Badge>
            }
          />
          <div className="space-y-4 p-5">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-4">
              <p className="text-xs text-slate-500">إجمالي الأرصدة المدينة</p>
              <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                {formatMoney(tbDebit, tenant.currency_code)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-4">
              <p className="text-xs text-slate-500">إجمالي الأرصدة الدائنة</p>
              <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                {formatMoney(tbCredit, tenant.currency_code)}
              </p>
            </div>
            <div className="flex items-start gap-2 rounded-lg border border-brand-100 bg-brand-50/60 p-3 text-xs text-brand-900">
              <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
              <span>
                يُمنع تعديل أو حذف أي قيد مرحّل؛ وتتم أي تسويات عبر قيود عكسية
                مرتبطة بالقيد الأصلي.
              </span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
