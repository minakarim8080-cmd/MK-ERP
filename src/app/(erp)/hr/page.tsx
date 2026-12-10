import { HrManager } from "@/components/hr/HrManager";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import {
  getDepartments,
  getEmployeeAdjustments,
  getEmployees,
} from "@/lib/expenses/queries";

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
  const [departments, employees, adjustments] = await Promise.all([
    getDepartments(tenantId),
    getEmployees(tenantId, ctx.activeBranchId),
    getEmployeeAdjustments(tenantId, 40),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            الموارد البشرية والرواتب (التأسيس)
          </h1>
          <Badge variant="brand">أقسام + موظفون + سلف وحوافز</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          بنية معيارية لإدارة الأقسام والموظفين والسلف والخصومات والحوافز جاهزة للتوسع في مسيرات الرواتب.
        </p>
      </div>

      <HrManager
        currencyCode={ctx.activeTenant.currency_code}
        departments={departments}
        employees={employees}
        adjustments={adjustments}
        branches={ctx.branches}
        canManage={hasTenantPermission(ctx, "hr.manage")}
      />
    </div>
  );
}
