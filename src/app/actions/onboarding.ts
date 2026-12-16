"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  ACTIVE_BRANCH_COOKIE,
  ACTIVE_TENANT_COOKIE,
  getContextCookieOptions,
} from "@/lib/auth/cookies";
import { getSessionContext } from "@/lib/auth/session-context";
import {
  checkSlidingWindowRateLimit,
  getClientIpAddress,
} from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface OnboardingActionState {
  status: "idle" | "error";
  message: string | null;
}

export async function onboardNewTenantAction(
  _prevState: OnboardingActionState,
  formData: FormData
): Promise<OnboardingActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user) {
    return { status: "error", message: "يجب تسجيل الدخول أولًا لإنشاء شركة." };
  }

  const ip = await getClientIpAddress();
  const rl = checkSlidingWindowRateLimit({
    key: `saas:onboard:${ip}:${ctx.user.id}`,
    maxRequests: 5,
    windowMs: 60 * 60 * 1000,
  });
  if (!rl.allowed) {
    return {
      status: "error",
      message: `تم الوصول للحد المؤقت لتأسيس الشركات. حاول مرة أخرى بعد ${rl.retryAfterSeconds} ثانية.`,
    };
  }

  const companyName = String(formData.get("company_name") ?? "").trim();
  const legalName = String(formData.get("legal_name") ?? "").trim() || null;
  const slug = String(formData.get("slug") ?? "").trim();
  const branchNameAr =
    String(formData.get("branch_name_ar") ?? "").trim() || "الفرع الرئيسي";
  const branchNameEn =
    String(formData.get("branch_name_en") ?? "").trim() || "Main Branch";
  const planCode = String(formData.get("plan_code") ?? "business").trim();
  const nextDestination = String(formData.get("next_step") ?? "dashboard").trim();
  const currencyCode = String(formData.get("currency_code") ?? "EGP")
    .trim()
    .toUpperCase();

  if (companyName.length < 2) {
    return {
      status: "error",
      message: "يرجى إدخال اسم الشركة (حرفين على الأقل).",
    };
  }

  if (slug.length < 3 || !/^[a-zA-Z0-9-]+$/.test(slug)) {
    return {
      status: "error",
      message:
        "يرجى إدخال معرّف الشركة (Slug) بحروف إنجليزية وأرقام وشرطات فقط (3 أحرف على الأقل).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("onboard_new_tenant", {
    p_company_name: companyName,
    p_legal_name: legalName,
    p_slug: slug,
    p_branch_name_ar: branchNameAr,
    p_branch_name_en: branchNameEn,
    p_plan_code: planCode,
    p_currency_code: currencyCode,
  });

  if (error) {
    return {
      status: "error",
      message:
        error.code === "23505"
          ? "معرّف الشركة (Slug) مستخدم بالفعل لشركة أخرى، اختر معرّفًا مختلفًا."
          : `تعذّر تأسيس الشركة: ${error.message}`,
    };
  }

  const row = Array.isArray(data)
    ? (data[0] as { tenant_id?: string } | undefined)
    : undefined;

  if (row?.tenant_id) {
    try {
      await supabase.rpc("provision_tenant", { p_tenant_id: row.tenant_id });
    } catch {
      // Non-blocking fallback: Dashboard checklist can trigger provisioning if migration 072 is pending
    }
    const cookieStore = await cookies();
    const opts = getContextCookieOptions();
    cookieStore.set(ACTIVE_TENANT_COOKIE, row.tenant_id, opts);
    cookieStore.delete(ACTIVE_BRANCH_COOKIE);
  }

  revalidatePath("/", "layout");
  redirect(nextDestination === "billing" ? "/settings/billing?welcome=1" : "/");
}
