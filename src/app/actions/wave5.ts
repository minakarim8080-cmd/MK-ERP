"use server";

import { revalidatePath } from "next/cache";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface Wave5ActionResult<T = undefined> {
  status: "success" | "error";
  message: string;
  data?: T;
}

// =============================================================================
// 1. Direct Invoice Payment Settlement (Partial / Full)
// =============================================================================
export async function registerInvoicePaymentAction(input: {
  invoiceKind: "sales" | "purchase";
  invoiceId: string;
  treasuryAccountId: string;
  paymentDate: string;
  amount: number;
  referenceNumber?: string | null;
  notes?: string | null;
}): Promise<
  Wave5ActionResult<{
    voucherId: string;
    journalEntryId: string | null;
    paidAmount: number;
    balanceDue: number;
    paymentStatus: string;
  }>
> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (
    !hasTenantPermission(ctx, "treasury.vouchers.create") ||
    !hasTenantPermission(ctx, "treasury.vouchers.post")
  ) {
    return {
      status: "error",
      message: "يتطلب تسجيل الدفعات صلاحيات إنشاء وترحيل سندات الخزينة.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(
    "register_invoice_payment_settlement",
    {
      p_tenant_id: ctx.activeTenant.id,
      p_invoice_kind: input.invoiceKind,
      p_invoice_id: input.invoiceId,
      p_treasury_account_id: input.treasuryAccountId,
      p_payment_date: input.paymentDate,
      p_amount: input.amount,
      p_reference_number: input.referenceNumber?.trim() || null,
      p_notes: input.notes?.trim() || null,
    }
  );

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data)
    ? (data[0] as Record<string, unknown> | undefined)
    : undefined;

  revalidatePath("/sales");
  revalidatePath(`/sales/${input.invoiceId}`);
  revalidatePath("/purchases");
  revalidatePath(`/purchases/${input.invoiceId}`);
  revalidatePath("/treasury");
  revalidatePath("/treasury/vouchers");
  revalidatePath("/parties");
  revalidatePath("/parties/aging");
  revalidatePath("/accounting");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");

  return {
    status: "success",
    message:
      input.invoiceKind === "sales"
        ? "تم تسجيل دفعة التحصيل وترحيل سند القبض والقيد المحاسبي وتحديث رصيد الفاتورة."
        : "تم تسجيل دفعة السداد وترحيل سند الصرف والقيد المحاسبي وتحديث رصيد الفاتورة.",
    data: {
      voucherId: String(row?.out_voucher_id ?? ""),
      journalEntryId: row?.out_journal_entry_id
        ? String(row.out_journal_entry_id)
        : null,
      paidAmount: Number(row?.out_paid_amount ?? 0),
      balanceDue: Number(row?.out_balance_due ?? 0),
      paymentStatus: String(row?.out_payment_status ?? "partial"),
    },
  };
}

// =============================================================================
// 2. Year-End Closing Engine to Retained Earnings
// =============================================================================
export async function closeFiscalYearToRetainedEarningsAction(input: {
  fiscalYearId: string;
  retainedEarningsAccountId: string;
  notes?: string | null;
}): Promise<
  Wave5ActionResult<{
    closingJournalEntryId: string | null;
    netIncome: number;
  }>
> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (
    !hasTenantPermission(ctx, "accounting.fiscal.manage") ||
    !hasTenantPermission(ctx, "accounting.journals.post")
  ) {
    return {
      status: "error",
      message: "يتطلب الإقفال السنوي صلاحيات إدارة الفترات وترحيل القيود.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(
    "close_fiscal_year_to_retained_earnings",
    {
      p_fiscal_year_id: input.fiscalYearId,
      p_retained_earnings_account_id: input.retainedEarningsAccountId,
      p_notes: input.notes?.trim() || null,
    }
  );

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data)
    ? (data[0] as Record<string, unknown> | undefined)
    : undefined;

  revalidatePath("/accounting");
  revalidatePath("/accounting/fiscal-years");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  revalidatePath("/reports");

  const netIncome = Number(row?.out_net_income ?? 0);
  return {
    status: "success",
    message: `تم الإقفال السنوي وترحيل صافي النتيجة (${netIncome.toFixed(2)}) إلى حساب الأرباح المبقاة بنجاح.`,
    data: {
      closingJournalEntryId: row?.out_closing_journal_entry_id
        ? String(row.out_closing_journal_entry_id)
        : null,
      netIncome,
    },
  };
}

// =============================================================================
// 3. Projects, Tasks & Billable Timesheets Actions
// =============================================================================
export async function upsertProjectAction(input: {
  projectId?: string | null;
  branchId: string;
  code: string;
  nameAr: string;
  nameEn?: string;
  customerId?: string | null;
  costCenterId?: string | null;
  managerEmployeeId?: string | null;
  billingMode: "fixed_fee" | "time_and_materials" | "internal";
  budgetAmount: number;
  hourlyBillRate: number;
  startDate: string;
  endDate?: string | null;
  status: "planning" | "active" | "on_hold" | "completed" | "cancelled";
  notes?: string | null;
}): Promise<Wave5ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "projects.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة المشاريع." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("upsert_erp_project", {
    p_tenant_id: ctx.activeTenant.id,
    p_project_id: input.projectId || null,
    p_branch_id: input.branchId,
    p_code: input.code,
    p_name_ar: input.nameAr,
    p_name_en: input.nameEn?.trim() || input.nameAr,
    p_customer_id: input.customerId || null,
    p_cost_center_id: input.costCenterId || null,
    p_manager_employee_id: input.managerEmployeeId || null,
    p_billing_mode: input.billingMode,
    p_budget_amount: input.budgetAmount,
    p_hourly_bill_rate: input.hourlyBillRate,
    p_start_date: input.startDate,
    p_end_date: input.endDate || null,
    p_status: input.status,
    p_notes: input.notes?.trim() || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/projects");
  return { status: "success", message: `تم حفظ المشروع (${input.code}) بنجاح.` };
}

export async function upsertProjectTaskAction(input: {
  projectId: string;
  taskId?: string | null;
  titleAr?: string;
  assignedEmployeeId?: string | null;
  stage?: "todo" | "in_progress" | "review" | "done";
  priority?: "low" | "medium" | "high" | "urgent";
  estimatedHours?: number;
  dueDate?: string | null;
}): Promise<Wave5ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "projects.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة المهام." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("upsert_erp_project_task", {
    p_tenant_id: ctx.activeTenant.id,
    p_project_id: input.projectId,
    p_task_id: input.taskId || null,
    p_title_ar: input.titleAr?.trim() || null,
    p_title_en: input.titleAr?.trim() || null,
    p_assigned_employee_id: input.assignedEmployeeId || null,
    p_stage: input.stage || "todo",
    p_priority: input.priority || "medium",
    p_estimated_hours: input.estimatedHours ?? 0,
    p_due_date: input.dueDate || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/projects");
  return { status: "success", message: "تم تحديث المهمة بنجاح." };
}

export async function logProjectTimesheetAction(input: {
  projectId: string;
  employeeId: string;
  taskId?: string | null;
  workDate: string;
  hours: number;
  hourlyBillRate?: number | null;
  isBillable: boolean;
  notes?: string | null;
}): Promise<Wave5ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "projects.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تسجيل ساعات العمل." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("log_erp_project_timesheet", {
    p_tenant_id: ctx.activeTenant.id,
    p_project_id: input.projectId,
    p_employee_id: input.employeeId,
    p_task_id: input.taskId || null,
    p_work_date: input.workDate,
    p_hours: input.hours,
    p_hourly_bill_rate: input.hourlyBillRate ?? null,
    p_is_billable: input.isBillable,
    p_notes: input.notes?.trim() || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/projects");
  return { status: "success", message: "تم تسجيل ساعات العمل في المشروع بنجاح." };
}

export async function billProjectTimesheetsAction(input: {
  projectId: string;
  invoiceDate: string;
  dueDate: string;
  receivableGlAccountId?: string | null;
  salesGlAccountId?: string | null;
  serviceItemId?: string | null;
}): Promise<Wave5ActionResult<{ salesInvoiceId: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (
    !hasTenantPermission(ctx, "projects.bill") ||
    !hasTenantPermission(ctx, "sales.create")
  ) {
    return {
      status: "error",
      message: "يتطلب إصدار الفاتورة صلاحيات فوترة المشاريع وإنشاء المبيعات.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(
    "bill_project_timesheets_to_sales_invoice",
    {
      p_project_id: input.projectId,
      p_invoice_date: input.invoiceDate,
      p_due_date: input.dueDate,
      p_receivable_gl_account_id: input.receivableGlAccountId || null,
      p_sales_gl_account_id: input.salesGlAccountId || null,
      p_service_item_id: input.serviceItemId || null,
    }
  );

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/projects");
  revalidatePath("/sales");
  return {
    status: "success",
    message: "تم تحويل ساعات العمل غير المفوترة إلى مسودة فاتورة مبيعات بنجاح.",
    data: { salesInvoiceId: String(data) },
  };
}

// =============================================================================
// 4. Customer Support Helpdesk Actions
// =============================================================================
export async function createSupportTicketAction(input: {
  subject: string;
  description?: string | null;
  category: "technical" | "billing" | "delivery" | "inquiry" | "complaint";
  priority: "low" | "medium" | "high" | "urgent";
  customerId?: string | null;
  projectId?: string | null;
  branchId?: string | null;
  assignedEmployeeId?: string | null;
}): Promise<Wave5ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "support.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة تذاكر الدعم." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("create_support_ticket", {
    p_tenant_id: ctx.activeTenant.id,
    p_subject: input.subject,
    p_description: input.description?.trim() || null,
    p_category: input.category,
    p_priority: input.priority,
    p_customer_id: input.customerId || null,
    p_project_id: input.projectId || null,
    p_branch_id: input.branchId || null,
    p_assigned_employee_id: input.assignedEmployeeId || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/support");
  return { status: "success", message: "تم فتح تذكرة الدعم الفني وتحديد موعد SLA." };
}

export async function updateSupportTicketStatusAction(input: {
  ticketId: string;
  status: "open" | "in_progress" | "waiting_customer" | "resolved" | "closed";
  resolutionNotes?: string | null;
  assignedEmployeeId?: string | null;
}): Promise<Wave5ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "support.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تحديث تذاكر الدعم." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("update_support_ticket_status", {
    p_ticket_id: input.ticketId,
    p_status: input.status,
    p_resolution_notes: input.resolutionNotes?.trim() || null,
    p_assigned_employee_id: input.assignedEmployeeId || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/support");
  return { status: "success", message: "تم تحديث حالة التذكرة بنجاح." };
}
