"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { BillingCycle, ProrationPreviewResult } from "@/types";

export interface BillingActionResult<T = undefined> {
  status: "success" | "error";
  message: string;
  data?: T;
}

export async function previewPlanChangeAction(
  targetPlanId: string,
  billingCycle: BillingCycle
): Promise<BillingActionResult<ProrationPreviewResult>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("preview_subscription_plan_change", {
    p_tenant_id: ctx.activeTenant.id,
    p_target_plan_id: targetPlanId,
    p_billing_cycle: billingCycle,
  });

  if (error || !data) {
    return {
      status: "error",
      message: error?.message ?? "تعذّر حساب معاينة تغيير الباقة.",
    };
  }

  return {
    status: "success",
    message: "تم حساب تفاصيل الترقية والتسوية التناسبية.",
    data: data as ProrationPreviewResult,
  };
}

export async function startSandboxCheckoutAction(input: {
  targetPlanId: string;
  billingCycle: BillingCycle;
  billingEmail?: string;
  billingPhone?: string;
}): Promise<
  BillingActionResult<{
    checkout_session_id: string;
    invoice_id: string;
    invoice_number: string;
    session_token: string;
    subtotal_amount: number;
    credit_applied_amount: number;
    tax_amount: number;
    total_amount: number;
    currency_code: string;
  }>
> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }

  if (
    !hasTenantPermission(ctx, "tenant.settings.manage") &&
    !ctx.isPlatformAdmin
  ) {
    return {
      status: "error",
      message: "ليست لديك صلاحية إدارة اشتراك الشركة (tenant.settings.manage).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(
    "create_subscription_checkout_session",
    {
      p_tenant_id: ctx.activeTenant.id,
      p_plan_id: input.targetPlanId,
      p_billing_cycle: input.billingCycle,
      p_billing_email: input.billingEmail?.trim() || null,
      p_billing_phone: input.billingPhone?.trim() || null,
    }
  );

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data)
    ? (data[0] as Record<string, unknown> | undefined)
    : undefined;
  if (!row) {
    return { status: "error", message: "تعذّر إنشاء جلسة الدفع التجريبية." };
  }

  revalidatePath("/settings/billing");
  revalidatePath("/platform/plans");
  return {
    status: "success",
    message: `تم إصدار الفاتورة ${String(row.invoice_number)} وجلسة الدفع التجريبية.`,
    data: {
      checkout_session_id: String(row.checkout_session_id),
      invoice_id: String(row.invoice_id),
      invoice_number: String(row.invoice_number),
      session_token: String(row.session_token),
      subtotal_amount: Number(row.subtotal_amount ?? 0),
      credit_applied_amount: Number(row.credit_applied_amount ?? 0),
      tax_amount: Number(row.tax_amount ?? 0),
      total_amount: Number(row.total_amount ?? 0),
      currency_code: String(row.currency_code ?? "EGP"),
    },
  };
}

export async function completeSandboxCheckoutAction(input: {
  checkoutSessionId: string;
  invoiceId: string;
  outcome: "success" | "fail";
  cardBrand: "visa" | "mastercard" | "meeza" | "amex" | "other";
  last4: string;
  expMonth: number;
  expYear: number;
  holderName?: string;
}): Promise<BillingActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }

  if (
    !hasTenantPermission(ctx, "tenant.settings.manage") &&
    !ctx.isPlatformAdmin
  ) {
    return {
      status: "error",
      message: "ليست لديك صلاحية إتمام السداد (tenant.settings.manage).",
    };
  }

  const cleanLast4 = input.last4.trim();
  if (input.outcome === "success" && !/^[0-9]{4}$/.test(cleanLast4)) {
    return {
      status: "error",
      message:
        "لأغراض الأمان (PCI)، يُسمح فقط بإدخال آخر 4 أرقام من البطاقة التجريبية دون إدخال رقم البطاقة الكامل أو CVV.",
    };
  }

  const eventId = `sbx_evt_${crypto.randomUUID()}`;
  const tokenRef = `tok_sbx_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("process_platform_payment_webhook", {
    p_provider: "sandbox",
    p_provider_event_id: eventId,
    p_event_type:
      input.outcome === "success" ? "payment_succeeded" : "payment_failed",
    p_signature_valid: true,
    p_checkout_session_id: input.checkoutSessionId,
    p_invoice_id: input.invoiceId,
    p_tenant_id: ctx.activeTenant.id,
    p_provider_ref: `pay_sbx_${crypto.randomUUID().slice(0, 10)}`,
    p_masked_card:
      input.outcome === "success"
        ? {
            brand: input.cardBrand,
            last4: cleanLast4,
            exp_month: Math.max(1, Math.min(12, Math.floor(input.expMonth))),
            exp_year: Math.max(2024, Math.min(2100, Math.floor(input.expYear))),
            holder_name: input.holderName?.trim() || ctx.activeTenant.name,
            provider_token_ref: tokenRef,
          }
        : null,
    p_occurred_at: new Date().toISOString(),
    p_raw_summary: {
      mode: "sandbox",
      source: "tenant_billing_portal",
    },
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/", "layout");
  revalidatePath("/settings/billing");
  revalidatePath("/settings/company");
  revalidatePath("/settings/modules");
  revalidatePath("/platform");
  revalidatePath("/platform/plans");
  revalidatePath("/platform/tenants");

  const statusResult = (data as { subscription_status?: string } | null)
    ?.subscription_status;

  return {
    status: input.outcome === "success" ? "success" : "error",
    message:
      input.outcome === "success"
        ? "تم تأكيد السداد التجريبي وتفعيل الباقة وتحديث الصلاحيات والحدود فورًا."
        : `تم تسجيل محاولة سداد فاشلة ودخل الاشتراك مرحلة (${statusResult ?? "grace_period"}) للتحصيل.`,
  };
}

export async function simulateSubscriptionLifecycleEventAction(
  eventType: "payment_failed" | "grace_expired" | "subscription_renewed"
): Promise<BillingActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }

  if (
    !hasTenantPermission(ctx, "tenant.settings.manage") &&
    !ctx.isPlatformAdmin
  ) {
    return {
      status: "error",
      message: "ليست لديك صلاحية محاكاة أحداث الاشتراك (tenant.settings.manage).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("process_platform_payment_webhook", {
    p_provider: "sandbox",
    p_provider_event_id: `sbx_sim_${crypto.randomUUID()}`,
    p_event_type: eventType,
    p_signature_valid: true,
    p_checkout_session_id: null,
    p_invoice_id: null,
    p_tenant_id: ctx.activeTenant.id,
    p_provider_ref: `sim_${Date.now()}`,
    p_masked_card: null,
    p_occurred_at: new Date().toISOString(),
    p_raw_summary: { mode: "sandbox", simulated_from_ui: true },
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/", "layout");
  revalidatePath("/settings/billing");
  revalidatePath("/platform");
  revalidatePath("/platform/plans");
  revalidatePath("/platform/tenants");

  const resObj = (data ?? {}) as {
    status?: string;
    subscription_status?: string;
  };
  return {
    status: "success",
    message: `تم تنفيذ حدث (${eventType}) بنجاح — النتيجة: ${resObj.status ?? "processed"} (الحالة: ${resObj.subscription_status ?? ctx.activeTenant.subscription_status}).`,
  };
}

export async function cancelSubscriptionAction(input: {
  immediate: boolean;
  reason: string;
}): Promise<BillingActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }

  if (
    !hasTenantPermission(ctx, "tenant.settings.manage") &&
    !ctx.isPlatformAdmin
  ) {
    return {
      status: "error",
      message: "ليست لديك صلاحية إلغاء الاشتراك (tenant.settings.manage).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("cancel_tenant_subscription", {
    p_tenant_id: ctx.activeTenant.id,
    p_immediate: input.immediate,
    p_reason: input.reason.trim() || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/", "layout");
  revalidatePath("/settings/billing");
  revalidatePath("/platform");
  revalidatePath("/platform/tenants");

  return {
    status: "success",
    message: input.immediate
      ? "تم إلغاء الاشتراك فورًا مع الاحتفاظ الكامل بجميع الفواتير والسجلات المالية للقراءة والتصدير."
      : "تم جدولة إلغاء الاشتراك بنهاية دورة الفوترة الحالية دون تجديد تلقائي.",
  };
}

export async function reactivateSubscriptionAction(
  billingCycle?: BillingCycle
): Promise<
  BillingActionResult<{
    mode: "resumed_active" | "checkout_required";
    checkout_session_id?: string;
    invoice_id?: string;
    invoice_number?: string;
    total_amount?: number;
  }>
> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }

  if (
    !hasTenantPermission(ctx, "tenant.settings.manage") &&
    !ctx.isPlatformAdmin
  ) {
    return {
      status: "error",
      message: "ليست لديك صلاحية إعادة تفعيل الاشتراك (tenant.settings.manage).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("reactivate_tenant_subscription", {
    p_tenant_id: ctx.activeTenant.id,
    p_billing_cycle: billingCycle ?? null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/", "layout");
  revalidatePath("/settings/billing");
  revalidatePath("/platform");
  revalidatePath("/platform/plans");
  revalidatePath("/platform/tenants");

  const result = data as {
    mode: "resumed_active" | "checkout_required";
    checkout_session_id?: string;
    invoice_id?: string;
    invoice_number?: string;
    total_amount?: number;
  };

  return {
    status: "success",
    message:
      result.mode === "resumed_active"
        ? "تم إلغاء جدولة الإيقاف واستئناف الاشتراك النشط بنجاح."
        : `تم فتح فاتورة إعادة التفعيل ${result.invoice_number ?? ""} — أكمل السداد من نافذة الدفع التجريبي.`,
    data: result,
  };
}
