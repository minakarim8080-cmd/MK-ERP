"use server";

import { revalidatePath } from "next/cache";
import { recordAuditLog } from "@/lib/audit";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { EmployeeAdjustmentType } from "@/types";

export interface OperationsActionState {
  status: "idle" | "success" | "error";
  message: string | null;
}

export async function createExpenseCategoryAction(
  _prev: OperationsActionState,
  formData: FormData
): Promise<OperationsActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "expenses.create")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة فئات المصروفات." };
  }

  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const nameEn = String(formData.get("name_en") ?? "").trim();
  const glId = String(formData.get("default_gl_account_id") ?? "").trim() || null;

  if (!code || !nameAr || !nameEn) {
    return { status: "error", message: "الكود والاسم بالعربية والإنجليزية مطلوبة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("expense_categories").insert({
    tenant_id: ctx.activeTenant.id,
    code,
    name_ar: nameAr,
    name_en: nameEn,
    default_gl_account_id: glId,
    is_active: true,
  });

  if (error) {
    return {
      status: "error",
      message: error.code === "23505" ? "كود الفئة مستخدم بالفعل." : error.message,
    };
  }

  revalidatePath("/expenses");
  return { status: "success", message: `تم إنشاء فئة المصروف "${nameAr}" بنجاح.` };
}

export async function createExpenseVoucherAction(
  _prev: OperationsActionState,
  formData: FormData
): Promise<OperationsActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "expenses.create")) {
    return { status: "error", message: "ليست لديك صلاحية إنشاء سندات المصروفات." };
  }

  const voucherDate = String(formData.get("voucher_date") ?? "").trim();
  const categoryId = String(formData.get("category_id") ?? "").trim() || null;
  const expenseGlId = String(formData.get("expense_gl_account_id") ?? "").trim();
  const treasuryId = String(formData.get("treasury_account_id") ?? "").trim();
  const branchId = String(formData.get("branch_id") ?? "").trim() || null;
  const costCenterId = String(formData.get("cost_center_id") ?? "").trim() || null;
  const payee = String(formData.get("payee_name") ?? "").trim() || null;
  const description = String(formData.get("description") ?? "").trim();
  const amount = Number(formData.get("amount") ?? 0);
  const isRecurring = formData.get("is_recurring") === "on";
  const recurrenceInterval = isRecurring
    ? (String(formData.get("recurrence_interval") ?? "monthly").trim() as
        | "monthly"
        | "quarterly"
        | "yearly")
    : null;

  if (!voucherDate || !expenseGlId || !treasuryId || !description || !(amount > 0)) {
    return {
      status: "error",
      message: "يرجى استكمال التاريخ وحساب المصروف والخزينة والبيان ومبلغ موجب.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("expense_vouchers").insert({
    tenant_id: ctx.activeTenant.id,
    voucher_date: voucherDate,
    category_id: categoryId,
    expense_gl_account_id: expenseGlId,
    treasury_account_id: treasuryId,
    branch_id: branchId,
    cost_center_id: costCenterId,
    payee_name: payee,
    description,
    amount: amount.toFixed(4),
    is_recurring: isRecurring,
    recurrence_interval: recurrenceInterval,
    status: "draft",
    created_by: ctx.user.id,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/expenses");
  return { status: "success", message: "تم حفظ مسودة سند المصروف بنجاح." };
}

export async function approveExpenseVoucherAction(
  voucherId: string
): Promise<OperationsActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("approve_expense_voucher", {
    p_voucher_id: voucherId,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/expenses");
  return { status: "success", message: "تم اعتماد سند المصروف بنجاح." };
}

export async function postExpenseVoucherAction(
  voucherId: string
): Promise<OperationsActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("post_expense_voucher", {
    p_voucher_id: voucherId,
  });

  if (error) return { status: "error", message: error.message };

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/expenses");
  revalidatePath("/treasury");
  revalidatePath("/accounting/journals");
  revalidatePath("/reports");
  revalidatePath("/");

  return {
    status: "success",
    message: `تم ترحيل المصروف ${row?.voucher_number ?? ""} بالقيد ${row?.journal_entry_number ?? ""} بنجاح.`,
  };
}

export async function reverseExpenseVoucherAction(
  voucherId: string,
  reversalDate: string,
  reason: string
): Promise<OperationsActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("reverse_expense_voucher", {
    p_voucher_id: voucherId,
    p_reversal_date: reversalDate,
    p_reason: reason,
  });

  if (error) return { status: "error", message: error.message };

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/expenses");
  revalidatePath("/treasury");
  revalidatePath("/accounting/journals");
  revalidatePath("/reports");
  revalidatePath("/");

  return {
    status: "success",
    message: `تم عكس المصروف بالقيد العكسي ${row?.reversal_journal_entry_number ?? ""}.`,
  };
}

export async function createDepartmentAction(
  _prev: OperationsActionState,
  formData: FormData
): Promise<OperationsActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "hr.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة الأقسام." };
  }

  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const nameEn = String(formData.get("name_en") ?? "").trim();
  const branchId = String(formData.get("branch_id") ?? "").trim() || null;

  if (!code || !nameAr || !nameEn) {
    return { status: "error", message: "الكود والاسم بالعربية والإنجليزية مطلوبة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("departments").insert({
    tenant_id: ctx.activeTenant.id,
    branch_id: branchId,
    code,
    name_ar: nameAr,
    name_en: nameEn,
    is_active: true,
  });

  if (error) {
    return {
      status: "error",
      message: error.code === "23505" ? "كود القسم مستخدم بالفعل." : error.message,
    };
  }

  revalidatePath("/hr");
  return { status: "success", message: `تم إنشاء القسم "${nameAr}" بنجاح.` };
}

export async function createEmployeeAction(
  _prev: OperationsActionState,
  formData: FormData
): Promise<OperationsActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "hr.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة الموظفين." };
  }

  const code = String(formData.get("employee_code") ?? "").trim().toUpperCase();
  const fullNameAr = String(formData.get("full_name_ar") ?? "").trim();
  const fullNameEn = String(formData.get("full_name_en") ?? "").trim();
  const jobTitleAr = String(formData.get("job_title_ar") ?? "").trim();
  const deptId = String(formData.get("department_id") ?? "").trim() || null;
  const branchId = String(formData.get("branch_id") ?? "").trim() || null;
  const baseSalary = Number(formData.get("base_salary") ?? 0);
  const phone = String(formData.get("phone") ?? "").trim() || null;

  if (!code || !fullNameAr || !fullNameEn || !jobTitleAr) {
    return { status: "error", message: "يرجى استكمال كود الموظف والاسم والمسمى الوظيفي." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: created, error } = await supabase
    .from("employees")
    .insert({
      tenant_id: ctx.activeTenant.id,
      department_id: deptId,
      branch_id: branchId,
      employee_code: code,
      full_name_ar: fullNameAr,
      full_name_en: fullNameEn,
      job_title_ar: jobTitleAr,
      base_salary: Number.isFinite(baseSalary) && baseSalary >= 0 ? baseSalary.toFixed(4) : "0.0000",
      phone,
      status: "active",
    })
    .select("id")
    .single();

  if (error) {
    return {
      status: "error",
      message: error.code === "23505" ? "كود الموظف مستخدم بالفعل." : error.message,
    };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    branchId,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "hr.employee_created",
    entityType: "employee",
    entityId: created.id,
    metadata: { employee_code: code, full_name_ar: fullNameAr },
  });

  revalidatePath("/hr");
  return { status: "success", message: `تم تسجيل الموظف "${fullNameAr}" بنجاح.` };
}

export async function createEmployeeAdjustmentAction(
  _prev: OperationsActionState,
  formData: FormData
): Promise<OperationsActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "hr.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تسجيل السلف والحوافز." };
  }

  const employeeId = String(formData.get("employee_id") ?? "").trim();
  const adjType = String(formData.get("adjustment_type") ?? "advance") as EmployeeAdjustmentType;
  const adjDate = String(formData.get("adjustment_date") ?? "").trim();
  const amount = Number(formData.get("amount") ?? 0);
  const notes = String(formData.get("notes") ?? "").trim() || null;

  if (!employeeId || !adjDate || !(amount > 0)) {
    return { status: "error", message: "يرجى اختيار الموظف والتاريخ ومبلغ أكبر من صفر." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("employee_adjustments").insert({
    tenant_id: ctx.activeTenant.id,
    employee_id: employeeId,
    adjustment_type: adjType,
    adjustment_date: adjDate,
    amount: amount.toFixed(4),
    status: "approved",
    notes,
    created_by: ctx.user.id,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/hr");
  return { status: "success", message: "تم تسجيل الحركة الوظيفية بنجاح." };
}
