"use client";

import { useMemo, useState, useTransition } from "react";
import { CalendarCheck2, Check, Clock, Plus, X } from "lucide-react";
import {
  decideLeaveRequestAction,
  submitLeaveRequestAction,
  upsertAttendanceLogAction,
} from "@/app/actions/hr-payroll";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type {
  EmployeeRecord,
  HrAttendanceLogRecord,
  HrAttendanceStatus,
  HrLeaveRequestRecord,
  HrLeaveRequestStatus,
  HrLeaveTypeRecord,
} from "@/types";

const ATT_STATUS_META: Record<
  HrAttendanceStatus,
  { label: string; variant: BadgeVariant }
> = {
  present: { label: "حاضر", variant: "emerald" },
  late: { label: "متأخر", variant: "amber" },
  half_day: { label: "نصف يوم", variant: "amber" },
  absent: { label: "غائب", variant: "rose" },
  remote: { label: "عمل عن بُعد", variant: "brand" },
  on_leave: { label: "في إجازة", variant: "slate" },
};

const LEAVE_STATUS_META: Record<
  HrLeaveRequestStatus,
  { label: string; variant: BadgeVariant }
> = {
  pending: { label: "بانتظار الاعتماد", variant: "amber" },
  approved: { label: "معتمدة", variant: "emerald" },
  rejected: { label: "مرفوضة", variant: "rose" },
  cancelled: { label: "ملغاة", variant: "slate" },
};

interface AttendanceLeaveWorkbenchProps {
  employees: EmployeeRecord[];
  attendanceLogs: HrAttendanceLogRecord[];
  leaveTypes: HrLeaveTypeRecord[];
  leaveRequests: HrLeaveRequestRecord[];
  canManage: boolean;
  isTenantWritable: boolean;
}

export function AttendanceLeaveWorkbench({
  employees,
  attendanceLogs,
  leaveTypes,
  leaveRequests,
  canManage,
  isTenantWritable,
}: AttendanceLeaveWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<"attendance" | "leaves">("attendance");

  const today = new Date().toISOString().slice(0, 10);
  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status !== "terminated"),
    [employees]
  );

  // Attendance form state
  const [attEmpId, setAttEmpId] = useState(activeEmployees[0]?.id ?? "");
  const [attDate, setAttDate] = useState(today);
  const [attStatus, setAttStatus] = useState<HrAttendanceStatus>("present");
  const [checkIn, setCheckIn] = useState("09:00");
  const [checkOut, setCheckOut] = useState("17:00");
  const [workedHours, setWorkedHours] = useState(8);
  const [overtimeHours, setOvertimeHours] = useState(0);
  const [attNotes, setAttNotes] = useState("");

  // Leave request form state
  const [leaveEmpId, setLeaveEmpId] = useState(activeEmployees[0]?.id ?? "");
  const [leaveTypeId, setLeaveTypeId] = useState(leaveTypes[0]?.id ?? "");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [leaveReason, setLeaveReason] = useState("");

  const kpis = useMemo(() => {
    const presentCount = attendanceLogs.filter(
      (l) => l.status === "present" || l.status === "remote" || l.status === "late"
    ).length;
    const totalOvertime = attendanceLogs.reduce(
      (acc, l) => acc + l.overtime_hours,
      0
    );
    const pendingLeaves = leaveRequests.filter((r) => r.status === "pending").length;
    const approvedLeaveDays = leaveRequests
      .filter((r) => r.status === "approved")
      .reduce((acc, r) => acc + r.total_days, 0);
    return { presentCount, totalOvertime, pendingLeaves, approvedLeaveDays };
  }, [attendanceLogs, leaveRequests]);

  const handleSaveAttendance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!attEmpId) {
      pushToast({ title: "تنبيه", description: "اختر الموظف أولًا.", variant: "error" });
      return;
    }
    startTransition(async () => {
      const res = await upsertAttendanceLogAction({
        employeeId: attEmpId,
        workDate: attDate,
        status: attStatus,
        checkInTime: checkIn,
        checkOutTime: checkOut,
        workedHours,
        overtimeHours,
        notes: attNotes,
      });
      pushToast({
        title: res.status === "success" ? "تم الحفظ" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") setAttNotes("");
    });
  };

  const handleSubmitLeave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!leaveEmpId || !leaveTypeId) {
      pushToast({
        title: "تنبيه",
        description: "يرجى تحديد الموظف ونوع الإجازة.",
        variant: "error",
      });
      return;
    }
    startTransition(async () => {
      const res = await submitLeaveRequestAction({
        employeeId: leaveEmpId,
        leaveTypeId,
        startDate,
        endDate,
        reason: leaveReason,
      });
      pushToast({
        title: res.status === "success" ? "تم الإرسال" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") setLeaveReason("");
    });
  };

  const handleDecideLeave = (
    requestId: string,
    decision: "approve" | "reject"
  ) => {
    const rejectionReason =
      decision === "reject"
        ? window.prompt("سبب رفض طلب الإجازة (اختياري):") ?? ""
        : undefined;
    if (decision === "reject" && rejectionReason === null) return;

    startTransition(async () => {
      const res = await decideLeaveRequestAction({
        requestId,
        decision,
        rejectionReason,
      });
      pushToast({
        title: res.status === "success" ? "تم التحديث" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const attColumns: DataTableColumn<HrAttendanceLogRecord>[] = [
    {
      id: "date",
      header: "التاريخ",
      accessor: (r) => r.work_date,
      sortable: true,
      render: (r) => <span className="font-mono text-xs">{r.work_date}</span>,
    },
    {
      id: "emp",
      header: "الموظف",
      accessor: (r) => `${r.employee_code ?? ""} ${r.employee_name_ar ?? ""}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {r.employee_name_ar}
          </p>
          <p className="font-mono text-[11px] text-slate-500">
            {r.employee_code ?? "—"} • {r.branch_name ?? "عام"}
          </p>
        </div>
      ),
    },
    {
      id: "times",
      header: "الحضور / الانصراف",
      accessor: (r) => `${r.check_in_time ?? ""} ${r.check_out_time ?? ""}`,
      render: (r) => (
        <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
          {r.check_in_time ? r.check_in_time.slice(0, 5) : "—"} ←{" "}
          {r.check_out_time ? r.check_out_time.slice(0, 5) : "—"}
        </span>
      ),
    },
    {
      id: "hours",
      header: "ساعات العمل / الإضافي",
      accessor: (r) => r.worked_hours,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs tabular-nums">
          {r.worked_hours.toFixed(1)} س{" "}
          {r.overtime_hours > 0 ? (
            <span className="text-emerald-600">
              (+{r.overtime_hours.toFixed(1)} إضافي)
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => r.status,
      render: (r) => {
        const meta = ATT_STATUS_META[r.status] ?? ATT_STATUS_META.present;
        return <Badge variant={meta.variant}>{meta.label}</Badge>;
      },
    },
  ];

  const leaveColumns: DataTableColumn<HrLeaveRequestRecord>[] = [
    {
      id: "emp",
      header: "الموظف",
      accessor: (r) => r.employee_name_ar ?? "",
      sortable: true,
      render: (r) => (
        <div>
          <p className="text-xs font-semibold">{r.employee_name_ar}</p>
          <p className="font-mono text-[11px] text-slate-500">
            {r.employee_code ?? "—"}
          </p>
        </div>
      ),
    },
    {
      id: "type",
      header: "نوع الإجازة",
      accessor: (r) => r.leave_type_name_ar ?? "",
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium">{r.leave_type_name_ar}</span>
          <Badge variant={r.is_paid ? "emerald" : "amber"}>
            {r.is_paid ? "مدفوعة" : "بدون راتب"}
          </Badge>
        </div>
      ),
    },
    {
      id: "dates",
      header: "الفترة",
      accessor: (r) => r.start_date,
      render: (r) => (
        <span className="font-mono text-xs">
          {r.start_date} ← {r.end_date} ({r.total_days} يوم)
        </span>
      ),
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => r.status,
      render: (r) => {
        const meta = LEAVE_STATUS_META[r.status];
        return <Badge variant={meta.variant}>{meta.label}</Badge>;
      },
    },
    {
      id: "actions",
      header: "الإجراء",
      accessor: (r) => r.id,
      render: (r) =>
        canManage && isTenantWritable && r.status === "pending" ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isPending}
              onClick={() => handleDecideLeave(r.id, "approve")}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              اعتماد
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => handleDecideLeave(r.id, "reject")}
              className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5" />
              رفض
            </button>
          </div>
        ) : (
          <span className="text-[11px] text-slate-400">{r.reason || "—"}</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-xs font-medium text-slate-500">سجلات الحضور (آخر 150)</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {kpis.presentCount}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">إجمالي الساعات الإضافية</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {kpis.totalOvertime.toFixed(1)} س
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">طلبات إجازة معلقة</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
            {kpis.pendingLeaves}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">أيام الإجازات المعتمدة</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-brand-700 dark:text-brand-400">
            {kpis.approvedLeaveDays.toFixed(1)} يوم
          </p>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setTab("attendance")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            tab === "attendance"
              ? "bg-brand-700 text-white"
              : "border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          }`}
        >
          <Clock className="h-4 w-4" />
          <span>سجل الحضور والانصراف والإضافي</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("leaves")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            tab === "leaves"
              ? "bg-brand-700 text-white"
              : "border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          }`}
        >
          <CalendarCheck2 className="h-4 w-4" />
          <span>طلبات الإجازات والاعتمادات ({kpis.pendingLeaves} معلق)</span>
        </button>
      </div>

      {tab === "attendance" ? (
        <>
          {canManage && isTenantWritable ? (
            <Card>
              <CardHeader
                title="تسجيل حركة حضور / انصراف / عمل إضافي"
                subtitle="تُربط الساعات الإضافية وأيام الغياب تلقائيًا باحتساب مسير الرواتب الشهري"
              />
              <form
                onSubmit={handleSaveAttendance}
                className="grid grid-cols-1 gap-3 sm:grid-cols-4"
              >
                <select
                  value={attEmpId}
                  onChange={(e) => setAttEmpId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">اختر الموظف *</option>
                  {activeEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.employee_code} — {emp.full_name_ar}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                  required
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <select
                  value={attStatus}
                  onChange={(e) =>
                    setAttStatus(e.target.value as HrAttendanceStatus)
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="present">حاضر</option>
                  <option value="late">متأخر</option>
                  <option value="half_day">نصف يوم (خصم 0.5 يوم)</option>
                  <option value="absent">غائب (خصم يوم)</option>
                  <option value="remote">عمل عن بُعد</option>
                </select>
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={checkIn}
                    onChange={(e) => setCheckIn(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    type="time"
                    value={checkOut}
                    onChange={(e) => setCheckOut(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="24"
                  value={workedHours}
                  onChange={(e) => setWorkedHours(Number(e.target.value))}
                  placeholder="ساعات العمل"
                  className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="16"
                  value={overtimeHours}
                  onChange={(e) => setOvertimeHours(Number(e.target.value))}
                  placeholder="ساعات إضافية"
                  className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="text"
                  value={attNotes}
                  onChange={(e) => setAttNotes(e.target.value)}
                  placeholder="ملاحظات الحضور..."
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  <span>{isPending ? "جاري الحفظ..." : "تسجيل الحضور"}</span>
                </button>
              </form>
            </Card>
          ) : null}

          <Card>
            <DataTable
              rows={attendanceLogs}
              columns={attColumns}
              getRowId={(r) => r.id}
              exportFilename="mk-erp-hr-attendance"
              emptyMessage="لا توجد سجلات حضور مسجلة بعد."
            />
          </Card>
        </>
      ) : (
        <>
          {canManage && isTenantWritable ? (
            <Card>
              <CardHeader
                title="تقديم طلب إجازة جديد"
                subtitle="عند اعتماد الإجازة يتم تحديث سجل الحضور تلقائيًا، وتُخصم الإجازات غير المدفوعة من مسير الراتب"
              />
              <form
                onSubmit={handleSubmitLeave}
                className="grid grid-cols-1 gap-3 sm:grid-cols-6"
              >
                <select
                  value={leaveEmpId}
                  onChange={(e) => setLeaveEmpId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">اختر الموظف *</option>
                  {activeEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.employee_code} — {emp.full_name_ar}
                    </option>
                  ))}
                </select>
                <select
                  value={leaveTypeId}
                  onChange={(e) => setLeaveTypeId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {leaveTypes.map((lt) => (
                    <option key={lt.id} value={lt.id}>
                      {lt.name_ar} ({lt.is_paid ? "مدفوعة" : "بدون راتب"})
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="text"
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  placeholder="السبب..."
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  <span>{isPending ? "جاري الإرسال..." : "تقديم الطلب"}</span>
                </button>
              </form>
            </Card>
          ) : null}

          <Card>
            <DataTable
              rows={leaveRequests}
              columns={leaveColumns}
              getRowId={(r) => r.id}
              exportFilename="mk-erp-hr-leave-requests"
              emptyMessage="لا توجد طلبات إجازة مسجلة بعد."
            />
          </Card>
        </>
      )}
    </div>
  );
}
