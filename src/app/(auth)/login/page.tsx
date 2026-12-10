import type { Metadata } from "next";
import { Building2, Layers3, ShieldCheck } from "lucide-react";
import { LoginForm } from "@/components/auth/LoginForm";
import { isSupabaseConfigured } from "@/lib/supabase/client";

export const metadata: Metadata = {
  title: "تسجيل الدخول",
};

const PLATFORM_HIGHLIGHTS = [
  {
    icon: Building2,
    title: "منصة SaaS متعددة الشركات والفروع",
    description:
      "لكل شركة فروعها، مستخدموها، صلاحياتها، وبياناتها المعزولة كليًا على مستوى قاعدة البيانات.",
  },
  {
    icon: ShieldCheck,
    title: "أمان وعزل صارم بـ PostgreSQL RLS",
    description:
      "تحقق مركزي على الخادم لعضوية الشركة ونطاق الفروع مع سجل تدقيق غير قابل للتعديل.",
  },
  {
    icon: Layers3,
    title: "جاهزية تجارية للتوسع والوحدات المالية",
    description:
      "معمارية قابلة للنمو لربط المحاسبة والمخزون والمبيعات والمشتريات والباقات المستقبلية.",
  },
];

interface LoginPageProps {
  searchParams: Promise<{ redirectTo?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const configured = isSupabaseConfigured();

  return (
    <div className="grid min-h-screen grid-cols-1 bg-slate-50 lg:grid-cols-12">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-slate-900 p-10 text-white lg:col-span-5 lg:flex xl:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-brand-600/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 right-0 h-80 w-80 rounded-full bg-brand-500/10 blur-3xl"
        />

        <div className="relative z-10">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-600 text-base font-bold text-white shadow-md">
              MK
            </div>
            <div>
              <p className="text-lg font-bold tracking-wide">MK ERP</p>
              <p className="text-xs text-slate-400">
                منصة إدارة موارد المؤسسات السحابية (Multi-Tenant SaaS)
              </p>
            </div>
          </div>

          <div className="mt-14 space-y-4">
            <p className="inline-flex rounded-full border border-brand-500/30 bg-brand-500/10 px-3 py-1 text-xs font-medium text-brand-200">
              Cloud Multi-Tenant ERP Platform
            </p>
            <h2 className="text-3xl font-bold leading-snug text-white">
              إدارة مؤسسية موحّدة لشركتك وفروعك بعزل كامل وأمان متقدم
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              صُممت MK ERP كمنصة تجارية حديثة تخدم شركات متعددة باستقلالية تامة
              في البيانات والصلاحيات والتقارير.
            </p>
          </div>

          <div className="mt-10 space-y-5">
            {PLATFORM_HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-3.5">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/80 text-brand-400">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-white">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                      {item.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="relative z-10 border-t border-slate-800 pt-5 text-xs text-slate-400">
          © {new Date().getFullYear()} MK ERP — Commercial Multi-Tenant SaaS
          Platform
        </div>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-10 lg:col-span-7">
        <div className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card sm:p-8">
          <LoginForm
            isSupabaseConfigured={configured}
            redirectTo={params.redirectTo ?? "/"}
          />
        </div>
      </div>
    </div>
  );
}
