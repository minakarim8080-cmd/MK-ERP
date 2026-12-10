"use server";

import { revalidatePath } from "next/cache";
import { recordAuditLog } from "@/lib/audit";
import { getSessionContext } from "@/lib/auth/session-context";
import {
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
} from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { SubscriptionStatus } from "@/types";

export interface PlatformActionState {
  status: "idle" | "success" | "error";
  message: string | null;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Provisions a brand-new SaaS tenant dynamically with its default RBAC roles
 * and initial branches. Strictly restricted to verified Platform Administrators.
 */
export async function createTenantAction(
  _prevState: PlatformActionState,
  formData: FormData
): Promise<PlatformActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.isPlatformAdmin) {
    return {
      status: "error",
      message: "غير مصرح: هذه العملية محصورة بمسؤولي منصة MK ERP فقط.",
    };
  }

  if (!isSupabaseAdminConfigured()) {
    return {
      status: "error",
      message:
        "يلزم ضبط SUPABASE_SERVICE_ROLE_KEY في متغيرات الخادم (.env.local) لإنشاء شركات جديدة.",
    };
  }

  const name = String(formData.get("name") ?? "").trim();
  const legalName = String(formData.get("legal_name") ?? "").trim() || null;
  const rawSlug = String(formData.get("slug") ?? "").trim();
  const slug = slugify(rawSlug || name);
  const planCode = String(formData.get("plan_code") ?? "business").trim();
  const subscriptionStatus = String(
    formData.get("subscription_status") ?? "trial"
  ) as SubscriptionStatus;
  const initialBranchesRaw = String(formData.get("initial_branches") ?? "").trim();

  if (!name || !slug) {
    return {
      status: "error",
      message: "يرجى إدخال اسم الشركة والمعرّف (Slug) باللغة الإنجليزية.",
    };
  }

  const admin = createSupabaseAdminClient();

  const { data: plan } = await admin
    .from("subscription_plans")
    .select("id, max_branches, max_users, trial_days")
    .eq("code", planCode)
    .maybeSingle();

  const trialEndsAt =
    subscriptionStatus === "trial"
      ? new Date(
          Date.now() + (plan?.trial_days ?? 14) * 24 * 60 * 60 * 1000
        ).toISOString()
      : null;

  const { data: tenant, error: tenantError } = await admin
    .from("tenants")
    .insert({
      slug,
      name,
      legal_name: legalName,
      plan_id: plan?.id ?? null,
      subscription_status: subscriptionStatus,
      trial_ends_at: trialEndsAt,
      max_branches: plan?.max_branches ?? 3,
      max_users: plan?.max_users ?? 15,
      currency_code: "EGP",
      locale: "ar",
      timezone: "Africa/Cairo",
    })
    .select("id, slug, name")
    .single();

  if (tenantError || !tenant) {
    return {
      status: "error",
      message:
        tenantError?.code === "23505"
          ? "معرّف الشركة (Slug) مستخدم بالفعل لشركة أخرى."
          : `تعذّر إنشاء الشركة: ${tenantError?.message ?? "خطأ غير متوقع"}`,
    };
  }

  // Provision default RBAC roles & permissions via PostgreSQL function
  await admin.rpc("provision_tenant_defaults", { p_tenant_id: tenant.id });

  // Provision dynamic initial branches from comma-separated input (or 1 Main branch)
  const branchNames = initialBranchesRaw
    .split(/[،,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);

  const branchesToCreate =
    branchNames.length > 0 ? branchNames : ["Main Branch"];

  const branchPayload = branchesToCreate.map((branchName, index) => ({
    tenant_id: tenant.id,
    code: `BR-${String(index + 1).padStart(2, "0")}`,
    name: branchName,
    name_ar: branchName,
    is_headquarters: index === 0,
    is_active: true,
  }));

  await admin.from("branches").insert(branchPayload);

  await recordAuditLog({
    tenantId: tenant.id,
    actorUserId: ctx.user.id,
    actorScope: "platform",
    action: "platform.tenant_provisioned",
    entityType: "tenant",
    entityId: tenant.id,
    metadata: {
      slug: tenant.slug,
      name: tenant.name,
      plan_code: planCode,
      branches_count: branchPayload.length,
    },
  });

  revalidatePath("/platform");
  revalidatePath("/platform/tenants");
  return {
    status: "success",
    message: `تم إنشاء الشركة "${tenant.name}" مع ${branchPayload.length} فروع والأدوار الافتراضية بنجاح.`,
  };
}

export async function updateTenantSubscriptionAction(
  tenantId: string,
  subscriptionStatus: SubscriptionStatus
): Promise<PlatformActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.isPlatformAdmin) {
    return {
      status: "error",
      message: "غير مصرح: هذه العملية محصورة بمسؤولي المنصة فقط.",
    };
  }

  if (!isSupabaseAdminConfigured()) {
    return {
      status: "error",
      message: "يلزم ضبط SUPABASE_SERVICE_ROLE_KEY على الخادم.",
    };
  }

  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("tenants")
    .update({ subscription_status: subscriptionStatus })
    .eq("id", tenantId);

  if (error) {
    return { status: "error", message: `تعذّر تحديث الحالة: ${error.message}` };
  }

  await recordAuditLog({
    tenantId,
    actorUserId: ctx.user.id,
    actorScope: "platform",
    action: "platform.tenant_subscription_updated",
    entityType: "tenant",
    entityId: tenantId,
    metadata: { subscription_status: subscriptionStatus },
  });

  revalidatePath("/platform");
  revalidatePath("/platform/tenants");
  return { status: "success", message: "تم تحديث حالة اشتراك الشركة بنجاح." };
}

/**
 * Manages full SaaS subscription lifecycle (plan, status, branch/user quotas,
 * trial end date, notes) via PostgreSQL SECURITY DEFINER RPC.
 */
export async function manageTenantSubscriptionAction(
  _prevState: PlatformActionState,
  formData: FormData
): Promise<PlatformActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.isPlatformAdmin) {
    return {
      status: "error",
      message: "غير مصرح: هذه العملية محصورة بمسؤولي منصة MK ERP فقط.",
    };
  }

  const tenantId = String(formData.get("tenant_id") ?? "").trim();
  const planId = String(formData.get("plan_id") ?? "").trim() || null;
  const subscriptionStatus = String(
    formData.get("subscription_status") ?? "active"
  ).trim() as SubscriptionStatus;
  const maxBranches = Number(formData.get("max_branches") ?? 0);
  const maxUsers = Number(formData.get("max_users") ?? 0);
  const trialEndsRaw = String(formData.get("trial_ends_at") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim() || null;

  if (!tenantId || maxBranches < 1 || maxUsers < 1) {
    return {
      status: "error",
      message: "يرجى التأكد من تحديد الشركة والحدود (1 فأكثر للفروع والمستخدمين).",
    };
  }

  const trialEndsAt = trialEndsRaw ? new Date(trialEndsRaw).toISOString() : null;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("platform_update_tenant_subscription", {
    p_tenant_id: tenantId,
    p_plan_id: planId,
    p_subscription_status: subscriptionStatus,
    p_max_branches: Math.floor(maxBranches),
    p_max_users: Math.floor(maxUsers),
    p_trial_ends_at: trialEndsAt,
    p_notes: notes,
  });

  if (error) {
    return { status: "error", message: `تعذّر تحديث الاشتراك: ${error.message}` };
  }

  revalidatePath("/platform");
  revalidatePath("/platform/tenants");
  revalidatePath("/platform/plans");
  revalidatePath("/platform/audit");
  revalidatePath("/", "layout");

  return {
    status: "success",
    message: "تم تحديث باقة الاشتراك والحدود وتسجيل الحدث بنجاح.",
  };
}
