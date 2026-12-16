import type { Metadata } from "next";
import { ExpensesManager } from "@/components/expenses/ExpensesManager";
import { ExpenseClaimsPanel } from "@/components/expenses/ExpenseClaimsPanel";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { formatMoney } from "@/lib/accounting/format";
import {
  getChartOfAccountsData,
  getCostCenters,
} from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import {
  getExpenseCategories,
  getExpenseVouchers,
} from "@/lib/expenses/queries";
import { getExpenseClaimsData } from "@/lib/operations/phase4-queries";
import { getTreasuryAccounts } from "@/lib/treasury/queries";

export const metadata: Metadata = {
  title: "المصروفات وعهد الموظفين",
};

export default async function ExpensesPage() {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return (
      <Card>
        <p className="text-sm text-slate-600">يرجى تسجيل الدخول لعرض المصروفات.</p>
      </Card>
    );
  }

  const tenantId = ctx.activeTenant.id;
  const [categories, vouchers, claims, coa, costCenters, treasuryAccounts] =
    await Promise.all([
      getExpenseCategories(tenantId),
      getExpenseVouchers(tenantId, ctx.activeBranchId),
      getExpenseClaimsData(tenantId),
      getChartOfAccountsData(tenantId),
      getCostCenters(tenantId),
      getTreasuryAccounts(tenantId),
    ]);

  const expenseAccounts = coa.accounts.filter((a) => a.is_active && a.is_postable);
  const postedTotal = vouchers
    .filter((v) => v.status === "posted")
    .reduce((s, v) => s + v.amount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              المصروفات التشغيلية والإدارية
            </h1>
            <Badge variant="brand">اعتمادات + مراكز تكلفة + GL</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            سندات المصروفات والفئات المتكررة مع مسار الاعتماد والترحيل الذري للأستاذ العام والخزينة.
          </p>
        </div>

        <Card className="px-4 py-2.5">
          <p className="text-[11px] text-slate-500">إجمالي المصروفات المرحّلة</p>
          <p className="font-mono text-base font-bold text-rose-700 dark:text-rose-400">
            {formatMoney(postedTotal, ctx.activeTenant.currency_code)}
          </p>
        </Card>
      </div>

      <ExpensesManager
        currencyCode={ctx.activeTenant.currency_code}
        categories={categories}
        vouchers={vouchers}
        expenseAccounts={expenseAccounts}
        treasuryAccounts={treasuryAccounts}
        branches={ctx.branches}
        costCenters={costCenters}
        canCreate={hasTenantPermission(ctx, "expenses.create")}
        canApprove={hasTenantPermission(ctx, "expenses.approve")}
        canPost={hasTenantPermission(ctx, "expenses.post")}
        canReverse={hasTenantPermission(ctx, "expenses.reverse")}
      />

      <ExpenseClaimsPanel
        currencyCode={ctx.activeTenant.currency_code}
        claims={claims}
        categories={categories}
        expenseAccounts={expenseAccounts}
        treasuryAccounts={treasuryAccounts}
        branches={ctx.branches}
        costCenters={costCenters}
        canSubmit={
          hasTenantPermission(ctx, "expenses.claims.manage") ||
          hasTenantPermission(ctx, "expenses.create")
        }
        canApprove={hasTenantPermission(ctx, "expenses.approve")}
        canPost={hasTenantPermission(ctx, "expenses.post")}
      />
    </div>
  );
}
