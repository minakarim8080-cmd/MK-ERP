"use server";

import { revalidatePath } from "next/cache";
import { recordAuditLog } from "@/lib/audit";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { TenantSettingsRecord } from "@/types";

export interface TenantActionState {
  status: "idle" | "success" | "error";
  message: string | null;
}

/**
 * Updates non-privileged company profile fields for the server-verified active tenant.
 * SECURITY: Ignores any client-supplied tenant_id; enforced by RLS + column guard trigger.
 */
export async function updateCompanyProfileAction(
  _prevState: TenantActionState,
  formData: FormData
): Promise<TenantActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  if (!hasTenantPermission(ctx, "tenant.settings.manage")) {
    return {
      status: "error",
      message: "ليس لديك صلاحية تعديل إعدادات الشركة.",
    };
  }

  const name = String(formData.get("name") ?? "").trim();
  const legalName = String(formData.get("legal_name") ?? "").trim() || null;
  const currencyCode = String(formData.get("currency_code") ?? "EGP")
    .trim()
    .toUpperCase();
  const timezone = String(formData.get("timezone") ?? "Africa/Cairo").trim();

  if (!name || name.length < 2) {
    return { status: "error", message: "يرجى إدخال اسم شركة صالح." };
  }

  if (currencyCode.length !== 3) {
    return {
      status: "error",
      message: "رمز العملة يجب أن يتكون من 3 أحرف (مثل EGP أو SAR).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("tenants")
    .update({
      name,
      legal_name: legalName,
      currency_code: currencyCode,
      timezone,
    })
    .eq("id", ctx.activeTenant.id);

  if (error) {
    return { status: "error", message: `تعذّر حفظ الإعدادات: ${error.message}` };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "tenant.profile_updated",
    entityType: "tenant",
    entityId: ctx.activeTenant.id,
    metadata: { name, legal_name: legalName, currency_code: currencyCode },
  });

  revalidatePath("/", "layout");
  revalidatePath("/settings/company");
  return { status: "success", message: "تم تحديث ملف الشركة بنجاح." };
}

/**
 * Dynamically creates a new branch inside the server-verified active tenant.
 * Enforces RBAC permission (`branches.manage`) AND SaaS plan quota (`max_branches`).
 */
export async function createBranchAction(
  _prevState: TenantActionState,
  formData: FormData
): Promise<TenantActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  if (!hasTenantPermission(ctx, "branches.manage")) {
    return { status: "error", message: "ليس لديك صلاحية إضافة فروع جديدة." };
  }

  const code = String(formData.get("code") ?? "")
    .trim()
    .toUpperCase();
  const name = String(formData.get("name") ?? "").trim();
  const nameAr = String(formData.get("name_ar") ?? "").trim() || null;
  const location = String(formData.get("location") ?? "").trim() || null;
  const isHeadquarters = formData.get("is_headquarters") === "on";

  if (!code || !name) {
    return { status: "error", message: "كود الفرع واسم الفرع حقول إلزامية." };
  }

  const supabase = await createSupabaseServerClient();

  // Enforce SaaS branch limit server-side
  const { count } = await supabase
    .from("branches")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", ctx.activeTenant.id);

  if ((count ?? 0) >= ctx.activeTenant.max_branches) {
    return {
      status: "error",
      message: `وصلت الشركة إلى الحد الأقصى للفروع في الباقة الحالية (${ctx.activeTenant.max_branches} فروع).`,
    };
  }

  const { data: created, error } = await supabase
    .from("branches")
    .insert({
      tenant_id: ctx.activeTenant.id,
      code,
      name,
      name_ar: nameAr,
      location,
      is_headquarters: isHeadquarters,
      is_active: true,
    })
    .select("id")
    .single();

  if (error) {
    return {
      status: "error",
      message:
        error.code === "23505"
          ? "كود الفرع مستخدم بالفعل داخل هذه الشركة."
          : `تعذّر إنشاء الفرع: ${error.message}`,
    };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    branchId: created.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "branch.created",
    entityType: "branch",
    entityId: created.id,
    metadata: { code, name, name_ar: nameAr },
  });

  revalidatePath("/", "layout");
  revalidatePath("/settings/branches");
  return { status: "success", message: `تم إنشاء الفرع "${nameAr ?? name}" بنجاح.` };
}

export async function toggleBranchStatusAction(
  branchId: string,
  nextActive: boolean
): Promise<TenantActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  if (!hasTenantPermission(ctx, "branches.manage")) {
    return { status: "error", message: "ليس لديك صلاحية تعديل حالة الفروع." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("branches")
    .update({ is_active: nextActive })
    .eq("id", branchId)
    .eq("tenant_id", ctx.activeTenant.id);

  if (error) {
    return { status: "error", message: `تعذّر تحديث الفرع: ${error.message}` };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    branchId,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: nextActive ? "branch.activated" : "branch.deactivated",
    entityType: "branch",
    entityId: branchId,
    metadata: { is_active: nextActive },
  });

  revalidatePath("/", "layout");
  revalidatePath("/settings/branches");
  return {
    status: "success",
    message: nextActive ? "تم تفعيل الفرع." : "تم إيقاف الفرع مؤقتًا.",
  };
}

/**
 * Updates Egyptian Tax Registration, ETA E-Invoicing Readiness, Document
 * Prefixes, and Payment Gateway Readiness config inside tenants.settings.
 * Note: Readiness configuration only — does not claim live ETA or payment processing.
 */
export async function updateTenantComplianceSettingsAction(
  _prevState: TenantActionState,
  formData: FormData
): Promise<TenantActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  if (!hasTenantPermission(ctx, "tenant.settings.manage")) {
    return {
      status: "error",
      message: "ليس لديك صلاحية تعديل إعدادات الضرائب والامتثال.",
    };
  }

  const taxReg = String(formData.get("tax_registration_number") ?? "").trim();
  const commReg = String(formData.get("commercial_register") ?? "").trim();
  const activityCode = String(formData.get("tax_activity_code") ?? "").trim();
  const etaEnv = String(formData.get("eta_environment") ?? "disabled").trim() as
    | "disabled"
    | "preprod"
    | "production";
  const etaClientIdMasked = String(
    formData.get("eta_client_id_masked") ?? ""
  ).trim();

  const salesPrefix = String(formData.get("prefix_sales") ?? "INV-").trim();
  const purchasesPrefix = String(formData.get("prefix_purchases") ?? "PINV-").trim();
  const journalPrefix = String(formData.get("prefix_journal") ?? "JE-").trim();
  const voucherPrefix = String(formData.get("prefix_voucher") ?? "TRV-").trim();

  const gatewayProvider = String(
    formData.get("payment_gateway_provider") ?? "none"
  ).trim() as "none" | "paymob" | "fawry" | "stripe";
  const gatewayMode = String(
    formData.get("payment_gateway_mode") ?? "sandbox"
  ).trim() as "sandbox" | "live";

  if (taxReg && !/^\d{9}$/.test(taxReg)) {
    return {
      status: "error",
      message: "رقم التسجيل الضريبي المصري (TRN) يجب أن يتكون من 9 أرقام.",
    };
  }

  const nextSettings: TenantSettingsRecord = {
    ...(ctx.activeTenant.settings ?? {}),
    tax_registration_number: taxReg || undefined,
    commercial_register: commReg || undefined,
    tax_activity_code: activityCode || undefined,
    eta_environment: etaEnv,
    eta_client_id_masked: etaClientIdMasked || undefined,
    document_prefixes: {
      sales: salesPrefix || "INV-",
      purchases: purchasesPrefix || "PINV-",
      journal: journalPrefix || "JE-",
      voucher: voucherPrefix || "TRV-",
    },
    payment_gateway_provider: gatewayProvider,
    payment_gateway_mode: gatewayMode,
  };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("tenants")
    .update({ settings: nextSettings })
    .eq("id", ctx.activeTenant.id);

  if (error) {
    return { status: "error", message: `تعذّر حفظ الإعدادات: ${error.message}` };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "tenant.compliance_settings_updated",
    entityType: "tenant",
    entityId: ctx.activeTenant.id,
    metadata: {
      has_tax_registration: Boolean(taxReg),
      eta_environment: etaEnv,
      payment_gateway_provider: gatewayProvider,
    },
  });

  revalidatePath("/settings/company");
  return {
    status: "success",
    message: "تم حفظ إعدادات الضرائب وجاهزية الفاتورة الإلكترونية وبوابة الدفع بنجاح.",
  };
}

/**
 * Idempotently provisions operational defaults (COA template, open fiscal year,
 * main warehouse, standard VAT rates, main treasury cashbox) for the active tenant.
 */
export async function provisionCurrentTenantAction(): Promise<TenantActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("provision_tenant", {
    p_tenant_id: ctx.activeTenant.id,
    p_options: {},
  });

  if (error) {
    return {
      status: "error",
      message: `تعذّر تهيئة البيانات الأساسية تلقائيًا: ${error.message}`,
    };
  }

  revalidatePath("/");
  revalidatePath("/accounting");
  revalidatePath("/accounting/accounts");
  revalidatePath("/accounting/fiscal-years");
  revalidatePath("/inventory/warehouses");
  revalidatePath("/sales/new");
  revalidatePath("/purchases/new");

  return {
    status: "success",
    message: "تم تهيئة شجرة الحسابات والسنة المالية والمستودع الرئيسي والضرائب بنجاح.",
  };
}
