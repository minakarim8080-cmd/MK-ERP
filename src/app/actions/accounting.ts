"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAccountActivitySummary } from "@/lib/accounting/queries";
import { recordAuditLog } from "@/lib/audit";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AccountActivitySummary,
  AccountTypeCode,
  AuditLogRecord,
  FinancialStatementType,
  JournalSourceModule,
  NormalBalance,
  ValidatedCoaRow,
} from "@/types";

export interface AccountingActionState {
  status: "idle" | "success" | "error";
  message: string | null;
}

const DEFAULT_NORMAL_BALANCE: Record<AccountTypeCode, NormalBalance> = {
  asset: "debit",
  expense: "debit",
  liability: "credit",
  equity: "credit",
  revenue: "credit",
};

// ----------------------------------------------------------------------------
// Chart of Accounts Actions
// ----------------------------------------------------------------------------
export async function createAccountAction(
  _prevState: AccountingActionState,
  formData: FormData
): Promise<AccountingActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "accounting.coa.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة شجرة الحسابات." };
  }

  const accountCode = String(formData.get("account_code") ?? "").trim();
  const accountNameAr = String(formData.get("account_name_ar") ?? "").trim();
  const accountNameEn =
    String(formData.get("account_name_en") ?? "").trim() || accountNameAr;
  const accountTypeCode = String(
    formData.get("account_type_code") ?? "asset"
  ) as AccountTypeCode;
  const parentAccountId =
    String(formData.get("parent_account_id") ?? "").trim() || null;
  const isPostable = formData.get("is_postable") === "on";
  const allowManualEntries =
    isPostable && formData.get("allow_manual_entries") === "on";
  const isReconcilable =
    isPostable && formData.get("is_reconcilable") === "on";
  const needsReview = formData.get("needs_review") === "on";
  const reviewNote = String(formData.get("review_note") ?? "").trim() || null;
  const mainTab = String(formData.get("main_tab") ?? "").trim() || null;
  const subTab = String(formData.get("sub_tab") ?? "").trim() || null;
  const notes = String(formData.get("notes") ?? "").trim() || null;
  const normalBalance =
    (String(formData.get("normal_balance") ?? "").trim() as NormalBalance) ||
    DEFAULT_NORMAL_BALANCE[accountTypeCode] ||
    "debit";
  const financialStatement =
    (String(formData.get("financial_statement") ?? "").trim() as FinancialStatementType) ||
    (accountTypeCode === "revenue" || accountTypeCode === "expense"
      ? "income_statement"
      : "balance_sheet");

  if (!accountCode || !accountNameAr) {
    return {
      status: "error",
      message: "كود الحساب واسم الحساب بالعربية حقول إلزامية.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data: created, error } = await supabase
    .from("accounts")
    .insert({
      tenant_id: ctx.activeTenant.id,
      account_type_code: accountTypeCode,
      parent_account_id: parentAccountId,
      account_code: accountCode,
      account_name_ar: accountNameAr,
      account_name_en: accountNameEn,
      normal_balance: normalBalance,
      financial_statement: financialStatement,
      is_postable: isPostable,
      allow_manual_entries: allowManualEntries,
      is_reconcilable: isReconcilable,
      needs_review: needsReview,
      review_note: reviewNote,
      main_tab: mainTab,
      sub_tab: subTab,
      notes,
      source_reference: "manual_ui",
      is_active: true,
    })
    .select("id, account_level")
    .single();

  if (error) {
    return {
      status: "error",
      message:
        error.code === "23505"
          ? "كود الحساب مستخدم بالفعل في شجرة الحسابات."
          : `تعذّر إنشاء الحساب: ${error.message}`,
    };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "accounting.account_created",
    entityType: "account",
    entityId: created.id,
    metadata: {
      new_values: {
        account_code: accountCode,
        account_name_ar: accountNameAr,
        account_name_en: accountNameEn,
        account_type_code: accountTypeCode,
        normal_balance: normalBalance,
        financial_statement: financialStatement,
        account_level: created.account_level,
        is_postable: isPostable,
      },
    },
  });

  revalidatePath("/accounting");
  revalidatePath("/accounting/accounts");
  return { status: "success", message: `تم إنشاء الحساب (${accountCode}) بنجاح.` };
}

export async function updateAccountAction(
  _prevState: AccountingActionState,
  formData: FormData
): Promise<AccountingActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "accounting.coa.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تعديل شجرة الحسابات." };
  }

  const accountId = String(formData.get("account_id") ?? "").trim();
  const accountCode = String(formData.get("account_code") ?? "").trim();
  const accountNameAr = String(formData.get("account_name_ar") ?? "").trim();
  const accountNameEn =
    String(formData.get("account_name_en") ?? "").trim() || accountNameAr;
  const accountTypeCode = String(
    formData.get("account_type_code") ?? "asset"
  ) as AccountTypeCode;
  const parentAccountId =
    String(formData.get("parent_account_id") ?? "").trim() || null;
  const isPostable = formData.get("is_postable") === "on";
  const allowManualEntries =
    isPostable && formData.get("allow_manual_entries") === "on";
  const isReconcilable =
    isPostable && formData.get("is_reconcilable") === "on";
  const needsReview = formData.get("needs_review") === "on";
  const reviewNote = String(formData.get("review_note") ?? "").trim() || null;
  const mainTab = String(formData.get("main_tab") ?? "").trim() || null;
  const subTab = String(formData.get("sub_tab") ?? "").trim() || null;
  const notes = String(formData.get("notes") ?? "").trim() || null;
  const normalBalance =
    (String(formData.get("normal_balance") ?? "").trim() as NormalBalance) ||
    DEFAULT_NORMAL_BALANCE[accountTypeCode] ||
    "debit";
  const financialStatement =
    (String(formData.get("financial_statement") ?? "").trim() as FinancialStatementType) ||
    (accountTypeCode === "revenue" || accountTypeCode === "expense"
      ? "income_statement"
      : "balance_sheet");

  if (!accountId || !accountCode || !accountNameAr) {
    return {
      status: "error",
      message: "معرّف الحساب والكود والاسم بالعربية حقول إلزامية.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data: existing } = await supabase
    .from("accounts")
    .select(
      "id, account_code, account_name_ar, account_name_en, account_type_code, parent_account_id, normal_balance, financial_statement, is_postable, allow_manual_entries, is_reconcilable, needs_review"
    )
    .eq("id", accountId)
    .eq("tenant_id", ctx.activeTenant.id)
    .maybeSingle();

  if (!existing) {
    return { status: "error", message: "الحساب غير موجود داخل الشركة النشطة." };
  }

  const { error } = await supabase
    .from("accounts")
    .update({
      account_code: accountCode,
      account_name_ar: accountNameAr,
      account_name_en: accountNameEn,
      account_type_code: accountTypeCode,
      parent_account_id: parentAccountId,
      normal_balance: normalBalance,
      financial_statement: financialStatement,
      is_postable: isPostable,
      allow_manual_entries: allowManualEntries,
      is_reconcilable: isReconcilable,
      needs_review: needsReview,
      review_note: reviewNote,
      main_tab: mainTab,
      sub_tab: subTab,
      notes,
    })
    .eq("id", accountId)
    .eq("tenant_id", ctx.activeTenant.id);

  if (error) {
    return {
      status: "error",
      message:
        error.code === "23505"
          ? "كود الحساب مستخدم بالفعل في شجرة الحسابات."
          : `تعذّر تحديث الحساب: ${error.message}`,
    };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "accounting.account_updated",
    entityType: "account",
    entityId: accountId,
    metadata: {
      previous_values: existing,
      new_values: {
        account_code: accountCode,
        account_name_ar: accountNameAr,
        account_name_en: accountNameEn,
        account_type_code: accountTypeCode,
        parent_account_id: parentAccountId,
        normal_balance: normalBalance,
        financial_statement: financialStatement,
        is_postable: isPostable,
        is_reconcilable: isReconcilable,
        needs_review: needsReview,
      },
    },
  });

  revalidatePath("/accounting");
  revalidatePath("/accounting/accounts");
  return { status: "success", message: `تم تحديث بيانات الحساب (${accountCode}) بنجاح.` };
}

export async function applyCoaTemplateAction(
  templateCode = "mk_standard_ar_eg"
): Promise<AccountingActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (
    !hasTenantPermission(ctx, "accounting.coa.manage") &&
    !hasTenantPermission(ctx, "accounting.coa.import")
  ) {
    return { status: "error", message: "ليست لديك صلاحية تطبيق قوالب الشجرة." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("apply_coa_template_to_tenant", {
    p_tenant_id: ctx.activeTenant.id,
    p_template_code: templateCode,
  });

  if (error) {
    return { status: "error", message: `تعذّر تطبيق القالب: ${error.message}` };
  }

  const row = Array.isArray(data)
    ? (data[0] as { inserted_count?: number; skipped_count?: number } | undefined)
    : undefined;

  revalidatePath("/accounting");
  revalidatePath("/accounting/accounts");
  return {
    status: "success",
    message: `تم تطبيق الدليل القياسي: أضيف ${row?.inserted_count ?? 0} حسابًا وتخطي ${row?.skipped_count ?? 0} حسابًا موجودًا مسبقًا.`,
  };
}

export async function importCoaBatchAction(
  rows: ValidatedCoaRow[],
  sourceLabel = "import_wizard"
): Promise<{
  status: "success" | "error";
  message: string;
  insertedCount: number;
  skippedCount: number;
  errorCount: number;
  errors: Array<{ account_code: string; error: string }>;
}> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return {
      status: "error",
      message: "جلسة غير مصرح بها.",
      insertedCount: 0,
      skippedCount: 0,
      errorCount: 0,
      errors: [],
    };
  }
  if (
    !hasTenantPermission(ctx, "accounting.coa.import") &&
    !hasTenantPermission(ctx, "accounting.coa.manage")
  ) {
    return {
      status: "error",
      message: "ليست لديك صلاحية استيراد شجرة الحسابات.",
      insertedCount: 0,
      skippedCount: 0,
      errorCount: 0,
      errors: [],
    };
  }

  const activeRows = rows.filter((r) => !r.excluded);
  if (activeRows.length === 0) {
    return {
      status: "error",
      message: "لا توجد صفوف صالحة محددة للاستيراد.",
      insertedCount: 0,
      skippedCount: 0,
      errorCount: 0,
      errors: [],
    };
  }

  const blocked = activeRows.filter((r) => r.severity === "error");
  if (blocked.length > 0) {
    return {
      status: "error",
      message: `يوجد ${blocked.length} صفوف بها أخطاء/تكرارات غير مستبعدة. صحّحها أو استبعدها قبل الحفظ.`,
      insertedCount: 0,
      skippedCount: 0,
      errorCount: blocked.length,
      errors: [],
    };
  }

  const payload = activeRows.map((r) => ({
    account_code: r.account_code,
    parent_code: r.parent_code,
    account_name_ar: r.account_name_ar,
    account_name_en: r.account_name_en,
    account_type_code: r.account_type_code,
    normal_balance: r.normal_balance,
    financial_statement: r.financial_statement,
    account_level: r.account_level,
    is_postable: r.is_postable,
    allow_manual_entries: r.allow_manual_entries,
    is_reconcilable: r.is_reconcilable,
    needs_review: r.severity === "warning" || r.is_uncertain,
    review_note: r.issues.length > 0 ? r.issues.join(" | ") : null,
    main_tab: r.main_tab,
    sub_tab: r.sub_tab,
    source_reference: r.source_reference,
  }));

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("import_coa_accounts_batch", {
    p_tenant_id: ctx.activeTenant.id,
    p_rows: payload,
    p_source_label: sourceLabel,
  });

  if (error) {
    return {
      status: "error",
      message: `تعذّر استيراد الشجرة: ${error.message}`,
      insertedCount: 0,
      skippedCount: 0,
      errorCount: activeRows.length,
      errors: [],
    };
  }

  const resRow = Array.isArray(data)
    ? (data[0] as
        | {
            inserted_count?: number;
            skipped_count?: number;
            error_count?: number;
            errors?: Array<{ account_code: string; error: string }>;
          }
        | undefined)
    : undefined;

  const insertedCount = Number(resRow?.inserted_count ?? 0);
  const skippedCount = Number(resRow?.skipped_count ?? 0);
  const errorCount = Number(resRow?.error_count ?? 0);

  revalidatePath("/accounting");
  revalidatePath("/accounting/accounts");

  return {
    status: "success",
    message: `اكتمل الاستيراد: أضيف ${insertedCount} حسابًا، وتخطي ${skippedCount} موجود مسبقًا${errorCount > 0 ? `، وتعذّر ${errorCount}` : ""}.`,
    insertedCount,
    skippedCount,
    errorCount,
    errors: Array.isArray(resRow?.errors) ? resRow.errors : [],
  };
}

export async function fetchAccountActivityAction(accountId: string): Promise<{
  summary: AccountActivitySummary | null;
  auditLogs: AuditLogRecord[];
}> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { summary: null, auditLogs: [] };
  }

  const supabase = await createSupabaseServerClient();
  const [summary, logsRes] = await Promise.all([
    getAccountActivitySummary(ctx.activeTenant.id, accountId),
    supabase
      .from("audit_logs")
      .select(
        "id, tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata, created_at"
      )
      .eq("tenant_id", ctx.activeTenant.id)
      .eq("entity_type", "account")
      .eq("entity_id", accountId)
      .order("created_at", { ascending: false })
      .limit(15),
  ]);

  return {
    summary,
    auditLogs: (logsRes.data ?? []) as AuditLogRecord[],
  };
}

export async function toggleAccountStatusAction(
  accountId: string,
  nextActive: boolean
): Promise<AccountingActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "accounting.coa.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تعديل الحسابات." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("accounts")
    .update({ is_active: nextActive })
    .eq("id", accountId)
    .eq("tenant_id", ctx.activeTenant.id);

  if (error) {
    return { status: "error", message: `تعذّر تحديث الحساب: ${error.message}` };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: nextActive ? "accounting.account_activated" : "accounting.account_deactivated",
    entityType: "account",
    entityId: accountId,
    metadata: { is_active: nextActive },
  });

  revalidatePath("/accounting/accounts");
  return {
    status: "success",
    message: nextActive ? "تم تفعيل الحساب." : "تم إيقاف الحساب.",
  };
}

// ----------------------------------------------------------------------------
// Cost Center Actions
// ----------------------------------------------------------------------------
export async function createCostCenterAction(
  _prevState: AccountingActionState,
  formData: FormData
): Promise<AccountingActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "accounting.cost_centers.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة مراكز التكلفة." };
  }

  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const nameEn = String(formData.get("name_en") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim() || null;

  if (!code || !nameAr || !nameEn) {
    return { status: "error", message: "الكود والاسم بالعربية والإنجليزية مطلوبة." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: created, error } = await supabase
    .from("cost_centers")
    .insert({
      tenant_id: ctx.activeTenant.id,
      code,
      name_ar: nameAr,
      name_en: nameEn,
      description,
      is_active: true,
    })
    .select("id")
    .single();

  if (error) {
    return {
      status: "error",
      message:
        error.code === "23505"
          ? "كود مركز التكلفة مستخدم بالفعل."
          : `تعذّر إنشاء مركز التكلفة: ${error.message}`,
    };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "accounting.cost_center_created",
    entityType: "cost_center",
    entityId: created.id,
    metadata: { code, name_ar: nameAr },
  });

  revalidatePath("/cost-centers");
  revalidatePath("/accounting");
  return { status: "success", message: `تم إنشاء مركز التكلفة (${code}) بنجاح.` };
}

export async function toggleCostCenterStatusAction(
  costCenterId: string,
  nextActive: boolean
): Promise<AccountingActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "accounting.cost_centers.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تعديل مراكز التكلفة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("cost_centers")
    .update({ is_active: nextActive })
    .eq("id", costCenterId)
    .eq("tenant_id", ctx.activeTenant.id);

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/cost-centers");
  return {
    status: "success",
    message: nextActive ? "تم تفعيل مركز التكلفة." : "تم إيقاف مركز التكلفة.",
  };
}

// ----------------------------------------------------------------------------
// Fiscal Years & Periods Actions
// ----------------------------------------------------------------------------
export async function createFiscalYearAction(
  _prevState: AccountingActionState,
  formData: FormData
): Promise<AccountingActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "accounting.fiscal.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إنشاء السنوات المالية." };
  }

  const code = String(formData.get("code") ?? "").trim();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const startDate = String(formData.get("start_date") ?? "").trim();
  const endDate = String(formData.get("end_date") ?? "").trim();

  if (!code || !nameAr || !startDate || !endDate) {
    return { status: "error", message: "جميع حقول السنة المالية مطلوبة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("create_fiscal_year_with_periods", {
    p_tenant_id: ctx.activeTenant.id,
    p_code: code,
    p_name_ar: nameAr,
    p_start_date: startDate,
    p_end_date: endDate,
  });

  if (error) {
    return { status: "error", message: `تعذّر إنشاء السنة المالية: ${error.message}` };
  }

  revalidatePath("/accounting/fiscal-years");
  revalidatePath("/accounting");
  return {
    status: "success",
    message: `تم إنشاء السنة المالية ${code} مع الفترات الشهرية بنجاح.`,
  };
}

export async function closeFiscalPeriodAction(
  periodId: string
): Promise<AccountingActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("close_fiscal_period", {
    p_period_id: periodId,
  });
  if (error) {
    return { status: "error", message: error.message };
  }
  revalidatePath("/accounting/fiscal-years");
  return { status: "success", message: "تم إغلاق الفترة المحاسبية بنجاح." };
}

export async function reopenFiscalPeriodAction(
  periodId: string,
  reason: string
): Promise<AccountingActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("reopen_fiscal_period", {
    p_period_id: periodId,
    p_reason: reason,
  });
  if (error) {
    return { status: "error", message: error.message };
  }
  revalidatePath("/accounting/fiscal-years");
  return { status: "success", message: "تمت إعادة فتح الفترة وتسجيل السبب في سجل التدقيق." };
}

export async function lockFiscalPeriodAction(
  periodId: string
): Promise<AccountingActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("lock_fiscal_period", {
    p_period_id: periodId,
  });
  if (error) {
    return { status: "error", message: error.message };
  }
  revalidatePath("/accounting/fiscal-years");
  return { status: "success", message: "تم قفل الفترة المحاسبية نهائيًا." };
}

// ----------------------------------------------------------------------------
// Journal Entry Creation, Approval, Atomic Posting & Reversal Actions
// ----------------------------------------------------------------------------
export interface CreateJournalLineInput {
  accountId: string;
  branchId: string | null;
  costCenterId: string | null;
  description: string;
  currencyCode: string;
  exchangeRate: string;
  debit: string;
  credit: string;
}

export interface CreateJournalInput {
  entryDate: string;
  description: string;
  referenceNumber: string;
  sourceModule: Extract<JournalSourceModule, "manual" | "opening_balance">;
  postImmediately: boolean;
  idempotencyKey: string;
  lines: CreateJournalLineInput[];
}

export async function createJournalEntryAction(
  input: CreateJournalInput
): Promise<{ ok: boolean; message: string; journalId?: string }> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { ok: false, message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "accounting.journals.create")) {
    return { ok: false, message: "ليست لديك صلاحية إنشاء قيود يومية." };
  }
  if (
    input.postImmediately &&
    !hasTenantPermission(ctx, "accounting.journals.post")
  ) {
    return { ok: false, message: "ليست لديك صلاحية ترحيل القيود اليومية." };
  }

  if (!input.entryDate || !input.description.trim()) {
    return { ok: false, message: "تاريخ القيد والبيان العام حقول إلزامية." };
  }

  if (!Array.isArray(input.lines) || input.lines.length < 2) {
    return { ok: false, message: "يجب أن يحتوي القيد على سطرين على الأقل." };
  }

  let sanitizedLines;
  try {
    sanitizedLines = input.lines.map((line, index) => {
      const debitNum = Number(line.debit || 0);
      const creditNum = Number(line.credit || 0);
      const rateNum = Number(line.exchangeRate || 1);

      if (!line.accountId) {
        throw new Error(`يرجى اختيار الحساب في السطر رقم ${index + 1}.`);
      }
      if (!Number.isFinite(debitNum) || !Number.isFinite(creditNum) || debitNum < 0 || creditNum < 0) {
        throw new Error(`المبالغ السالبة غير مسموح بها (السطر رقم ${index + 1}).`);
      }
      if (debitNum > 0 && creditNum > 0) {
        throw new Error(`لا يمكن إدخال مدين ودائن معًا في نفس السطر (السطر رقم ${index + 1}).`);
      }
      if (debitNum === 0 && creditNum === 0) {
        throw new Error(`يجب إدخال قيمة مدين أو دائن أكبر من صفر (السطر رقم ${index + 1}).`);
      }
      if (!Number.isFinite(rateNum) || rateNum <= 0) {
        throw new Error(`سعر الصرف يجب أن يكون أكبر من صفر (السطر رقم ${index + 1}).`);
      }

      return {
        tenant_id: ctx.activeTenant!.id,
        line_number: index + 1,
        account_id: line.accountId,
        branch_id: line.branchId || null,
        cost_center_id: line.costCenterId || null,
        description: line.description?.trim() || null,
        currency_code: (line.currencyCode || ctx.activeTenant!.currency_code || "EGP")
          .trim()
          .toUpperCase()
          .slice(0, 3),
        exchange_rate: rateNum.toFixed(6),
        debit: debitNum.toFixed(4),
        credit: creditNum.toFixed(4),
      };
    });
  } catch (validationError) {
    return {
      ok: false,
      message:
        validationError instanceof Error
          ? validationError.message
          : "بيانات سطور القيد غير صالحة.",
    };
  }

  const supabase = await createSupabaseServerClient();

  // 1. Insert draft header (enforced by RLS + trigger: always status='draft')
  const { data: createdHeader, error: headerError } = await supabase
    .from("journal_entries")
    .insert({
      tenant_id: ctx.activeTenant.id,
      entry_date: input.entryDate,
      description: input.description.trim(),
      reference_number: input.referenceNumber.trim() || null,
      source_module: input.sourceModule,
      status: "draft",
      created_by: ctx.user.id,
      idempotency_key: input.idempotencyKey || null,
    })
    .select("id")
    .single();

  if (headerError || !createdHeader) {
    return {
      ok: false,
      message:
        headerError?.code === "23505"
          ? "تم إرسال هذا القيد بالفعل (تم منع التكرار)."
          : `تعذّر حفظ مسودة القيد: ${headerError?.message ?? "خطأ غير متوقع"}`,
    };
  }

  // 2. Insert journal lines (trigger computes base_debit/base_credit in NUMERIC)
  const linesPayload = sanitizedLines.map((l) => ({
    ...l,
    journal_entry_id: createdHeader.id,
  }));

  const { error: linesError } = await supabase
    .from("journal_entry_lines")
    .insert(linesPayload);

  if (linesError) {
    // Clean up orphaned draft header on line validation failure
    await supabase
      .from("journal_entries")
      .delete()
      .eq("id", createdHeader.id)
      .eq("tenant_id", ctx.activeTenant.id);
    return {
      ok: false,
      message: `خطأ في سطور القيد: ${linesError.message}`,
    };
  }

  // 3. Optionally post atomically through the PostgreSQL posting engine RPC
  if (input.postImmediately) {
    const { error: postError } = await supabase.rpc("post_journal_entry", {
      p_journal_entry_id: createdHeader.id,
    });

    if (postError) {
      revalidatePath("/accounting/journals");
      return {
        ok: false,
        journalId: createdHeader.id,
        message: `تم حفظ القيد كمسودة، لكن فشل الترحيل: ${postError.message}`,
      };
    }
  }

  revalidatePath("/accounting");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  revalidatePath("/accounting/general-ledger");

  return {
    ok: true,
    journalId: createdHeader.id,
    message: input.postImmediately
      ? "تم إنشاء القيد وترحيله ذريًا بنجاح."
      : "تم حفظ مسودة القيد بنجاح.",
  };
}

export async function approveJournalEntryAction(
  journalId: string
): Promise<AccountingActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("approve_journal_entry", {
    p_journal_entry_id: journalId,
  });
  if (error) {
    return { status: "error", message: error.message };
  }
  revalidatePath(`/accounting/journals/${journalId}`);
  revalidatePath("/accounting/journals");
  return { status: "success", message: "تم اعتماد القيد بنجاح." };
}

export async function postJournalEntryAction(
  journalId: string
): Promise<AccountingActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("post_journal_entry", {
    p_journal_entry_id: journalId,
  });
  if (error) {
    return { status: "error", message: error.message };
  }
  const entryNumber = Array.isArray(data)
    ? (data[0]?.entry_number as string | undefined)
    : undefined;

  revalidatePath("/accounting");
  revalidatePath("/accounting/journals");
  revalidatePath(`/accounting/journals/${journalId}`);
  revalidatePath("/accounting/trial-balance");
  revalidatePath("/accounting/general-ledger");
  return {
    status: "success",
    message: entryNumber
      ? `تم ترحيل القيد بنجاح برقم ${entryNumber}.`
      : "تم ترحيل القيد بنجاح.",
  };
}

export async function reverseJournalEntryAction(
  journalId: string,
  reversalDate: string,
  reason: string
): Promise<{ status: "success" | "error"; message: string; reversalId?: string }> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("reverse_journal_entry", {
    p_journal_entry_id: journalId,
    p_reversal_date: reversalDate,
    p_reason: reason,
  });
  if (error) {
    return { status: "error", message: error.message };
  }
  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/accounting");
  revalidatePath("/accounting/journals");
  revalidatePath(`/accounting/journals/${journalId}`);
  revalidatePath("/accounting/trial-balance");
  revalidatePath("/accounting/general-ledger");
  return {
    status: "success",
    reversalId: row?.reversal_entry_id ? String(row.reversal_entry_id) : undefined,
    message: row?.reversal_entry_number
      ? `تم عكس القيد وإنشاء القيد العكسي ${row.reversal_entry_number} بنجاح.`
      : "تم عكس القيد بنجاح.",
  };
}

export async function deleteDraftJournalEntryAction(
  journalId: string
): Promise<void> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) return;

  const supabase = await createSupabaseServerClient();
  await supabase
    .from("journal_entries")
    .delete()
    .eq("id", journalId)
    .eq("tenant_id", ctx.activeTenant.id)
    .eq("status", "draft");

  revalidatePath("/accounting/journals");
  redirect("/accounting/journals");
}
