"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Eye, EyeOff, Lock, Mail, ShieldCheck } from "lucide-react";
import { signInAction, type AuthActionState } from "@/app/actions/auth";

const INITIAL_STATE: AuthActionState = { error: null };

interface LoginFormProps {
  isSupabaseConfigured: boolean;
  redirectTo?: string;
}

export function LoginForm({
  isSupabaseConfigured,
  redirectTo = "/",
}: LoginFormProps) {
  const [state, formAction, isPending] = useActionState(
    signInAction,
    INITIAL_STATE
  );
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="w-full max-w-md">
      <div className="mb-8">
        <div className="mb-4 flex items-center gap-3 lg:hidden">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-sm font-bold text-white">
            MK
          </div>
          <div>
            <p className="text-base font-bold text-slate-900">MK ERP</p>
            <p className="text-xs text-slate-500">
              منصة إدارة موارد المؤسسات السحابية
            </p>
          </div>
        </div>

        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          تسجيل الدخول إلى MK ERP
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          سجّل الدخول بحسابك المعتمد للوصول إلى الشركات والفروع المصرح لك بها.
        </p>
      </div>

      {!isSupabaseConfigured ? (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs leading-relaxed text-amber-900">
          <p className="font-semibold">إعداد Supabase مطلوب لتفعيل المصادقة:</p>
          <p className="mt-1">
            انسخ <code>.env.example</code> إلى <code>.env.local</code> وأضف
            بيانات مشروع Supabase لتسجيل الدخول الحقيقي.
          </p>
          <Link
            href="/"
            className="mt-2 inline-block font-semibold text-amber-950 underline"
          >
            عرض صفحة التحقق من الجاهزية ←
          </Link>
        </div>
      ) : null}

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="redirectTo" value={redirectTo} />

        {state.error ? (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
          >
            {state.error}
          </div>
        ) : null}

        <div>
          <label
            htmlFor="email"
            className="mb-1.5 block text-xs font-semibold text-slate-700"
          >
            البريد الإلكتروني
          </label>
          <div className="relative">
            <Mail
              className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              dir="ltr"
              placeholder="name@company.com"
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-4 pr-10 text-left text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/15"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="password"
            className="mb-1.5 block text-xs font-semibold text-slate-700"
          >
            كلمة المرور
          </label>
          <div className="relative">
            <Lock
              className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              required
              autoComplete="current-password"
              dir="ltr"
              placeholder="••••••••"
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-10 text-left text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/15"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 transition-colors hover:text-slate-600"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={isPending || !isSupabaseConfigured}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          <span>{isPending ? "جاري التحقق..." : "تسجيل الدخول"}</span>
        </button>
      </form>
    </div>
  );
}
