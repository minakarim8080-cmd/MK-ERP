import type { Metadata } from "next";
import { HrManager } from "@/components/hr/HrManager";
import { HrSubNav } from "@/components/hr/HrSubNav";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { getCostCenters } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import {
  getDepartments,
  getEmployeeAdjustments,
  getEmployees,
} from "@/lib/expenses/queries";

export const metadata: Metadata = {
  title: "الموارد البشرية",
};

export default async function HrPage() {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return (
      <Card>
        <p className="text-sm text-slate-600">يرجى تسجيل الدخول لعرض الموارد البشرية.</p>
      </Card>
    );
  }

  const tenantId = ctx.activeTenant.id;
  const [departments, employees, adjustments, costCenters] = await Promise.all([
    getDepartments(tenantId),
    getEmployees(tenantId, ctx.activeBranchId),
    getEmployeeAdjustments(tenantId, 40),
    getCostCenters(tenantId),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            الموارد البشرية والرواتب — {ctx.activeTenant.name}
          </h1>
          <Badge variant="brand">هيكل الأجور + الحضور + الإجازات + المسيرات</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          إدارة الأقسام، ملفات الموظفين، البدلات والتأمينات، الحضور والإجازات، ومسيرات الرواتب المرحّلة محاسبيًا.
        </p>
      </div>

      <HrSubNav />

      <HrManager
        currencyCode={ctx.activeTenant.currency_code}
        departments={departments}
        employees={employees}
        adjustments={adjustments}
        branches={ctx.branches}
        costCenters={costCenters}
        canManage={hasTenantPermission(ctx, "hr.manage")}
        isTenantWritable={ctx.isTenantWritable}
      />
    </div>
  );
}
