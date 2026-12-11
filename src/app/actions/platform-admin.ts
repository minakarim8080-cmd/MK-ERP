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
  if (
    !ctx.isAuthenticated ||
    !ctx.user ||
    !ctx.isPlatformAdmin ||
    ctx.platformAdminRole !== "super_admin"
  ) {
    return {
      status: "error",
      message:
        "غير مصرح: هذه العملية محصورة بالمدير الأعلى لمنصة MK ERP (super_admin).",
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

  const maxBranches = plan?.max_branches ?? 3;
  const branchNames = initialBranchesRaw
    .split(/[،,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
  const branchesToCreate =
    branchNames.length > 0 ? branchNames : ["Main Branch"];

  if (branchesToCreate.length > maxBranches) {
    return {
      status: "error",
      message: `عدد الفروع المطلوبة (${branchesToCreate.length}) يتجاوز حد الباقة المختارة (${maxBranches}).`,
    };
  }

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
      max_branches: maxBranches,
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
  const { error: provErr } = await admin.rpc("provision_tenant_defaults", {
    p_tenant_id: tenant.id,
  });
  if (provErr) {
    await admin.from("tenants").delete().eq("id", tenant.id);
    return {
      status: "error",
      message: `تعذّر تهيئة صلاحيات الشركة: ${provErr.message}`,
    };
  }

  // Provision default legal entity for the newly provisioned tenant
  const { data: legalEntity, error: leErr } = await admin
    .from("legal_entities")
    .insert({
      tenant_id: tenant.id,
      code: "LE-01",
      legal_name_ar: legalName || tenant.name,
      legal_name_en: legalName || tenant.name,
      country_code: "EG",
      functional_currency: "EGP",
      is_default: true,
      is_active: true,
    })
    .select("id")
    .single();

  if (leErr) {
    await admin.from("tenants").delete().eq("id", tenant.id);
    return {
      status: "error",
      message: `تعذّر إنشاء الكيان القانوني للشركة: ${leErr.message}`,
    };
  }

  const branchPayload = branchesToCreate.map((branchName, index) => ({
    tenant_id: tenant.id,
    legal_entity_id: legalEntity?.id ?? null,
    code: `BR-${String(index + 1).padStart(2, "0")}`,
    name: branchName,
    name_ar: branchName,
    is_headquarters: index === 0,
    is_active: true,
  }));

  const { error: branchErr } = await admin.from("branches").insert(branchPayload);
  if (branchErr) {
    await admin.from("tenants").delete().eq("id", tenant.id);
    return {
      status: "error",
      message: `تعذّر إنشاء الفروع المبدئية: ${branchErr.message}`,
    };
  }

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
  if (
    !ctx.isAuthenticated ||
    !ctx.user ||
    !ctx.isPlatformAdmin ||
    (ctx.platformAdminRole !== "super_admin" &&
      ctx.platformAdminRole !== "billing_admin")
  ) {
    return {
      status: "error",
      message:
        "غير مصرح: تغيير حالة الاشتراك مقصور على مسؤولي المنصة (super_admin / billing_admin).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data: current } = await supabase
    .from("tenants")
    .select("plan_id, max_branches, max_users, trial_ends_at")
    .eq("id", tenantId)
    .maybeSingle();

  if (!current) {
    return { status: "error", message: "الشركة غير موجودة." };
  }

  const { error } = await supabase.rpc("platform_update_tenant_subscription", {
    p_tenant_id: tenantId,
    p_plan_id: current.plan_id,
    p_subscription_status: subscriptionStatus,
    p_max_branches: current.max_branches,
    p_max_users: current.max_users,
    p_trial_ends_at: current.trial_ends_at,
    p_notes: "Quick status update from Platform Console",
  });

  if (error) {
    return { status: "error", message: `تعذّر تحديث الحالة: ${error.message}` };
  }

  revalidatePath("/platform");
  revalidatePath("/platform/tenants");
  revalidatePath("/platform/plans");
  return { status: "success", message: "تم تحديث حالة اشتراك الشركة وتسجيل الحدث بنجاح." };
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
  if (
    !ctx.isAuthenticated ||
    !ctx.user ||
    !ctx.isPlatformAdmin ||
    (ctx.platformAdminRole !== "super_admin" &&
      ctx.platformAdminRole !== "billing_admin")
  ) {
    return {
      status: "error",
      message:
        "غير مصرح: هذه العملية مقصورة على مسؤولي المنصة (super_admin / billing_admin).",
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

export async function upsertSubscriptionPlanAction(input: {
  planId: string | null;
  code: string;
  name: string;
  nameAr: string;
  descriptionAr: string;
  monthlyPriceEgp: number;
  annualPriceEgp: number;
  currencyCode: string;
  billingInterval: "monthly" | "annual";
  trialDays: number;
  gracePeriodDays: number;
  maxBranches: number;
  maxUsers: number;
  allowedModules: string[];
  isActive: boolean;
  changeReason: string;
}): Promise<PlatformActionState> {
  const ctx = await getSessionContext();
  if (
    !ctx.isAuthenticated ||
    !ctx.user ||
    !ctx.isPlatformAdmin ||
    (ctx.platformAdminRole !== "super_admin" &&
      ctx.platformAdminRole !== "billing_admin")
  ) {
    return {
      status: "error",
      message:
        "غير مصرح: تعديل الباقات والأسعار مقصور على (super_admin / billing_admin) فقط.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("platform_upsert_subscription_plan", {
    p_plan_id: input.planId,
    p_code: input.code,
    p_name: input.name,
    p_name_ar: input.nameAr,
    p_description_ar: input.descriptionAr || null,
    p_monthly_price_egp: input.monthlyPriceEgp,
    p_annual_price_egp: input.annualPriceEgp,
    p_currency_code: input.currencyCode || "EGP",
    p_billing_interval: input.billingInterval,
    p_trial_days: Math.floor(input.trialDays),
    p_grace_period_days: Math.floor(input.gracePeriodDays),
    p_max_branches: Math.floor(input.maxBranches),
    p_max_users: Math.floor(input.maxUsers),
    p_allowed_modules: input.allowedModules,
    p_features: [],
    p_is_active: input.isActive,
    p_change_reason:
      input.changeReason.trim() || "تحديث كتالوج الباقات من لوحة إدارة المنصة",
  });

  if (error) {
    return {
      status: "error",
      message: `تعذّر حفظ الباقة: ${error.message}`,
    };
  }

  revalidatePath("/platform");
  revalidatePath("/platform/plans");
  revalidatePath("/platform/tenants");
  revalidatePath("/platform/audit");
  revalidatePath("/settings/billing");
  revalidatePath("/onboarding");

  return {
    status: "success",
    message:
      "تم حفظ الباقة وتسجيل إصدار التسعير التاريخي غير القابل للتعديل بنجاح.",
  };
}

export async function runPlatformDunningSweepAction(): Promise<PlatformActionState> {
  const ctx = await getSessionContext();
  if (
    !ctx.isAuthenticated ||
    !ctx.user ||
    !ctx.isPlatformAdmin ||
    (ctx.platformAdminRole !== "super_admin" &&
      ctx.platformAdminRole !== "billing_admin")
  ) {
    return {
      status: "error",
      message:
        "غير مصرح: تشغيل فحص التحصيل وتعليق المتأخرين مقصور على (super_admin / billing_admin).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("evaluate_tenant_dunning_escalation", {
    p_tenant_id: null,
  });

  if (error) {
    return {
      status: "error",
      message: `تعذّر تنفيذ فحص التحصيل: ${error.message}`,
    };
  }

  const suspendedCount = Number(data ?? 0);
  revalidatePath("/platform");
  revalidatePath("/platform/plans");
  revalidatePath("/platform/tenants");
  revalidatePath("/platform/audit");

  return {
    status: "success",
    message:
      suspendedCount > 0
        ? `تم تعليق ${suspendedCount} شركة انتهت مهلة السماح الخاصة بها تلقائيًا.`
        : "لا توجد شركات انتهت مهلة السماح الخاصة بها حاليًا.",
  };
}
