"use server";

import { revalidatePath } from "next/cache";
import { recordAuditLog } from "@/lib/audit";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { PartyType } from "@/types";

export interface PartyActionState {
  status: "idle" | "success" | "error";
  message: string | null;
}

export async function createPriceListAction(
  _prevState: PartyActionState,
  formData: FormData
): Promise<PartyActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "customers.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة قوائم الأسعار." };
  }

  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const nameEn = String(formData.get("name_en") ?? "").trim();
  const discount = Number(formData.get("default_discount_percent") ?? 0);

  if (!code || !nameAr || !nameEn) {
    return { status: "error", message: "الكود والاسم بالعربية والإنجليزية مطلوبة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("price_lists").insert({
    tenant_id: ctx.activeTenant.id,
    code,
    name_ar: nameAr,
    name_en: nameEn,
    currency_code: ctx.activeTenant.currency_code,
    default_discount_percent: Number.isFinite(discount) ? discount.toFixed(2) : "0.00",
    is_active: true,
  });

  if (error) {
    return {
      status: "error",
      message:
        error.code === "23505"
          ? "كود قائمة الأسعار مستخدم بالفعل."
          : error.message,
    };
  }

  revalidatePath("/parties");
  revalidatePath("/parties/customers");
  return { status: "success", message: `تم إنشاء قائمة الأسعار "${nameAr}" بنجاح.` };
}

export async function createCustomerAction(
  _prevState: PartyActionState,
  formData: FormData
): Promise<PartyActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "customers.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة العملاء." };
  }

  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const nameEn = String(formData.get("name_en") ?? "").trim();
  const contactName = String(formData.get("contact_name") ?? "").trim() || null;
  const phone = String(formData.get("phone") ?? "").trim() || null;
  const email = String(formData.get("email") ?? "").trim() || null;
  const taxReg = String(formData.get("tax_registration_number") ?? "").trim() || null;
  const branchId = String(formData.get("branch_id") ?? "").trim() || null;
  const priceListId = String(formData.get("price_list_id") ?? "").trim() || null;
  const glAccountId = String(formData.get("receivable_gl_account_id") ?? "").trim() || null;
  const creditLimit = Number(formData.get("credit_limit") ?? 0);
  const termsDays = Number(formData.get("payment_terms_days") ?? 0);

  if (!code || !nameAr || !nameEn) {
    return { status: "error", message: "كود العميل واسمه بالعربية والإنجليزية مطلوبة." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: created, error } = await supabase
    .from("customers")
    .insert({
      tenant_id: ctx.activeTenant.id,
      branch_id: branchId,
      price_list_id: priceListId,
      receivable_gl_account_id: glAccountId,
      code,
      name_ar: nameAr,
      name_en: nameEn,
      contact_name: contactName,
      phone,
      email,
      tax_registration_number: taxReg,
      credit_limit: Number.isFinite(creditLimit) && creditLimit >= 0 ? creditLimit.toFixed(4) : "0.0000",
      payment_terms_days: Number.isFinite(termsDays) && termsDays >= 0 ? Math.floor(termsDays) : 0,
      currency_code: ctx.activeTenant.currency_code,
      is_active: true,
    })
    .select("id")
    .single();

  if (error) {
    return {
      status: "error",
      message: error.code === "23505" ? "كود العميل مستخدم بالفعل." : error.message,
    };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    branchId,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "parties.customer_created",
    entityType: "customer",
    entityId: created.id,
    metadata: { code, name_ar: nameAr, credit_limit: creditLimit },
  });

  revalidatePath("/parties");
  revalidatePath("/parties/customers");
  return { status: "success", message: `تم تسجيل العميل "${nameAr}" بنجاح.` };
}

export async function createSupplierAction(
  _prevState: PartyActionState,
  formData: FormData
): Promise<PartyActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "suppliers.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة الموردين." };
  }

  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const nameEn = String(formData.get("name_en") ?? "").trim();
  const contactName = String(formData.get("contact_name") ?? "").trim() || null;
  const phone = String(formData.get("phone") ?? "").trim() || null;
  const email = String(formData.get("email") ?? "").trim() || null;
  const taxReg = String(formData.get("tax_registration_number") ?? "").trim() || null;
  const glAccountId = String(formData.get("payable_gl_account_id") ?? "").trim() || null;
  const termsDays = Number(formData.get("payment_terms_days") ?? 0);

  if (!code || !nameAr || !nameEn) {
    return { status: "error", message: "كود المورد واسمه بالعربية والإنجليزية مطلوبة." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: created, error } = await supabase
    .from("suppliers")
    .insert({
      tenant_id: ctx.activeTenant.id,
      payable_gl_account_id: glAccountId,
      code,
      name_ar: nameAr,
      name_en: nameEn,
      contact_name: contactName,
      phone,
      email,
      tax_registration_number: taxReg,
      payment_terms_days: Number.isFinite(termsDays) && termsDays >= 0 ? Math.floor(termsDays) : 0,
      currency_code: ctx.activeTenant.currency_code,
      is_active: true,
    })
    .select("id")
    .single();

  if (error) {
    return {
      status: "error",
      message: error.code === "23505" ? "كود المورد مستخدم بالفعل." : error.message,
    };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "parties.supplier_created",
    entityType: "supplier",
    entityId: created.id,
    metadata: { code, name_ar: nameAr },
  });

  revalidatePath("/parties");
  revalidatePath("/parties/suppliers");
  return { status: "success", message: `تم تسجيل المورد "${nameAr}" بنجاح.` };
}

export async function postPartyOpeningBalanceAction(
  _prevState: PartyActionState,
  formData: FormData
): Promise<PartyActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const partyType = String(formData.get("party_type") ?? "customer") as PartyType;
  const partyId = String(formData.get("party_id") ?? "").trim();
  const entryDate = String(formData.get("entry_date") ?? "").trim();
  const amount = Number(formData.get("amount") ?? 0);
  const partyGlId = String(formData.get("party_gl_account_id") ?? "").trim();
  const offsetGlId = String(formData.get("offset_gl_account_id") ?? "").trim();
  const branchId = String(formData.get("branch_id") ?? "").trim() || null;
  const description = String(formData.get("description") ?? "رصيد افتتاحي").trim();

  if (!partyId || !entryDate || !partyGlId || !offsetGlId || amount <= 0) {
    return {
      status: "error",
      message: "يرجى استكمال جميع حقول الرصيد الافتتاحي ومبلغ أكبر من صفر.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("post_party_opening_balance", {
    p_tenant_id: ctx.activeTenant.id,
    p_party_type: partyType,
    p_party_id: partyId,
    p_entry_date: entryDate,
    p_amount: amount.toFixed(4),
    p_party_gl_account_id: partyGlId,
    p_offset_gl_account_id: offsetGlId,
    p_branch_id: branchId,
    p_description: description,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/parties");
  revalidatePath(`/parties/${partyType === "customer" ? "customers" : "suppliers"}/${partyId}`);
  revalidatePath("/parties/aging");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");

  return {
    status: "success",
    message: row?.entry_number
      ? `تم ترحيل الرصيد الافتتاحي بالقيد ${row.entry_number} بنجاح.`
      : "تم ترحيل الرصيد الافتتاحي بنجاح.",
  };
}
