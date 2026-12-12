import type { Metadata } from "next";
import { HrSubNav } from "@/components/hr/HrSubNav";
import { PayrollWorkbench } from "@/components/hr/PayrollWorkbench";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getPayrollWorkbenchData } from "@/lib/hr/payroll-queries";

export const metadata: Metadata = {
  title: "مسيرات الرواتب والأجور | MK ERP",
};

export default async function HrPayrollPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          مسيرات الرواتب والأجور (IAS 19)
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const canRead =
    hasTenantPermission(session, "hr.payroll.read") ||
    hasTenantPermission(session, "hr.read");

  if (!canRead) {
    return (
      <div className="space-y-4">
        <HrSubNav />
        <AccessStateNotice variant="permission_denied" />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const data = await getPayrollWorkbenchData(tenant.id, session.activeBranchId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          مسيرات الرواتب والأجور (IAS 19) — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          احتساب آلي للرواتب، البدلات، الإضافي، الغياب، التأمينات، والسلف مع قيد
          استحقاق متوازن وصرف مباشر من الخزائن والبنوك.
        </p>
      </div>

      <HrSubNav />

      <PayrollWorkbench
        runs={data.runs}
        linesByRunId={data.linesByRunId}
        employees={data.employees}
        openPeriods={data.openPeriods}
        accounts={data.accounts}
        treasuryAccounts={data.treasuryAccounts}
        branches={data.branches}
        currencyCode={tenant.currency_code}
        activeBranchId={session.activeBranchId}
        canManage={hasTenantPermission(session, "hr.payroll.manage")}
        canPost={
          hasTenantPermission(session, "hr.payroll.post") &&
          hasTenantPermission(session, "accounting.journals.post")
        }
        isTenantWritable={session.isTenantWritable}
      />
    </div>
  );
}
