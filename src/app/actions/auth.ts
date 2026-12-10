"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  ACTIVE_BRANCH_COOKIE,
  ACTIVE_TENANT_COOKIE,
} from "@/lib/auth/cookies";
import {
  checkSlidingWindowRateLimit,
  getClientIpAddress,
} from "@/lib/security/rate-limit";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface AuthActionState {
  error: string | null;
}

export async function signInAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  if (!isSupabaseConfigured()) {
    return {
      error:
        "لم يتم ضبط إعدادات Supabase بعد. أضف NEXT_PUBLIC_SUPABASE_URL وNEXT_PUBLIC_SUPABASE_ANON_KEY داخل ملف .env.local.",
    };
  }

  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const redirectToRaw = String(formData.get("redirectTo") ?? "/");
  const safeRedirectTo =
    redirectToRaw.startsWith("/") && !redirectToRaw.startsWith("//")
      ? redirectToRaw
      : "/";

  if (!email || !password) {
    return { error: "يرجى إدخال البريد الإلكتروني وكلمة المرور." };
  }

  const ip = await getClientIpAddress();
  const rl = checkSlidingWindowRateLimit({
    key: `auth:login:${ip}:${email.toLowerCase()}`,
    maxRequests: 10,
    windowMs: 15 * 60 * 1000,
  });

  if (!rl.allowed) {
    return {
      error: `تم تجاوز الحد المسموح لمحاولات تسجيل الدخول. يرجى الانتظار ${rl.retryAfterSeconds} ثانية قبل إعادة المحاولة.`,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    console.warn("MK ERP Sign-In Rejected:", {
      ip,
      emailDomain: email.split("@")[1] ?? "unknown",
    });
    return {
      error: "تعذّر تسجيل الدخول. تأكد من صحة البريد الإلكتروني وكلمة المرور.",
    };
  }

  // Clear stale tenant/branch cookies on fresh login so server resolves authorized defaults.
  const cookieStore = await cookies();
  cookieStore.delete(ACTIVE_TENANT_COOKIE);
  cookieStore.delete(ACTIVE_BRANCH_COOKIE);

  redirect(safeRedirectTo);
}

export async function signOutAction(): Promise<void> {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  }

  const cookieStore = await cookies();
  cookieStore.delete(ACTIVE_TENANT_COOKIE);
  cookieStore.delete(ACTIVE_BRANCH_COOKIE);

  redirect("/login");
}
