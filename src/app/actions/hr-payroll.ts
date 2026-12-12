"use server";

import { revalidatePath } from "next/cache";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { EmployeeStatus, HrAttendanceStatus } from "@/types";

export interface Wave2ActionResult<T = undefined> {
  status: "success" | "error";
  message: string;
  data?: T;
}

export async function updateEmployeePayrollProfileAction(input: {
  employeeId: string;
  baseSalary: number;
  housingAllowance: number;
  transportAllowance: number;
  otherAllowance: number;
  socialInsuranceEmployeePct: number;
  socialInsuranceEmployerPct: number;
  incomeTaxFixed: number;
  paymentMethod: "bank" | "cash";
  bankAccountIban?: string;
  annualLeaveQuotaDays: number;
  costCenterId?: string | null;
  status: EmployeeStatus;
}): Promise<Wave2ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (!hasTenantPermission(ctx, "hr.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تعديل هيكل راتب الموظف." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("update_employee_payroll_profile", {
    p_employee_id: input.employeeId,
    p_base_salary: input.baseSalary,
    p_housing_allowance: input.housingAllowance,
    p_transport_allowance: input.transportAllowance,
    p_other_allowance: input.otherAllowance,
    p_social_insurance_employee_pct: input.socialInsuranceEmployeePct,
    p_social_insurance_employer_pct: input.socialInsuranceEmployerPct,
    p_income_tax_fixed: input.incomeTaxFixed,
    p_payment_method: input.paymentMethod,
    p_bank_account_iban: input.bankAccountIban || null,
    p_annual_leave_quota_days: input.annualLeaveQuotaDays,
    p_cost_center_id: input.costCenterId || null,
    p_status: input.status,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/hr");
  revalidatePath("/hr/payroll");
  return { status: "success", message: "تم تحديث الهيكل المالي والبدلات للموظف بنجاح." };
}

export async function upsertAttendanceLogAction(input: {
  employeeId: string;
  workDate: string;
  status: HrAttendanceStatus;
  checkInTime?: string;
  checkOutTime?: string;
  workedHours: number;
  overtimeHours: number;
  notes?: string;
}): Promise<Wave2ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (!hasTenantPermission(ctx, "hr.attendance.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تسجيل الحضور والانصراف." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("upsert_hr_attendance_log", {
    p_tenant_id: ctx.activeTenant.id,
    p_employee_id: input.employeeId,
    p_work_date: input.workDate,
    p_status: input.status,
    p_check_in_time: input.checkInTime || "09:00",
    p_check_out_time: input.checkOutTime || "17:00",
    p_worked_hours: input.workedHours,
    p_overtime_hours: input.overtimeHours,
    p_notes: input.notes || null,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/hr/attendance");
  return { status: "success", message: "تم تسجيل حركة الحضور والانصراف بنجاح." };
}

export async function submitLeaveRequestAction(input: {
  employeeId: string;
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  reason?: string;
}): Promise<Wave2ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (
    !hasTenantPermission(ctx, "hr.attendance.manage") &&
    !hasTenantPermission(ctx, "hr.manage")
  ) {
    return { status: "error", message: "ليست لديك صلاحية تقديم طلبات الإجازات." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("submit_hr_leave_request", {
    p_tenant_id: ctx.activeTenant.id,
    p_employee_id: input.employeeId,
    p_leave_type_id: input.leaveTypeId,
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    p_reason: input.reason || null,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/hr/attendance");
  return { status: "success", message: "تم إرسال طلب الإجازة للمراجعة والاعتماد." };
}

export async function decideLeaveRequestAction(input: {
  requestId: string;
  decision: "approve" | "reject";
  rejectionReason?: string;
}): Promise<Wave2ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (!hasTenantPermission(ctx, "hr.attendance.manage")) {
    return { status: "error", message: "ليست لديك صلاحية اعتماد أو رفض الإجازات." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("decide_hr_leave_request", {
    p_request_id: input.requestId,
    p_decision: input.decision,
    p_rejection_reason: input.rejectionReason || null,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/hr/attendance");
  return {
    status: "success",
    message:
      input.decision === "approve"
        ? "تم اعتماد الإجازة وتحديث سجل الحضور تلقائيًا."
        : "تم رفض طلب الإجازة.",
  };
}

export async function generatePayrollRunAction(input: {
  fiscalPeriodId: string;
  runNumber: string;
  payDate: string;
  branchId?: string | null;
  salaryExpenseGlAccountId: string;
  payrollPayableGlAccountId: string;
  employerInsuranceGlAccountId?: string | null;
  deductionsPayableGlAccountId?: string | null;
  advancesGlAccountId?: string | null;
  overtimeMultiplier: number;
  notes?: string;
}): Promise<Wave2ActionResult<{ id: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (!hasTenantPermission(ctx, "hr.payroll.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إعداد مسيرات الرواتب." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("generate_payroll_run", {
    p_tenant_id: ctx.activeTenant.id,
    p_fiscal_period_id: input.fiscalPeriodId,
    p_run_number: input.runNumber,
    p_pay_date: input.payDate,
    p_branch_id: input.branchId || null,
    p_salary_expense_gl_account_id: input.salaryExpenseGlAccountId,
    p_payroll_payable_gl_account_id: input.payrollPayableGlAccountId,
    p_employer_insurance_gl_account_id: input.employerInsuranceGlAccountId || null,
    p_deductions_payable_gl_account_id: input.deductionsPayableGlAccountId || null,
    p_advances_gl_account_id: input.advancesGlAccountId || null,
    p_overtime_multiplier: input.overtimeMultiplier,
    p_notes: input.notes || null,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/hr/payroll");
  return {
    status: "success",
    message: "تم احتساب وتوليد مسير الرواتب وقسائم الموظفين بنجاح.",
    data: { id: String((data as { id: string }).id) },
  };
}

export async function approvePayrollRunAction(
  payrollRunId: string
): Promise<Wave2ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (!hasTenantPermission(ctx, "hr.payroll.manage")) {
    return { status: "error", message: "ليست لديك صلاحية اعتماد مسير الرواتب." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("approve_payroll_run", {
    p_payroll_run_id: payrollRunId,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/hr/payroll");
  return { status: "success", message: "تم اعتماد مسير الرواتب وجاهز للترحيل." };
}

export async function postPayrollRunAction(
  payrollRunId: string
): Promise<Wave2ActionResult<{ journalEntryId: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (
    !hasTenantPermission(ctx, "hr.payroll.post") ||
    !hasTenantPermission(ctx, "accounting.journals.post")
  ) {
    return { status: "error", message: "يلزم صلاحية ترحيل الرواتب وترحيل القيود." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("post_payroll_run", {
    p_payroll_run_id: payrollRunId,
  });

  if (error) return { status: "error", message: error.message };

  const row = Array.isArray(data) ? data[0] : data;
  revalidatePath("/hr/payroll");
  revalidatePath("/hr");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  revalidatePath("/accounting/budgets");
  revalidatePath("/reports");
  revalidatePath("/");

  return {
    status: "success",
    message: "تم ترحيل قيد استحقاق مسير الرواتب وتسوية السلف والخصومات بنجاح.",
    data: {
      journalEntryId: String(
        (row as { out_journal_entry_id?: string })?.out_journal_entry_id ?? ""
      ),
    },
  };
}

export async function payPayrollRunAction(input: {
  payrollRunId: string;
  treasuryAccountId: string;
  paymentDate: string;
}): Promise<Wave2ActionResult<{ journalEntryId: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (
    !hasTenantPermission(ctx, "hr.payroll.post") ||
    !hasTenantPermission(ctx, "accounting.journals.post")
  ) {
    return { status: "error", message: "يلزم صلاحية صرف الرواتب وترحيل القيود." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("pay_payroll_run", {
    p_payroll_run_id: input.payrollRunId,
    p_treasury_account_id: input.treasuryAccountId,
    p_payment_date: input.paymentDate,
  });

  if (error) return { status: "error", message: error.message };

  const row = Array.isArray(data) ? data[0] : data;
  revalidatePath("/hr/payroll");
  revalidatePath("/treasury");
  revalidatePath("/accounting/journals");
  revalidatePath("/reports");
  revalidatePath("/");

  return {
    status: "success",
    message: "تم صرف صافي مسير الرواتب وتحديث الخزينة/البنك والأستاذ العام بنجاح.",
    data: {
      journalEntryId: String(
        (row as { out_payment_journal_entry_id?: string })
          ?.out_payment_journal_entry_id ?? ""
      ),
    },
  };
}

export async function reversePayrollRunAction(input: {
  payrollRunId: string;
  reversalDate: string;
  reason: string;
}): Promise<Wave2ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (
    !hasTenantPermission(ctx, "hr.payroll.post") ||
    !hasTenantPermission(ctx, "accounting.journals.reverse")
  ) {
    return { status: "error", message: "ليست لديك صلاحية عكس مسيرات الرواتب." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("reverse_payroll_run", {
    p_payroll_run_id: input.payrollRunId,
    p_reversal_date: input.reversalDate,
    p_reason: input.reason,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/hr/payroll");
  revalidatePath("/hr");
  revalidatePath("/treasury");
  revalidatePath("/accounting/journals");
  revalidatePath("/reports");

  return { status: "success", message: "تم عكس مسير الرواتب وقيوده المحاسبية بنجاح." };
}
