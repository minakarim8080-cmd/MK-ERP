"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Activity,
  BarChart3,
  Building2,
  CheckCircle2,
  Landmark,
  Printer,
  Scale,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { formatMoney } from "@/lib/accounting/format";
import type {
  BalanceSheetRow,
  BranchComparisonRow,
  CashFlowRow,
  IncomeStatementRow,
  TenantOperationsHealthSummary,
} from "@/types";

interface ReportsCenterClientProps {
  currencyCode: string;
  fromDate: string;
  toDate: string;
  incomeStatement: IncomeStatementRow[];
  balanceSheet: BalanceSheetRow[];
  cashFlow: CashFlowRow[];
  branchComparison: BranchComparisonRow[];
  operationsHealth?: TenantOperationsHealthSummary | null;
}

export function ReportsCenterClient({
  currencyCode,
  fromDate,
  toDate,
  incomeStatement,
  balanceSheet,
  cashFlow,
  branchComparison,
  operationsHealth,
}: ReportsCenterClientProps) {
  const [tab, setTab] = useState<"is" | "bs" | "cf" | "branches" | "ops">("is");

  const revenues = incomeStatement.filter((r) => r.account_type_code === "revenue");
  const expenses = incomeStatement.filter((r) => r.account_type_code === "expense");
  const totalRevenue = revenues.reduce((s, r) => s + r.net_amount, 0);
  const totalExpense = expenses.reduce((s, r) => s + r.net_amount, 0);
  const netProfit = totalRevenue - totalExpense;

  const assets = balanceSheet.filter((r) => r.section_code === "asset");
  const liabilities = balanceSheet.filter((r) => r.section_code === "liability");
  const equity = balanceSheet.filter((r) => r.section_code === "equity");
  const totalAssets = assets.reduce((s, r) => s + r.balance, 0);
  const totalLiabilities = liabilities.reduce((s, r) => s + r.balance, 0);
  const totalEquity = equity.reduce((s, r) => s + r.balance, 0);
  const bsBalanced =
    Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 0.005;

  const isColumns: DataTableColumn<IncomeStatementRow>[] = [
    {
      id: "code",
      header: "رمز الحساب",
      accessor: (r) => r.account_code,
      sortable: true,
      render: (r) => <span className="font-mono text-xs">{r.account_code}</span>,
    },
    {
      id: "name",
      header: "الحساب",
      accessor: (r) => r.account_name_ar,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">
            {r.account_name_ar}
          </p>
          <p className="text-[11px] text-slate-500">{r.account_name_en}</p>
        </div>
      ),
    },
    {
      id: "type",
      header: "التصنيف",
      accessor: (r) => (r.account_type_code === "revenue" ? "إيراد" : "مصروف / تكلفة"),
      render: (r) => (
        <Badge variant={r.account_type_code === "revenue" ? "emerald" : "rose"}>
          {r.account_type_code === "revenue" ? "إيرادات" : "مصروفات وتكاليف"}
        </Badge>
      ),
    },
    {
      id: "amount",
      header: "الصافي",
      accessor: (r) => r.net_amount,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-bold tabular-nums">
          {formatMoney(r.net_amount, currencyCode)}
        </span>
      ),
    },
  ];

  const bsColumns: DataTableColumn<BalanceSheetRow>[] = [
    {
      id: "section",
      header: "البند الرئيسي",
      accessor: (r) => r.section_code,
      render: (r) => (
        <Badge
          variant={
            r.section_code === "asset"
              ? "brand"
              : r.section_code === "liability"
              ? "amber"
              : "emerald"
          }
        >
          {r.section_code === "asset"
            ? "الأصول"
            : r.section_code === "liability"
            ? "الالتزامات"
            : "حقوق الملكية"}
        </Badge>
      ),
    },
    {
      id: "code",
      header: "رمز الحساب",
      accessor: (r) => r.account_code,
      render: (r) => <span className="font-mono text-xs">{r.account_code}</span>,
    },
    {
      id: "name",
      header: "الحساب",
      accessor: (r) => r.account_name_ar,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">
            {r.account_name_ar}
          </p>
          <p className="text-[11px] text-slate-500">{r.account_name_en}</p>
        </div>
      ),
    },
    {
      id: "balance",
      header: "الرصيد",
      accessor: (r) => r.balance,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-bold tabular-nums">
          {formatMoney(r.balance, currencyCode)}
        </span>
      ),
    },
  ];

  const cfColumns: DataTableColumn<CashFlowRow>[] = [
    {
      id: "activity",
      header: "النشاط / المصدر",
      accessor: (r) => r.activity_label_ar,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">
            {r.activity_label_ar}
          </p>
          <p className="font-mono text-[10px] text-slate-500">{r.activity_group}</p>
        </div>
      ),
    },
    {
      id: "inflow",
      header: "تدفقات داخلة (+)",
      accessor: (r) => r.cash_inflow,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs text-emerald-700 dark:text-emerald-400">
          {formatMoney(r.cash_inflow, currencyCode)}
        </span>
      ),
    },
    {
      id: "outflow",
      header: "تدفقات خارجة (-)",
      accessor: (r) => r.cash_outflow,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs text-rose-700 dark:text-rose-400">
          {formatMoney(r.cash_outflow, currencyCode)}
        </span>
      ),
    },
    {
      id: "net",
      header: "صافي التدفق النقدي",
      accessor: (r) => r.net_cash_flow,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-bold tabular-nums">
          {formatMoney(r.net_cash_flow, currencyCode)}
        </span>
      ),
    },
  ];

  const brColumns: DataTableColumn<BranchComparisonRow>[] = [
    {
      id: "branch",
      header: "الفرع",
      accessor: (r) => `${r.branch_code} ${r.branch_name_ar}`,
      render: (r) => (
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {r.branch_name_ar} ({r.branch_code})
        </span>
      ),
    },
    {
      id: "rev",
      header: "الإيرادات",
      accessor: (r) => r.total_revenue,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs text-emerald-700 dark:text-emerald-400">
          {formatMoney(r.total_revenue, currencyCode)}
        </span>
      ),
    },
    {
      id: "exp",
      header: "المصروفات والتكاليف",
      accessor: (r) => r.total_expenses,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs text-rose-700 dark:text-rose-400">
          {formatMoney(r.total_expenses, currencyCode)}
        </span>
      ),
    },
    {
      id: "profit",
      header: "صافي الربح",
      accessor: (r) => r.net_profit,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-bold tabular-nums">
          {formatMoney(r.net_profit, currencyCode)}
        </span>
      ),
    },
    {
      id: "inv",
      header: "قيمة المخزون الحالي",
      accessor: (r) => r.inventory_value,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs tabular-nums text-brand-700 dark:text-brand-300">
          {formatMoney(r.inventory_value, currencyCode)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Date Filter Bar */}
      <Card className="no-print border-brand-200/80 bg-gradient-to-l from-brand-50/70 via-white to-emerald-50/60 p-4 dark:border-brand-900/50 dark:from-brand-950/30 dark:via-slate-900 dark:to-emerald-950/20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-extrabold text-brand-800 dark:text-brand-200">
              هل تريد بناء لوحات BI مخصصة وتقارير الأصناف والعملاء والمتأخرات وأداء المناديب؟
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              انتقل إلى استوديو BI والتحليلات المتكاملة لتخصيص المؤشرات والرسوم البيانية التفاعلية.
            </p>
          </div>
          <Link
            href={`/analytics?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-brand-700 to-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:brightness-110"
          >
            <BarChart3 className="h-4 w-4" />
            <span>فتح استوديو BI والتحليلات المتكاملة ←</span>
          </Link>
        </div>
      </Card>

      <Card className="no-print">
        <form
          method="get"
          className="flex flex-wrap items-end justify-between gap-3"
        >
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">
                من تاريخ
              </label>
              <input
                name="from"
                type="date"
                defaultValue={fromDate}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">
                إلى تاريخ / حتى تاريخ
              </label>
              <input
                name="to"
                type="date"
                defaultValue={toDate}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
            >
              تحديث التقارير
            </button>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Printer className="h-4 w-4" />
            <span>طباعة التقرير</span>
          </button>
        </form>
      </Card>

      {/* Tabs */}
      <div className="no-print flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-card dark:border-slate-800 dark:bg-slate-900">
        {(
          [
            { id: "is", label: "قائمة الدخل (IAS 1 Income Statement)", icon: TrendingUp },
            { id: "bs", label: "المركز المالي (IAS 1 Balance Sheet)", icon: Scale },
            { id: "cf", label: "التدفقات النقدية (IAS 7 Cash Flow)", icon: Landmark },
            { id: "branches", label: "مقارنة أداء الفروع", icon: Building2 },
            { id: "ops", label: "صحة العمليات وسجل التصدير", icon: Activity },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                tab === item.id
                  ? "bg-brand-700 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {tab === "is" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card>
              <p className="text-xs text-slate-500">إجمالي الإيرادات</p>
              <p className="mt-1 font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400">
                {formatMoney(totalRevenue, currencyCode)}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">إجمالي التكاليف والمصروفات</p>
              <p className="mt-1 font-mono text-xl font-bold text-rose-700 dark:text-rose-400">
                {formatMoney(totalExpense, currencyCode)}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">صافي الربح / (الخسارة)</p>
              <p className="mt-1 font-mono text-xl font-bold text-brand-700 dark:text-brand-300">
                {formatMoney(netProfit, currencyCode)}
              </p>
            </Card>
          </div>

          <Card>
            <DataTable
              rows={incomeStatement}
              columns={isColumns}
              getRowId={(r) => r.account_id}
              exportFilename="mk-erp-income-statement"
              emptyMessage="لا توجد حركات إيرادات أو مصروفات مرحّلة ضمن الفترة المحددة."
            />
          </Card>
        </div>
      ) : null}

      {tab === "bs" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Card>
              <p className="text-xs text-slate-500">إجمالي الأصول</p>
              <p className="mt-1 font-mono text-lg font-bold text-brand-700 dark:text-brand-300">
                {formatMoney(totalAssets, currencyCode)}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">إجمالي الالتزامات</p>
              <p className="mt-1 font-mono text-lg font-bold">
                {formatMoney(totalLiabilities, currencyCode)}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">حقوق الملكية والأرباح الجارية</p>
              <p className="mt-1 font-mono text-lg font-bold">
                {formatMoney(totalEquity, currencyCode)}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">توازن الميزانية</p>
              <div className="mt-2 flex items-center gap-1.5">
                <CheckCircle2
                  className={`h-4 w-4 ${
                    bsBalanced ? "text-emerald-600" : "text-rose-600"
                  }`}
                />
                <span className="text-xs font-bold">
                  {bsBalanced
                    ? "متوازنة (الأصول = الالتزامات + الملكية)"
                    : "غير متوازنة"}
                </span>
              </div>
            </Card>
          </div>

          <Card>
            <DataTable
              rows={balanceSheet}
              columns={bsColumns}
              getRowId={(r) => `${r.section_code}-${r.account_code}`}
              exportFilename="mk-erp-balance-sheet"
              emptyMessage="لا توجد أرصدة ميزانية مرحّلة حتى هذا التاريخ."
            />
          </Card>
        </div>
      ) : null}

      {tab === "cf" ? (
        <Card>
          <DataTable
            rows={cashFlow}
            columns={cfColumns}
            getRowId={(r) => r.activity_group}
            exportFilename="mk-erp-cash-flow"
            emptyMessage="لا توجد تدفقات نقدية مسجلة على حسابات الخزائن والبنوك ضمن الفترة."
          />
        </Card>
      ) : null}

      {tab === "branches" ? (
        <Card>
          <DataTable
            rows={branchComparison}
            columns={brColumns}
            getRowId={(r) => r.branch_id}
            exportFilename="mk-erp-branch-comparison"
            emptyMessage="لا توجد بيانات فروع متاحة للمقارنة."
          />
        </Card>
      ) : null}

      {tab === "ops" ? (
        <div className="space-y-4">
          {operationsHealth ? (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                <Card>
                  <p className="text-[11px] text-slate-500">ETA مرفوض / معلّق</p>
                  <p className="mt-1 font-mono text-xl font-bold text-rose-700 dark:text-rose-400">
                    {operationsHealth.eta_failed_or_retry_count}
                  </p>
                </Card>
                <Card>
                  <p className="text-[11px] text-slate-500">تسويات بنكية مفتوحة</p>
                  <p className="mt-1 font-mono text-xl font-bold text-amber-700 dark:text-amber-400">
                    {operationsHealth.unreconciled_bank_imports_count}
                  </p>
                </Card>
                <Card>
                  <p className="text-[11px] text-slate-500">تحويلات بالطريق</p>
                  <p className="mt-1 font-mono text-xl font-bold text-brand-700 dark:text-brand-300">
                    {operationsHealth.in_transit_transfers_count}
                  </p>
                </Card>
                <Card>
                  <p className="text-[11px] text-slate-500">مطالبات مصروفات معلقة</p>
                  <p className="mt-1 font-mono text-xl font-bold">
                    {operationsHealth.pending_expense_claims_count}
                  </p>
                </Card>
                <Card>
                  <p className="text-[11px] text-slate-500">ورديات POS مفتوحة</p>
                  <p className="mt-1 font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400">
                    {operationsHealth.open_pos_shifts_count}
                  </p>
                </Card>
                <Card>
                  <p className="text-[11px] text-slate-500">جرد فعلي غير مرحّل</p>
                  <p className="mt-1 font-mono text-xl font-bold">
                    {operationsHealth.draft_stocktakes_count}
                  </p>
                </Card>
              </div>

              <Card>
                <div className="border-b border-slate-100 px-5 py-3 dark:border-slate-800">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    أحدث عمليات تصدير التقارير الموثّقة في سجل التدقيق
                  </h3>
                </div>
                <div className="overflow-x-auto p-4">
                  <table className="w-full text-start text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                        <th className="py-2 text-start">الوقت</th>
                        <th className="py-2 text-start">المستخدم</th>
                        <th className="py-2 text-start">التقرير</th>
                        <th className="py-2 text-center">الصيغة</th>
                        <th className="py-2 text-end">الصفوف</th>
                        <th className="py-2 text-end">Correlation ID</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {operationsHealth.recent_exports.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-slate-400">
                            لم يتم تسجيل عمليات تصدير بعد.
                          </td>
                        </tr>
                      ) : (
                        operationsHealth.recent_exports.map((ex) => (
                          <tr key={ex.id}>
                            <td className="py-2 font-mono text-[11px]">
                              {ex.created_at.slice(0, 16).replace("T", " ")}
                            </td>
                            <td className="py-2 font-semibold">{ex.actor_name}</td>
                            <td className="py-2 font-mono">{ex.report_key}</td>
                            <td className="py-2 text-center">
                              <Badge variant="slate">{ex.format.toUpperCase()}</Badge>
                            </td>
                            <td className="py-2 text-end font-mono">{ex.row_count}</td>
                            <td className="py-2 text-end font-mono text-[10px] text-slate-400">
                              {ex.correlation_id ?? "—"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          ) : (
            <Card>
              <p className="p-6 text-center text-xs text-slate-500">
                بيانات صحة العمليات غير متاحة لصلاحيتك الحالية.
              </p>
            </Card>
          )}
        </div>
      ) : null}
    </div>
  );
}
