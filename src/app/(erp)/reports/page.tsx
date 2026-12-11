import type { Metadata } from "next";
import { ReportsCenterClient } from "@/components/reports/ReportsCenterClient";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { getSessionContext } from "@/lib/auth/session-context";
import {
  getBalanceSheetReport,
  getBranchComparisonReport,
  getCashFlowReport,
  getIncomeStatementReport,
} from "@/lib/reports/queries";
import { getTenantOperationsHealth } from "@/lib/operations/phase4-queries";

export const metadata: Metadata = {
  title: "مركز التقارير المالية والتحليلات (IFRS)",
};

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await getSessionContext();

  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return (
      <Card>
        <p className="text-sm text-slate-600">يرجى تسجيل الدخول لعرض مركز التقارير.</p>
      </Card>
    );
  }

  const now = new Date();
  const yearStart = `${now.getUTCFullYear()}-01-01`;
  const today = now.toISOString().slice(0, 10);
  const fromDate = sp.from || yearStart;
  const toDate = sp.to || today;
  const tenantId = ctx.activeTenant.id;

  const [incomeStatement, balanceSheet, cashFlow, branchComparison, operationsHealth] =
    await Promise.all([
      getIncomeStatementReport(tenantId, fromDate, toDate, ctx.activeBranchId),
      getBalanceSheetReport(tenantId, toDate, ctx.activeBranchId),
      getCashFlowReport(tenantId, fromDate, toDate, ctx.activeBranchId),
      getBranchComparisonReport(tenantId, fromDate, toDate),
      getTenantOperationsHealth(tenantId),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            مركز التقارير المالية والتحليلات (IFRS)
          </h1>
          <Badge variant="brand">أرقام فعلية 100% من الأستاذ العام</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          قائمة الدخل، قائمة المركز المالي، التدفقات النقدية، ومقارنة ربحية ومخزون الفروع بدقة NUMERIC.
        </p>
      </div>

      <ReportsCenterClient
        currencyCode={ctx.activeTenant.currency_code}
        fromDate={fromDate}
        toDate={toDate}
        incomeStatement={incomeStatement}
        balanceSheet={balanceSheet}
        cashFlow={cashFlow}
        branchComparison={branchComparison}
        operationsHealth={operationsHealth}
      />
    </div>
  );
}
