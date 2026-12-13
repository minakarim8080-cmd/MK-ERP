import type { Metadata } from "next";
import { Building2, ExternalLink, Layers3, ShieldCheck } from "lucide-react";
import { LoginForm } from "@/components/auth/LoginForm";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { MsHubLogo } from "@/components/ui/MsHubLogo";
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
    tone: "bg-brand-500/20 text-brand-300 ring-brand-400/30",
  },
  {
    icon: ShieldCheck,
    title: "أمان وعزل صارم بـ PostgreSQL RLS",
    description:
      "تحقق مركزي على الخادم لعضوية الشركة ونطاق الفروع مع سجل تدقيق غير قابل للتعديل.",
    tone: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/25",
  },
  {
    icon: Layers3,
    title: "منظومة ERP متكاملة وبوابات ربط اختيارية",
    description:
      "محاسبة IFRS، مخزون IAS 2، مبيعات وPOS، تصنيع ومشاريع، مع ربط اختياري بالدفع الإلكتروني وواتساب وETA.",
    tone: "bg-amber-500/15 text-amber-300 ring-amber-400/25",
  },
];

interface LoginPageProps {
  searchParams: Promise<{ redirectTo?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const configured = isSupabaseConfigured();

  return (
    <div className="grid min-h-screen grid-cols-1 bg-[#EEF2F9] dark:bg-[#060B16] lg:grid-cols-12">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-b from-[#070E20] via-[#0D1B3E] to-[#071F24] p-10 text-white lg:col-span-5 lg:flex xl:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-brand-600/30 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 right-0 h-80 w-80 rounded-full bg-emerald-500/20 blur-3xl"
        />

        <div className="relative z-10">
          <div className="flex items-center gap-3.5">
            <BrandLogo size="lg" />
            <div>
              <p className="text-xl font-extrabold tracking-wide">MK ERP</p>
              <p className="text-xs text-slate-400">
                منصة إدارة موارد المؤسسات السحابية (Multi-Tenant SaaS)
              </p>
            </div>
          </div>

          <div className="mt-12 space-y-4">
            <span className="inline-flex items-center gap-2 rounded-full border border-brand-400/35 bg-brand-500/15 px-3.5 py-1 text-xs font-semibold text-brand-200">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              MK Signature • Bento FinTech ERP
            </span>
            <h2 className="text-3xl font-extrabold leading-snug text-white">
              إدارة مؤسسية متكاملة لشركتك وفروعك بعزل كامل وتجربة احترافية
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              صُممت MK ERP لتمنح شركاتك استقلالية تامة في البيانات، المحاسبة
              المزدوجة، المخزون، المبيعات، والربط السحابي.
            </p>
          </div>

          <div className="mt-10 space-y-4">
            {PLATFORM_HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3.5 rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-sm"
                >
                  <span
                    className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${item.tone}`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-white">{item.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                      {item.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5 text-xs text-slate-400">
          <div className="flex items-center gap-3">
            <MsHubLogo size="xs" theme="dark" />
            <span>تصميم وتطوير MS.HUB Digital © {new Date().getFullYear()}</span>
          </div>
          <a
            href="https://mshubdigital.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-[11px] text-amber-300 hover:text-white"
            dir="ltr"
          >
            <span>mshubdigital.com</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-10 lg:col-span-7">
        <div className="w-full max-w-md rounded-3xl border border-slate-200/80 bg-white p-6 shadow-elevated dark:border-slate-800 dark:bg-slate-900 sm:p-8">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <BrandLogo size="md" />
            <div>
              <p className="text-base font-extrabold text-slate-900 dark:text-slate-100">MK ERP</p>
              <p className="text-[11px] text-slate-500">Enterprise Cloud SaaS ERP</p>
            </div>
          </div>
          <LoginForm
            isSupabaseConfigured={configured}
            redirectTo={params.redirectTo ?? "/"}
          />
        </div>
      </div>
    </div>
  );
}
