import type { Metadata } from "next";
import { AccountingSubNav } from "@/components/accounting/AccountingSubNav";
import { BudgetsWorkbench } from "@/components/accounting/BudgetsWorkbench";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getBudgetsWorkbenchData } from "@/lib/accounting/assets-budgets-queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "الموازنات التقديرية والانحرافات | MK ERP",
};

export default async function BudgetsPage({
  searchParams,
}: {
  searchParams: Promise<{ budgetId?: string; periodId?: string }>;
}) {
  const [session, sp] = await Promise.all([getSessionContext(), searchParams]);

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          الموازنات التقديرية وتحليل الانحرافات
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const canRead =
    hasTenantPermission(session, "accounting.budgets.read") ||
    hasTenantPermission(session, "accounting.reports.read");
  if (!canRead) {
    return (
      <div className="space-y-4">
        <AccountingSubNav />
        <AccessStateNotice variant="permission_denied" />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const data = await getBudgetsWorkbenchData(
    tenant.id,
    sp?.budgetId ?? null,
    sp?.periodId ?? null
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          الموازنات التقديرية وتحليل الانحرافات — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          مقارنة لحظية بين المستهدفات السنوية/الشهرية والأرصدة الفعلية المرحّلة
          في الأستاذ العام حسب الفرع ومركز التكلفة.
        </p>
      </div>

      <AccountingSubNav />

      <BudgetsWorkbench
        budgets={data.budgets}
        activeBudgetId={data.activeBudgetId}
        selectedPeriodId={sp?.periodId ?? null}
        budgetLines={data.budgetLines}
        varianceRows={data.varianceRows}
        fiscalYears={data.fiscalYears}
        fiscalPeriods={data.fiscalPeriods}
        accounts={data.accounts}
        branches={data.branches}
        costCenters={data.costCenters}
        currencyCode={tenant.currency_code}
        canManage={hasTenantPermission(session, "accounting.budgets.manage")}
        isTenantWritable={session.isTenantWritable}
      />
    </div>
  );
}
