"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/auth/session-context";
import {
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
} from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  BranchScope,
  PlatformProviderProfile,
  PlatformSubscriptionContractRecord,
  ProvisionCompleteTenantInput,
  SubscriptionContractStatus,
  SubscriptionStatus,
} from "@/types";

export interface Wave10PlatformActionResult<T = undefined> {
  status: "success" | "error";
  message: string;
  data?: T;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function ensurePlatformAdminRole(
  allowedRoles: Array<"super_admin" | "billing_admin" | "support_admin">
) {
  const ctx = await getSessionContext();
  if (
    !ctx.isAuthenticated ||
    !ctx.user ||
    !ctx.isPlatformAdmin ||
    !ctx.platformAdminRole ||
    !allowedRoles.includes(ctx.platformAdminRole)
  ) {
    return null;
  }
  return ctx;
}

async function maybeCreateAuthUserIfConfigured(
  email: string,
  fullName: string,
  tempPassword?: string
): Promise<{ createdAuth: boolean; warning?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanPass = tempPassword?.trim() ?? "";
  if (!cleanEmail || !cleanPass) {
    return { createdAuth: false };
  }
  if (!isSupabaseAdminConfigured()) {
    return {
      createdAuth: false,
      warning:
        "تم إنشاء رابط دعوة آمن بدلاً من كلمة المرور المباشرة لعدم ضبط SUPABASE_SERVICE_ROLE_KEY على الخادم.",
    };
  }

  try {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.auth.admin.createUser({
      email: cleanEmail,
      password: cleanPass,
      email_confirm: true,
      user_metadata: {
        full_name: fullName.trim() || cleanEmail.split("@")[0],
      },
    });
    if (error) {
      // If already exists, ignore and let RPC bind by email cleanly
      if (error.message.toLowerCase().includes("already")) {
        return { createdAuth: true };
      }
      return { createdAuth: false, warning: error.message };
    }
    if (data?.user?.id) {
      await admin.from("profiles").upsert({
        id: data.user.id,
        email: cleanEmail,
        full_name: fullName.trim() || cleanEmail.split("@")[0],
        locale: "ar",
        is_active: true,
      });
    }
    return { createdAuth: true };
  } catch (err) {
    return {
      createdAuth: false,
      warning: err instanceof Error ? err.message : "تعذّر إنشاء حساب المصادقة مباشرة.",
    };
  }
}

export async function provisionCompleteTenantAction(
  input: ProvisionCompleteTenantInput
): Promise<
  Wave10PlatformActionResult<{
    tenant_id: string;
    slug: string;
    invite_token: string | null;
    admin_bound: boolean;
  }>
> {
  const ctx = await ensurePlatformAdminRole(["super_admin", "billing_admin"]);
  if (!ctx) {
    return {
      status: "error",
      message: "غير مصرح: هذه العملية محصورة بمدير المنصة (super_admin / billing_admin).",
    };
  }

  const slug = slugify(input.slug || input.name);
  if (!input.name.trim() || !slug) {
    return {
      status: "error",
      message: "يرجى إدخال اسم الشركة والمعرّف الفريد (Slug) باللغة الإنجليزية.",
    };
  }

  let authNote = "";
  if (input.admin_email?.trim() && input.admin_password?.trim()) {
    const authRes = await maybeCreateAuthUserIfConfigured(
      input.admin_email,
      input.admin_full_name || `${input.name} Admin`,
      input.admin_password
    );
    if (authRes.warning) {
      authNote = ` (${authRes.warning})`;
    }
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("platform_provision_tenant_complete", {
    p_payload: {
      ...input,
      slug,
    },
  });

  if (error || !data) {
    return {
      status: "error",
      message:
        error?.code === "23505"
          ? "معرّف الشركة (Slug) مستخدم بالفعل لشركة أخرى."
          : `تعذّر تأسيس الشركة: ${error?.message ?? "خطأ غير متوقع"}`,
    };
  }

  const res = data as {
    tenant_id: string;
    slug: string;
    invite_token: string | null;
    admin_bound: boolean;
  };

  if (res?.tenant_id) {
    try {
      await supabase.rpc("provision_tenant", { p_tenant_id: res.tenant_id });
    } catch {
      // Non-blocking if migration 072 has not been applied yet
    }
  }

  revalidatePath("/platform");
  revalidatePath("/platform/tenants");
  revalidatePath("/platform/contracts");

  return {
    status: "success",
    message: `تم تأسيس شركة "${input.name}" بالكامل بملفها الضريبي وفروعها وموديولاتها بنجاح.${authNote}`,
    data: res,
  };
}

export async function updateTenantProfileAndTaxPlatformAction(
  tenantId: string,
  payload: {
    name: string;
    legal_name: string;
    legal_name_en?: string;
    currency_code: string;
    timezone: string;
    billing_email?: string;
    billing_phone?: string;
    is_active: boolean;
    logo_url?: string;
    tax_registration_number?: string;
    commercial_register?: string;
    tax_activity_code?: string;
    eta_environment?: "disabled" | "preprod" | "production";
    representative_name?: string;
    representative_title?: string;
    company_address?: string;
    enforce_segregation_of_duties?: boolean;
  }
): Promise<Wave10PlatformActionResult> {
  const ctx = await ensurePlatformAdminRole(["super_admin", "billing_admin"]);
  if (!ctx) {
    return { status: "error", message: "غير مصرح بتعديل ملف الشركة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("platform_update_tenant_profile_and_tax", {
    p_tenant_id: tenantId,
    p_payload: payload,
  });

  if (error) {
    return { status: "error", message: `تعذّر حفظ البيانات: ${error.message}` };
  }

  revalidatePath(`/platform/tenants/${tenantId}`);
  revalidatePath("/platform/tenants");
  revalidatePath("/platform/contracts");
  revalidatePath("/", "layout");

  return {
    status: "success",
    message: "تم تحديث ملف الشركة، الشعار، والبيانات الضريبية والقانونية بنجاح.",
  };
}

export async function updateTenantSubscriptionFullPlatformAction(input: {
  tenantId: string;
  planId: string;
  status: SubscriptionStatus;
  billingCycle: "monthly" | "annual";
  maxBranches: number;
  maxUsers: number;
  lockedPriceEgp: number | null;
  trialEndsAt: string | null;
  periodEnd: string | null;
  notes?: string;
}): Promise<Wave10PlatformActionResult> {
  const ctx = await ensurePlatformAdminRole(["super_admin", "billing_admin"]);
  if (!ctx) {
    return { status: "error", message: "غير مصرح بتعديل الاشتراك." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("platform_update_tenant_subscription_full", {
    p_tenant_id: input.tenantId,
    p_plan_id: input.planId || null,
    p_status: input.status,
    p_billing_cycle: input.billingCycle,
    p_max_branches: Math.max(1, Math.floor(input.maxBranches)),
    p_max_users: Math.max(1, Math.floor(input.maxUsers)),
    p_locked_price_egp: input.lockedPriceEgp,
    p_trial_ends_at: input.trialEndsAt ? new Date(input.trialEndsAt).toISOString() : null,
    p_period_end: input.periodEnd ? new Date(input.periodEnd).toISOString() : null,
    p_notes: input.notes?.trim() || null,
  });

  if (error) {
    return { status: "error", message: `تعذّر تحديث الاشتراك: ${error.message}` };
  }

  revalidatePath(`/platform/tenants/${input.tenantId}`);
  revalidatePath("/platform/tenants");
  revalidatePath("/platform/contracts");
  revalidatePath("/platform");
  revalidatePath("/", "layout");

  return { status: "success", message: "تم تحديث الباقة، السعر المتفق عليه، وحدود الاستخدام." };
}

export async function upsertTenantBranchPlatformAction(input: {
  tenantId: string;
  branchId?: string | null;
  code: string;
  name: string;
  nameAr: string;
  location?: string;
  phone?: string;
  isHeadquarters: boolean;
  isActive: boolean;
}): Promise<Wave10PlatformActionResult<string>> {
  const ctx = await ensurePlatformAdminRole(["super_admin", "billing_admin", "support_admin"]);
  if (!ctx) {
    return { status: "error", message: "غير مصرح بإدارة فروع الشركة." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("platform_upsert_tenant_branch", {
    p_tenant_id: input.tenantId,
    p_branch_id: input.branchId || null,
    p_code: input.code,
    p_name: input.name,
    p_name_ar: input.nameAr,
    p_location: input.location?.trim() || null,
    p_phone: input.phone?.trim() || null,
    p_is_headquarters: input.isHeadquarters,
    p_is_active: input.isActive,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath(`/platform/tenants/${input.tenantId}`);
  revalidatePath("/platform/tenants");
  revalidatePath("/platform/contracts");

  return {
    status: "success",
    message: input.branchId ? "تم تحديث بيانات الفرع بنجاح." : "تمت إضافة الفرع للشركة بنجاح.",
    data: data ? String(data) : undefined,
  };
}

export async function setTenantModuleEntitlementPlatformAction(input: {
  tenantId: string;
  moduleKey: string;
  isEnabled: boolean;
  allowedBranchIds: string[];
}): Promise<Wave10PlatformActionResult> {
  const ctx = await ensurePlatformAdminRole(["super_admin", "billing_admin", "support_admin"]);
  if (!ctx) {
    return { status: "error", message: "غير مصرح بتعديل موديولات الشركة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("platform_set_tenant_module_entitlement", {
    p_tenant_id: input.tenantId,
    p_module_key: input.moduleKey,
    p_is_enabled: input.isEnabled,
    p_allowed_branch_ids: input.allowedBranchIds,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath(`/platform/tenants/${input.tenantId}`);
  revalidatePath("/platform/contracts");
  revalidatePath("/", "layout");

  return {
    status: "success",
    message: "تم تحديث تفعيل الموديول ونطاق فروعه بنجاح.",
  };
}

export async function addOrUpdateTenantMemberPlatformAction(input: {
  tenantId: string;
  membershipId?: string | null;
  email: string;
  fullName?: string;
  tempPassword?: string;
  roleId: string;
  branchScope: BranchScope;
  branchIds: string[];
  status: "active" | "suspended";
}): Promise<
  Wave10PlatformActionResult<{ mode: string; membership_id?: string; invite_token?: string }>
> {
  const ctx = await ensurePlatformAdminRole(["super_admin", "support_admin"]);
  if (!ctx) {
    return { status: "error", message: "غير مصرح بإدارة مستخدمي الشركة." };
  }

  let authNote = "";
  if (!input.membershipId && input.email.trim() && input.tempPassword?.trim()) {
    const authRes = await maybeCreateAuthUserIfConfigured(
      input.email,
      input.fullName || input.email.split("@")[0],
      input.tempPassword
    );
    if (authRes.warning) {
      authNote = ` (${authRes.warning})`;
    }
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("platform_manage_tenant_member", {
    p_tenant_id: input.tenantId,
    p_membership_id: input.membershipId || null,
    p_email: input.email.trim(),
    p_role_id: input.roleId,
    p_branch_scope: input.branchScope,
    p_branch_ids: input.branchScope === "assigned" ? input.branchIds : [],
    p_status: input.status,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const payload = (data ?? {}) as {
    mode?: string;
    membership_id?: string;
    invite_token?: string;
  };

  revalidatePath(`/platform/tenants/${input.tenantId}`);
  revalidatePath("/platform/tenants");

  const modeMsg =
    payload.mode === "invitation_created"
      ? `تم إنشاء رابط دعوة آمن للمستخدم ${input.email}.${authNote}`
      : payload.mode === "direct_member"
        ? `تم تفعيل المستخدم وربطه بالشركة وصلاحياته فورًا.${authNote}`
        : "تم تحديث صلاحيات وفروع وحالة المستخدم بنجاح.";

  return {
    status: "success",
    message: modeMsg,
    data: {
      mode: payload.mode ?? "updated",
      membership_id: payload.membership_id,
      invite_token: payload.invite_token,
    },
  };
}

export async function upsertTenantRolePermissionsPlatformAction(input: {
  tenantId: string;
  roleId?: string | null;
  code?: string;
  name?: string;
  nameAr: string;
  descriptionAr?: string;
  permissionKeys: string[];
}): Promise<Wave10PlatformActionResult<string>> {
  const ctx = await ensurePlatformAdminRole(["super_admin", "support_admin"]);
  if (!ctx) {
    return { status: "error", message: "غير مصرح بتعديل الأدوار والصلاحيات." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("platform_upsert_tenant_role_permissions", {
    p_tenant_id: input.tenantId,
    p_role_id: input.roleId || null,
    p_code: input.code?.trim() || "",
    p_name: input.name?.trim() || input.nameAr.trim(),
    p_name_ar: input.nameAr.trim(),
    p_description_ar: input.descriptionAr?.trim() || "",
    p_permission_keys: input.permissionKeys,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath(`/platform/tenants/${input.tenantId}`);
  revalidatePath("/", "layout");

  return {
    status: "success",
    message: "تم حفظ الدور الوظيفي ومصفوفة صلاحياته للشركة بنجاح.",
    data: data ? String(data) : undefined,
  };
}

export async function savePlatformProviderProfileAction(
  input: Omit<PlatformProviderProfile, "id" | "services_json" | "updated_at">
): Promise<Wave10PlatformActionResult<PlatformProviderProfile>> {
  const ctx = await ensurePlatformAdminRole(["super_admin", "billing_admin"]);
  if (!ctx) {
    return { status: "error", message: "غير مصرح بتعديل هوية المصمم والشركة المطوّرة." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("platform_save_provider_profile", {
    p_payload: input,
  });

  if (error || !data) {
    return {
      status: "error",
      message: `تعذّر حفظ بيانات MS.HUB: ${error?.message ?? "خطأ غير متوقع"}`,
    };
  }

  revalidatePath("/platform/contracts");
  revalidatePath("/about");
  revalidatePath("/", "layout");

  return {
    status: "success",
    message: "تم حفظ بيانات المصمم والشركة المطوّرة والشعار بنجاح.",
    data: data as PlatformProviderProfile,
  };
}

export async function upsertSubscriptionContractPlatformAction(
  payload: Record<string, unknown>
): Promise<Wave10PlatformActionResult<PlatformSubscriptionContractRecord>> {
  const ctx = await ensurePlatformAdminRole(["super_admin", "billing_admin"]);
  if (!ctx) {
    return { status: "error", message: "غير مصرح بإصدار أو تعديل العقود الرسمية." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("platform_upsert_subscription_contract", {
    p_payload: payload,
  });

  if (error || !data) {
    return {
      status: "error",
      message: `تعذّر حفظ العقد الرسمي: ${error?.message ?? "خطأ غير متوقع"}`,
    };
  }

  const rec = data as PlatformSubscriptionContractRecord;
  revalidatePath("/platform/contracts");
  revalidatePath(`/platform/tenants/${rec.tenant_id}`);
  revalidatePath("/settings/billing");

  return {
    status: "success",
    message: `تم حفظ العقد الرسمي رقم ${rec.contract_number} بنجاح.`,
    data: rec,
  };
}

export async function updateSubscriptionContractStatusPlatformAction(
  contractId: string,
  status: SubscriptionContractStatus
): Promise<Wave10PlatformActionResult> {
  const ctx = await ensurePlatformAdminRole(["super_admin", "billing_admin"]);
  if (!ctx) {
    return { status: "error", message: "غير مصرح بتغيير حالة العقد." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("platform_update_contract_status", {
    p_contract_id: contractId,
    p_status: status,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/platform/contracts");
  revalidatePath("/platform/tenants");
  revalidatePath("/settings/billing");

  return { status: "success", message: "تم تحديث حالة العقد الرسمي بنجاح." };
}
