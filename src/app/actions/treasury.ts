"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { recordAuditLog } from "@/lib/audit";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { TreasuryAccountKind, TreasuryVoucherType } from "@/types";

export interface TreasuryActionState {
  status: "idle" | "success" | "error";
  message: string | null;
}

export async function createTreasuryAccountAction(
  _prevState: TreasuryActionState,
  formData: FormData
): Promise<TreasuryActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "treasury.accounts.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة الخزائن والبنوك." };
  }

  const accountKind = String(formData.get("account_kind") ?? "cashbox") as TreasuryAccountKind;
  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const nameEn = String(formData.get("name_en") ?? "").trim();
  const glAccountId = String(formData.get("gl_account_id") ?? "").trim();
  const branchId = String(formData.get("branch_id") ?? "").trim() || null;
  const bankName = String(formData.get("bank_name") ?? "").trim() || null;
  const accountNumber = String(formData.get("account_number") ?? "").trim() || null;
  const iban = String(formData.get("iban") ?? "").trim() || null;
  const currencyCode = (
    String(formData.get("currency_code") ?? ctx.activeTenant.currency_code)
      .trim()
      .toUpperCase()
      .slice(0, 3) || "EGP"
  );

  if (!code || !nameAr || !nameEn || !glAccountId) {
    return {
      status: "error",
      message: "الكود والاسم والحساب المحاسبي المرتبط (GL) حقول إلزامية.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data: created, error } = await supabase
    .from("treasury_accounts")
    .insert({
      tenant_id: ctx.activeTenant.id,
      branch_id: branchId,
      gl_account_id: glAccountId,
      account_kind: accountKind,
      code,
      name_ar: nameAr,
      name_en: nameEn,
      bank_name: accountKind === "bank" ? bankName : null,
      account_number: accountKind === "bank" ? accountNumber : null,
      iban: accountKind === "bank" ? iban : null,
      currency_code: currencyCode,
      is_active: true,
    })
    .select("id")
    .single();

  if (error) {
    return {
      status: "error",
      message:
        error.code === "23505"
          ? "كود الخزينة/البنك مستخدم بالفعل."
          : `تعذّر إنشاء الحساب: ${error.message}`,
    };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    branchId,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "treasury.account_created",
    entityType: "treasury_account",
    entityId: created.id,
    metadata: { code, account_kind: accountKind, gl_account_id: glAccountId },
  });

  revalidatePath("/treasury");
  revalidatePath("/treasury/accounts");
  return { status: "success", message: `تم إنشاء "${nameAr}" وربطه بشجرة الحسابات بنجاح.` };
}

export async function createTreasuryVoucherAction(
  _prevState: TreasuryActionState,
  formData: FormData
): Promise<TreasuryActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "treasury.vouchers.create")) {
    return { status: "error", message: "ليست لديك صلاحية إنشاء السندات المالية." };
  }

  const voucherType = String(formData.get("voucher_type") ?? "receipt") as TreasuryVoucherType;
  const voucherDate = String(formData.get("voucher_date") ?? "").trim();
  const treasuryAccountId = String(formData.get("treasury_account_id") ?? "").trim();
  const destinationTreasuryAccountId =
    String(formData.get("destination_treasury_account_id") ?? "").trim() || null;
  const counterpartyGlAccountId =
    String(formData.get("counterparty_gl_account_id") ?? "").trim() || null;
  const branchId = String(formData.get("branch_id") ?? "").trim() || null;
  const costCenterId = String(formData.get("cost_center_id") ?? "").trim() || null;
  const customerId =
    voucherType === "receipt"
      ? String(formData.get("customer_id") ?? "").trim() || null
      : null;
  const supplierId =
    voucherType === "payment"
      ? String(formData.get("supplier_id") ?? "").trim() || null
      : null;
  const partyName = String(formData.get("party_name") ?? "").trim() || null;
  const referenceNumber = String(formData.get("reference_number") ?? "").trim() || null;
  const description = String(formData.get("description") ?? "").trim();
  const currencyCode = (
    String(formData.get("currency_code") ?? ctx.activeTenant.currency_code)
      .trim()
      .toUpperCase()
      .slice(0, 3) || "EGP"
  );
  const exchangeRateNum = Number(formData.get("exchange_rate") ?? 1);
  const amountNum = Number(formData.get("amount") ?? 0);
  const postNow = formData.get("intent") === "post";
  const idempotencyKey = String(formData.get("idempotency_key") ?? "").trim() || null;

  if (!voucherDate || !treasuryAccountId || !description) {
    return { status: "error", message: "التاريخ وحساب الخزينة/البنك والبيان مطلوبة." };
  }
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    return { status: "error", message: "يجب إدخال مبلغ أكبر من صفر." };
  }
  if (!Number.isFinite(exchangeRateNum) || exchangeRateNum <= 0) {
    return { status: "error", message: "سعر الصرف يجب أن يكون أكبر من صفر." };
  }

  const isTransfer =
    voucherType === "internal_transfer" ||
    voucherType === "cash_deposit" ||
    voucherType === "bank_withdrawal";

  if (isTransfer && !destinationTreasuryAccountId) {
    return { status: "error", message: "يرجى اختيار الخزينة/البنك المحوَّل إليه." };
  }
  if (!isTransfer && !counterpartyGlAccountId) {
    return { status: "error", message: "يرجى اختيار الحساب المقابل في شجرة الحسابات." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: created, error } = await supabase
    .from("treasury_vouchers")
    .insert({
      tenant_id: ctx.activeTenant.id,
      voucher_type: voucherType,
      voucher_date: voucherDate,
      treasury_account_id: treasuryAccountId,
      destination_treasury_account_id: isTransfer ? destinationTreasuryAccountId : null,
      counterparty_gl_account_id: isTransfer ? null : counterpartyGlAccountId,
      customer_id: customerId,
      supplier_id: supplierId,
      branch_id: branchId,
      cost_center_id: costCenterId,
      party_name: partyName,
      reference_number: referenceNumber,
      description,
      currency_code: currencyCode,
      exchange_rate: exchangeRateNum.toFixed(6),
      amount: amountNum.toFixed(4),
      status: "draft",
      created_by: ctx.user.id,
      idempotency_key: idempotencyKey,
    })
    .select("id")
    .single();

  if (error || !created) {
    return {
      status: "error",
      message: `تعذّر حفظ السند: ${error?.message ?? "خطأ غير متوقع"}`,
    };
  }

  if (postNow) {
    const { error: postError } = await supabase.rpc("post_treasury_voucher", {
      p_voucher_id: created.id,
    });
    if (postError) {
      revalidatePath("/treasury/vouchers");
      return {
        status: "error",
        message: `تم حفظ السند كمسودة، لكن تعذّر الترحيل: ${postError.message}`,
      };
    }
  }

  revalidatePath("/treasury");
  revalidatePath("/treasury/vouchers");
  revalidatePath("/parties");
  revalidatePath("/parties/aging");
  revalidatePath("/accounting");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  redirect(`/treasury/vouchers/${created.id}`);
}

export async function postTreasuryVoucherAction(
  voucherId: string
): Promise<TreasuryActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("post_treasury_voucher", {
    p_voucher_id: voucherId,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/treasury");
  revalidatePath("/treasury/vouchers");
  revalidatePath(`/treasury/vouchers/${voucherId}`);
  revalidatePath("/accounting");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  revalidatePath("/accounting/general-ledger");

  return {
    status: "success",
    message: row?.voucher_number
      ? `تم ترحيل السند ${row.voucher_number} وإنشاء القيد المحاسبي ${row.journal_entry_number} بنجاح.`
      : "تم ترحيل السند وإنشاء القيد المحاسبي بنجاح.",
  };
}

export async function reverseTreasuryVoucherAction(
  voucherId: string,
  reversalDate: string,
  reason: string
): Promise<TreasuryActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("reverse_treasury_voucher", {
    p_voucher_id: voucherId,
    p_reversal_date: reversalDate,
    p_reason: reason,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/treasury");
  revalidatePath("/treasury/vouchers");
  revalidatePath(`/treasury/vouchers/${voucherId}`);
  revalidatePath("/accounting");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");

  return {
    status: "success",
    message: row?.reversal_journal_entry_number
      ? `تم عكس السند وإنشاء القيد العكسي ${row.reversal_journal_entry_number}.`
      : "تم عكس السند والقيد المحاسبي المرتبط به بنجاح.",
  };
}

export async function recordCashCountAction(
  _prevState: TreasuryActionState,
  formData: FormData
): Promise<TreasuryActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "treasury.reconcile")) {
    return { status: "error", message: "ليست لديك صلاحية تسجيل جرد الخزينة." };
  }

  const treasuryAccountId = String(formData.get("treasury_account_id") ?? "").trim();
  const countDate = String(formData.get("count_date") ?? "").trim();
  const expectedBalance = Number(formData.get("expected_balance") ?? 0);
  const countedBalance = Number(formData.get("counted_balance") ?? 0);
  const notes = String(formData.get("notes") ?? "").trim() || null;

  if (!treasuryAccountId || !countDate || !Number.isFinite(countedBalance) || countedBalance < 0) {
    return { status: "error", message: "يرجى إدخال بيانات الجرد بشكل صحيح." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("treasury_cash_counts").insert({
    tenant_id: ctx.activeTenant.id,
    treasury_account_id: treasuryAccountId,
    count_date: countDate,
    expected_balance: expectedBalance.toFixed(4),
    counted_balance: countedBalance.toFixed(4),
    notes,
    counted_by: ctx.user.id,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/treasury/reconciliation");
  return { status: "success", message: "تم تسجيل محضر جرد الخزينة بنجاح." };
}

export async function recordBankReconciliationAction(
  _prevState: TreasuryActionState,
  formData: FormData
): Promise<TreasuryActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "treasury.reconcile")) {
    return { status: "error", message: "ليست لديك صلاحية تسجيل التسوية البنكية." };
  }

  const treasuryAccountId = String(formData.get("treasury_account_id") ?? "").trim();
  const statementDate = String(formData.get("statement_date") ?? "").trim();
  const statementBalance = Number(formData.get("statement_balance") ?? 0);
  const bookBalance = Number(formData.get("book_balance") ?? 0);
  const notes = String(formData.get("notes") ?? "").trim() || null;

  if (!treasuryAccountId || !statementDate || !Number.isFinite(statementBalance)) {
    return { status: "error", message: "يرجى إدخال بيانات كشف البنك بشكل صحيح." };
  }

  const status = Math.abs(statementBalance - bookBalance) < 0.005 ? "reconciled" : "open";

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("bank_reconciliations").insert({
    tenant_id: ctx.activeTenant.id,
    treasury_account_id: treasuryAccountId,
    statement_date: statementDate,
    statement_balance: statementBalance.toFixed(4),
    book_balance: bookBalance.toFixed(4),
    status,
    notes,
    reconciled_by: ctx.user.id,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/treasury/reconciliation");
  return { status: "success", message: "تم حفظ مذكرة التسوية البنكية بنجاح." };
}
