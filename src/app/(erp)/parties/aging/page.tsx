import type { Metadata } from "next";
import Link from "next/link";
import { PartiesSubNav } from "@/components/parties/PartiesSubNav";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { formatAmountOnly, formatMoney } from "@/lib/accounting/format";
import { getSessionContext } from "@/lib/auth/session-context";
import { getPartyAgingReport } from "@/lib/parties/queries";
import type { PartyType } from "@/types";

export const metadata: Metadata = {
  title: "أعمار الذمم المدينة والدائنة",
};

interface AgingPageProps {
  searchParams: Promise<{
    partyType?: string;
    asOfDate?: string;
    branchId?: string;
  }>;
}

export default async function PartyAgingPage({ searchParams }: AgingPageProps) {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">أعمار الذمم</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const params = await searchParams;
  const partyType: PartyType =
    params.partyType === "supplier" ? "supplier" : "customer";
  const asOfDate = params.asOfDate || new Date().toISOString().slice(0, 10);
  const effectiveBranch =
    params.branchId ??
    (session.activeBranchId !== "all" ? session.activeBranchId : "");

  const rows = await getPartyAgingReport(
    tenant.id,
    partyType,
    asOfDate,
    effectiveBranch || null
  );

  const totals = rows.reduce(
    (acc, r) => ({
      current: acc.current + r.current_bucket,
      d30: acc.d30 + r.days_1_30,
      d60: acc.d60 + r.days_31_60,
      d90: acc.d90 + r.days_61_90,
      over90: acc.over90 + r.days_over_90,
      total: acc.total + r.total_balance,
    }),
    { current: 0, d30: 0, d60: 0, d90: 0, over90: 0, total: 0 }
  );

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            تقرير أعمار الذمم — {partyType === "customer" ? "العملاء (AR)" : "الموردين (AP)"}
          </h1>
          <Badge variant="brand">حتى {asOfDate}</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          تصنيف المديونيات والمستحقات حسب فترات التأخر المحسوبة بدقة من دفتر
          الأستاذ المساعد.
        </p>
      </div>

      <PartiesSubNav />

      <Card className="overflow-hidden">
        <CardHeader
          title="تصفية تقرير أعمار الديون (Aging Report)"
          action={<Badge variant="slate">{rows.length} طرف</Badge>}
        />

        <form
          method="get"
          className="no-print grid grid-cols-1 gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-4 sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-800/40"
        >
          <select
            name="partyType"
            defaultValue={partyType}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="customer">أعمار ذمم العملاء (Receivables)</option>
            <option value="supplier">أعمار مستحقات الموردين (Payables)</option>
          </select>

          <select
            name="branchId"
            defaultValue={effectiveBranch}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">جميع الفروع</option>
            {session.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name_ar || b.name}
              </option>
            ))}
          </select>

          <input
            name="asOfDate"
            type="date"
            defaultValue={asOfDate}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          />

          <button
            type="submit"
            className="rounded-lg bg-brand-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
          >
            عرض التقرير
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70">
                <th className="px-4 py-3">الكود</th>
                <th className="px-4 py-3">الاسم</th>
                <th className="px-4 py-3">غير مستحق</th>
                <th className="px-4 py-3">1–30 يوم</th>
                <th className="px-4 py-3">31–60 يوم</th>
                <th className="px-4 py-3">61–90 يوم</th>
                <th className="px-4 py-3">+90 يوم</th>
                <th className="px-4 py-3">الإجمالي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-slate-500">
                    لا توجد بيانات أعمار ذمم مطابقة.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.party_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono font-bold">
                      {row.party_code}
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/parties/${partyType === "customer" ? "customers" : "suppliers"}/${row.party_id}`}
                        className="font-semibold text-brand-800 hover:underline dark:text-brand-300"
                      >
                        {row.party_name_ar}
                      </Link>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatAmountOnly(row.current_bucket)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatAmountOnly(row.days_1_30)}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-amber-700">
                      {formatAmountOnly(row.days_31_60)}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-amber-800">
                      {formatAmountOnly(row.days_61_90)}
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-rose-700">
                      {formatAmountOnly(row.days_over_90)}
                    </td>
                    <td className="px-4 py-3 font-bold tabular-nums">
                      {formatMoney(row.total_balance, tenant.currency_code)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 bg-slate-100/80 font-bold dark:border-slate-700 dark:bg-slate-800">
                <td colSpan={2} className="px-4 py-3 text-left">
                  الإجمالي ({tenant.currency_code})
                </td>
                <td className="px-4 py-3 tabular-nums">{formatAmountOnly(totals.current)}</td>
                <td className="px-4 py-3 tabular-nums">{formatAmountOnly(totals.d30)}</td>
                <td className="px-4 py-3 tabular-nums">{formatAmountOnly(totals.d60)}</td>
                <td className="px-4 py-3 tabular-nums">{formatAmountOnly(totals.d90)}</td>
                <td className="px-4 py-3 tabular-nums text-rose-700">{formatAmountOnly(totals.over90)}</td>
                <td className="px-4 py-3 tabular-nums">{formatMoney(totals.total, tenant.currency_code)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </div>
  );
}
