import type { Metadata } from "next";
import Link from "next/link";
import { Landmark, Plus, ReceiptText, Wallet } from "lucide-react";
import { TreasurySubNav } from "@/components/treasury/TreasurySubNav";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { formatMoney, JOURNAL_STATUS_LABELS } from "@/lib/accounting/format";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import {
  getDailyCashPosition,
  getTreasuryVouchers,
} from "@/lib/treasury/queries";
import { VOUCHER_TYPE_LABELS } from "@/types";

export const metadata: Metadata = {
  title: "الخزائن والبنوك",
};

export default async function TreasuryDashboardPage() {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          الخزائن والبنوك
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const canCreate = hasTenantPermission(session, "treasury.vouchers.create");
  const branchFilter =
    session.activeBranchId !== "all" ? session.activeBranchId : null;

  const [position, vouchers] = await Promise.all([
    getDailyCashPosition(tenant.id, { branchId: branchFilter }),
    getTreasuryVouchers(tenant.id),
  ]);

  const totalCash = position
    .filter((p) => p.account_kind === "cashbox")
    .reduce((sum, p) => sum + p.current_balance, 0);
  const totalBank = position
    .filter((p) => p.account_kind === "bank")
    .reduce((sum, p) => sum + p.current_balance, 0);
  const totalLiquidity = totalCash + totalBank;
  const postedVouchersCount = vouchers.filter((v) => v.status === "posted").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              الموقف النقدي والخزائن والبنوك
            </h1>
            <Badge variant="brand">متكامل مع الأستاذ العام</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            الأرصدة المعروضة محسوبة لحظيًا من قيود الأستاذ العام المرحّلة —{" "}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {tenant.name}
            </span>
          </p>
        </div>

        {canCreate ? (
          <Link
            href="/treasury/vouchers/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" />
            <span>سند قبض / صرف / تحويل جديد</span>
          </Link>
        ) : null}
      </div>

      <TreasurySubNav />

      {/* Cash Position KPIs */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">إجمالي السيولة</p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatMoney(totalLiquidity, tenant.currency_code)}
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <Wallet className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800">
            مجموع أرصدة الخزائن والبنوك المرحّلة
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">أرصدة الخزائن النقدية</p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatMoney(totalCash, tenant.currency_code)}
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Wallet className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800">
            {position.filter((p) => p.account_kind === "cashbox").length} خزائن نشطة
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">الأرصدة البنكية</p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatMoney(totalBank, tenant.currency_code)}
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <Landmark className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800">
            {position.filter((p) => p.account_kind === "bank").length} حسابات بنكية
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">السندات المرحّلة</p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {postedVouchersCount}
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <ReceiptText className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800">
            إجمالي السندات المسجلة: {vouchers.length}
          </p>
        </Card>
      </section>

      {/* Daily Cash Position Table */}
      <Card className="overflow-hidden">
        <CardHeader
          title="تفاصيل الموقف النقدي اليومي حسب الخزينة والبنك"
          subtitle="مشتقة مباشرة من حسابات الأستاذ العام المرتبطة بكل خزينة أو بنك"
          action={
            <Link
              href="/treasury/accounts"
              className="text-xs font-semibold text-brand-700 hover:underline"
            >
              إدارة الخزائن والبنوك
            </Link>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                <th className="px-5 py-3">الكود</th>
                <th className="px-4 py-3">الخزينة / البنك</th>
                <th className="px-4 py-3">النوع</th>
                <th className="px-4 py-3">الفرع</th>
                <th className="px-4 py-3">حساب الأستاذ العام</th>
                <th className="px-4 py-3">إجمالي الوارد</th>
                <th className="px-4 py-3">إجمالي المنصرف</th>
                <th className="px-5 py-3">الرصيد الحالي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {position.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-slate-500">
                    لا توجد خزائن أو حسابات بنكية مسجلة بعد. ابدأ بإضافة خزينة أو
                    حساب بنكي من تبويب &quot;الخزائن والبنوك&quot;.
                  </td>
                </tr>
              ) : (
                position.map((row) => (
                  <tr
                    key={row.treasury_account_id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-5 py-3 font-mono font-bold text-slate-800 dark:text-slate-200">
                      {row.code}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                      {row.name_ar}
                      {row.bank_name ? (
                        <span className="block text-[11px] font-normal text-slate-500">
                          {row.bank_name}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={row.account_kind === "cashbox" ? "emerald" : "brand"}
                      >
                        {row.account_kind === "cashbox" ? "خزينة" : "بنك"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {row.branch_name ?? "مركزي"}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                      {row.gl_account_code}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatMoney(row.total_inflow, row.currency_code)}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-rose-700 dark:text-rose-400">
                      {formatMoney(row.total_outflow, row.currency_code)}
                    </td>
                    <td className="px-5 py-3 font-bold tabular-nums text-slate-950 dark:text-white">
                      {formatMoney(row.current_balance, row.currency_code)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Latest Vouchers */}
      <Card className="overflow-hidden">
        <CardHeader
          title="أحدث السندات والتحويلات المالية"
          action={
            <Link
              href="/treasury/vouchers"
              className="text-xs font-semibold text-brand-700 hover:underline"
            >
              عرض كل السندات
            </Link>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70">
                <th className="px-5 py-3">رقم السند</th>
                <th className="px-4 py-3">النوع</th>
                <th className="px-4 py-3">التاريخ</th>
                <th className="px-4 py-3">الخزينة / البنك</th>
                <th className="px-4 py-3">المبلغ</th>
                <th className="px-5 py-3">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {vouchers.slice(0, 6).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                    لا توجد سندات مسجّلة حتى الآن.
                  </td>
                </tr>
              ) : (
                vouchers.slice(0, 6).map((v) => {
                  const st = JOURNAL_STATUS_LABELS[v.status] ?? {
                    label: v.status,
                    variant: "slate" as const,
                  };
                  return (
                    <tr key={v.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-3 font-mono font-semibold text-brand-800 dark:text-brand-300">
                        <Link href={`/treasury/vouchers/${v.id}`} className="hover:underline">
                          {v.voucher_number ?? "مسودة"}
                        </Link>
                      </td>
                      <td className="px-4 py-3">{VOUCHER_TYPE_LABELS[v.voucher_type].ar}</td>
                      <td className="px-4 py-3 tabular-nums text-slate-600">{v.voucher_date}</td>
                      <td className="px-4 py-3">{v.source_account?.name_ar ?? "—"}</td>
                      <td className="px-4 py-3 font-bold tabular-nums">
                        {formatMoney(v.base_amount, tenant.currency_code)}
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
    </div>
  );
}
