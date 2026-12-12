import type { Metadata } from "next";
import { AttendanceLeaveWorkbench } from "@/components/hr/AttendanceLeaveWorkbench";
import { HrSubNav } from "@/components/hr/HrSubNav";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getHrAttendanceAndLeaveData } from "@/lib/hr/payroll-queries";

export const metadata: Metadata = {
  title: "الحضور والانصراف والإجازات | MK ERP",
};

export default async function HrAttendancePage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          الحضور والانصراف والإجازات
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const canRead =
    hasTenantPermission(session, "hr.attendance.read") ||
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
  const data = await getHrAttendanceAndLeaveData(
    tenant.id,
    session.activeBranchId
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          الحضور والانصراف والإجازات — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          تتبع الحضور اليومي، ساعات العمل الإضافي، والغياب، واعتماد طلبات الإجازات
          مع الربط المباشر بمسير الرواتب.
        </p>
      </div>

      <HrSubNav />

      <AttendanceLeaveWorkbench
        employees={data.employees}
        attendanceLogs={data.attendanceLogs}
        leaveTypes={data.leaveTypes}
        leaveRequests={data.leaveRequests}
        canManage={hasTenantPermission(session, "hr.attendance.manage")}
        isTenantWritable={session.isTenantWritable}
      />
    </div>
  );
}
