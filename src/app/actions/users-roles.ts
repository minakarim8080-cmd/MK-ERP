"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { recordAuditLog } from "@/lib/audit";
import {
  ACTIVE_BRANCH_COOKIE,
  ACTIVE_TENANT_COOKIE,
  getContextCookieOptions,
} from "@/lib/auth/cookies";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { BranchScope } from "@/types";

export interface GovernanceActionResult {
  status: "success" | "error";
  message: string;
  inviteToken?: string;
  tenantId?: string;
}

export async function createInvitationAction(input: {
  email: string;
  roleId: string;
  branchScope: BranchScope;
  branchIds: string[];
  expiresInDays?: number;
}): Promise<GovernanceActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return {
      status: "error",
      message: "اشتراك الشركة موقوف أو منتهي الصلاحية حاليًا.",
    };
  }
  if (!hasTenantPermission(ctx, "members.manage")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية دعوة أو إدارة المستخدمين (members.manage).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_tenant_invitation", {
    p_tenant_id: ctx.activeTenant.id,
    p_email: input.email.trim(),
    p_role_id: input.roleId,
    p_branch_scope: input.branchScope,
    p_branch_ids: input.branchScope === "assigned" ? input.branchIds : [],
    p_expires_in_days: input.expiresInDays ?? 7,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data)
    ? (data[0] as { raw_token?: string } | undefined)
    : undefined;

  revalidatePath("/settings/users");
  return {
    status: "success",
    message: "تم إنشاء الدعوة الآمنة بنجاح. انسخ رابط الدعوة وأرسله للموظف.",
    inviteToken: row?.raw_token,
  };
}

export async function revokeInvitationAction(
  invitationId: string
): Promise<GovernanceActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "members.manage")) {
    return { status: "error", message: "ليست لديك صلاحية members.manage." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("revoke_tenant_invitation", {
    p_invitation_id: invitationId,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/settings/users");
  return { status: "success", message: "تم إلغاء الدعوة بنجاح." };
}

export async function acceptInvitationAction(
  rawToken: string
): Promise<GovernanceActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً لقبول الدعوة." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("accept_tenant_invitation", {
    p_raw_token: rawToken.trim(),
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data)
    ? (data[0] as { tenant_id?: string } | undefined)
    : undefined;

  if (row?.tenant_id) {
    const cookieStore = await cookies();
    cookieStore.set(
      ACTIVE_TENANT_COOKIE,
      row.tenant_id,
      getContextCookieOptions()
    );
    cookieStore.delete(ACTIVE_BRANCH_COOKIE);
  }

  revalidatePath("/", "layout");
  return {
    status: "success",
    message: "تم تفعيل عضويتك بنجاح وربطك بالشركة.",
    tenantId: row?.tenant_id,
  };
}

export async function updateMembershipAction(input: {
  membershipId: string;
  roleId: string;
  branchScope: BranchScope;
  branchIds: string[];
  status: "active" | "suspended";
}): Promise<GovernanceActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "members.manage")) {
    return { status: "error", message: "ليست لديك صلاحية members.manage." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("update_tenant_membership", {
    p_membership_id: input.membershipId,
    p_role_id: input.roleId,
    p_branch_scope: input.branchScope,
    p_branch_ids: input.branchScope === "assigned" ? input.branchIds : [],
    p_status: input.status,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/settings/users");
  revalidatePath("/", "layout");
  return {
    status: "success",
    message:
      input.status === "suspended"
        ? "تم تعليق العضوية وإيقاف صلاحية الوصول فورًا."
        : "تم تحديث دور ونطاق فروع العضوية بنجاح.",
  };
}

export async function upsertCustomRoleAction(input: {
  roleId?: string | null;
  code?: string;
  name?: string;
  nameAr: string;
  descriptionAr?: string;
  permissionKeys: string[];
}): Promise<GovernanceActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return {
      status: "error",
      message: "اشتراك الشركة موقوف أو منتهي الصلاحية حاليًا.",
    };
  }
  if (!hasTenantPermission(ctx, "roles.manage")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية إدارة الأدوار والصلاحيات (roles.manage).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("upsert_custom_role_with_permissions", {
    p_tenant_id: ctx.activeTenant.id,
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

  revalidatePath("/settings/roles");
  revalidatePath("/settings/users");
  return { status: "success", message: "تم حفظ الدور المخصّص ومصفوفة الصلاحيات." };
}

export async function deleteCustomRoleAction(
  roleId: string
): Promise<GovernanceActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "roles.manage")) {
    return { status: "error", message: "ليست لديك صلاحية roles.manage." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("delete_custom_role", {
    p_role_id: roleId,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/settings/roles");
  revalidatePath("/settings/users");
  return { status: "success", message: "تم حذف الدور المخصّص." };
}

export async function toggleSegregationOfDutiesAction(
  enforce: boolean
): Promise<GovernanceActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (
    !hasTenantPermission(ctx, "tenant.settings.manage") &&
    !hasTenantPermission(ctx, "roles.manage")
  ) {
    return {
      status: "error",
      message: "ليست لديك صلاحية تعديل سياسات الرقابة الداخلية.",
    };
  }

  const nextSettings = {
    ...(ctx.activeTenant.settings ?? {}),
    enforce_segregation_of_duties: enforce,
  };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("tenants")
    .update({ settings: nextSettings })
    .eq("id", ctx.activeTenant.id);

  if (error) {
    return { status: "error", message: error.message };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "tenant.segregation_of_duties_toggled",
    entityType: "tenant",
    entityId: ctx.activeTenant.id,
    metadata: { enforce_segregation_of_duties: enforce },
  });

  revalidatePath("/settings/users");
  revalidatePath("/settings/company");
  return {
    status: "success",
    message: enforce
      ? "تم تفعيل فصل الواجبات (SoD): لا يمكن لمنشئ القيد أو السند اعتماده بنفسه."
      : "تم تعطيل إلزامية فصل الواجبات.",
  };
}

export async function createLegalEntityAction(input: {
  code: string;
  legal_name_ar: string;
  legal_name_en: string;
  tax_registration_number?: string;
  commercial_register?: string;
}): Promise<GovernanceActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "tenant.settings.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة الكيانات القانونية." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("legal_entities")
    .insert({
      tenant_id: ctx.activeTenant.id,
      code: input.code.trim().toUpperCase(),
      legal_name_ar: input.legal_name_ar.trim(),
      legal_name_en: input.legal_name_en.trim() || input.legal_name_ar.trim(),
      tax_registration_number: input.tax_registration_number?.trim() || null,
      commercial_register: input.commercial_register?.trim() || null,
      country_code: "EG",
      functional_currency: ctx.activeTenant.currency_code,
      is_default: false,
      is_active: true,
    })
    .select("id")
    .single();

  if (error) {
    return { status: "error", message: error.message };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "tenant.legal_entity_created",
    entityType: "legal_entity",
    entityId: data?.id ?? null,
    metadata: { code: input.code, legal_name_ar: input.legal_name_ar },
  });

  revalidatePath("/settings/users");
  revalidatePath("/settings/company");
  return { status: "success", message: "تمت إضافة الكيان القانوني بنجاح." };
}
