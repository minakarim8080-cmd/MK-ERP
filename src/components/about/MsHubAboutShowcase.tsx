import Link from "next/link";
import {
  ArrowUpLeft,
  Bot,
  Building2,
  CheckCircle2,
  Globe,
  Layers3,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { MsHubLogo } from "@/components/ui/MsHubLogo";
import type { PlatformProviderProfile } from "@/types";

const PILLAR_ICONS = [Building2, Bot, Layers3, TrendingUp];

export function MsHubAboutShowcase({
  profile,
  isPlatformAdmin,
}: {
  profile: PlatformProviderProfile;
  isPlatformAdmin: boolean;
}) {
  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="relative overflow-hidden rounded-[28px] border border-white/90 bg-gradient-to-br from-[#070E20] via-[#0D1B3E] to-[#112A5C] p-6 text-white shadow-elevated sm:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[#F06A4E]/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 right-10 h-72 w-72 rounded-full bg-[#185ADB]/30 blur-3xl"
        />

        <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-3xl space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 py-1 text-xs font-semibold text-amber-200 backdrop-blur-sm">
              <Sparkles className="h-3.5 w-3.5 text-[#F06A4E]" />
              <span>الشركة المصممة والمطوّرة لمنظومة MK ERP السحابية</span>
            </div>

            <div className="pt-1">
              <MsHubLogo
                size="xl"
                theme="dark"
                customLogoUrl={profile.logo_url}
                subtitle="Digital Transformation • ERP Architecture • AI & Financial Systems"
              />
            </div>

            <h1 className="text-2xl font-extrabold leading-snug text-white sm:text-3xl">
              {profile.company_name_ar}
            </h1>
            <p className="text-sm leading-relaxed text-slate-200 sm:text-base">
              {profile.tagline_ar}
            </p>
            <p className="text-xs leading-relaxed text-slate-300 sm:text-sm">
              {profile.about_summary_ar}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href={profile.website_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-[#F06A4E] px-5 py-2.5 text-xs font-bold text-white shadow-lg shadow-[#F06A4E]/30 transition-transform hover:-translate-y-0.5 hover:bg-[#e1593c]"
              >
                <Globe className="h-4 w-4" />
                <span>زيارة الموقع الرسمي: mshubdigital.com</span>
                <ArrowUpLeft className="h-4 w-4" />
              </a>

              {profile.support_email ? (
                <a
                  href={`mailto:${profile.support_email}`}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/20"
                >
                  <Mail className="h-4 w-4" />
                  <span>{profile.support_email}</span>
                </a>
              ) : null}

              {isPlatformAdmin ? (
                <Link
                  href="/platform/contracts?tab=provider"
                  className="inline-flex items-center gap-2 rounded-xl border border-indigo-300/40 bg-indigo-500/25 px-4 py-2.5 text-xs font-semibold text-indigo-100 transition-colors hover:bg-indigo-500/40"
                >
                  <span>تعديل بيانات المصمم والشعار والختم</span>
                  <ArrowUpLeft className="h-3.5 w-3.5" />
                </Link>
              ) : null}
            </div>
          </div>

          {/* Designer & Official Contact Card */}
          <div className="w-full max-w-sm shrink-0 rounded-2xl border border-white/15 bg-white/10 p-5 backdrop-blur-md">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-200">
              بيانات المصمم والمهندس المعتمد
            </p>
            <p className="mt-2 text-base font-extrabold text-white">
              {profile.designer_name_ar}
            </p>
            <p className="mt-0.5 text-xs text-slate-300">
              {profile.designer_title_ar}
            </p>

            <div className="mt-4 space-y-2.5 border-t border-white/15 pt-4 text-xs text-slate-200">
              <div className="flex items-center gap-2.5">
                <Globe className="h-4 w-4 shrink-0 text-[#F06A4E]" />
                <a
                  href={profile.website_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono underline hover:text-white"
                  dir="ltr"
                >
                  {profile.website_url}
                </a>
              </div>
              {profile.support_email ? (
                <div className="flex items-center gap-2.5">
                  <Mail className="h-4 w-4 shrink-0 text-sky-300" />
                  <span className="font-mono" dir="ltr">
                    {profile.support_email}
                  </span>
                </div>
              ) : null}
              {profile.support_phone ? (
                <div className="flex items-center gap-2.5">
                  <Phone className="h-4 w-4 shrink-0 text-emerald-300" />
                  <span className="font-mono" dir="ltr">
                    {profile.support_phone}
                  </span>
                </div>
              ) : null}
              <div className="flex items-center gap-2.5">
                <MapPin className="h-4 w-4 shrink-0 text-amber-300" />
                <span>{profile.address_ar}</span>
              </div>
              {profile.tax_registration_number || profile.commercial_register ? (
                <div className="rounded-xl bg-black/25 px-3 py-2 text-[11px] text-slate-300">
                  {profile.tax_registration_number ? (
                    <p>التسجيل الضريبي: {profile.tax_registration_number}</p>
                  ) : null}
                  {profile.commercial_register ? (
                    <p>السجل التجاري: {profile.commercial_register}</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* 4 Core Pillars */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {profile.services_json.map((svc, idx) => {
          const Icon = PILLAR_ICONS[idx % PILLAR_ICONS.length];
          return (
            <Card key={svc.id} className="p-5 transition-all hover:-translate-y-0.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#185ADB]/15 to-[#F06A4E]/15 text-[#163A9E] ring-1 ring-[#185ADB]/20 dark:text-brand-300">
                <Icon className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-sm font-extrabold text-slate-900 dark:text-slate-100">
                {svc.title_ar}
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {svc.description_ar}
              </p>
            </Card>
          );
        })}
      </div>

      {/* Why MK ERP + Official Website Verification */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader
            title="لماذا منظومة MK ERP من تصميم MS.HUB Digital؟"
            subtitle="هندسة برمجية ومحاسبية متكاملة تجمع قوة Odoo وZoho مع مرونة التخصيص للشركات العربية"
            action={<Badge variant="brand">Enterprise Architecture</Badge>}
          />
          <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
            {[
              "عزل صارم للشركات والفروع عبر PostgreSQL RLS ومفاتيح مركبة",
              "محرك محاسبة مزدوجة مطابق لمعايير IFRS / IAS 1 / IAS 2 / IAS 16",
              "تخصيص كامل للموديولات على مستوى الشركة وعلى مستوى كل فرع",
              "تتبع المناديب الميدانيين GPS، استوديو BI، وتنبيهات ذكية فورية",
              "بوابة التوقيع الإلكتروني وعقود الاشتراك الرسمية المصممة للطباعة A4",
              "جاهزية التكامل مع الفاتورة الإلكترونية المصرية (ETA) وبوابات الدفع",
            ].map((point) => (
              <div
                key={point}
                className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span className="leading-relaxed">{point}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="flex flex-col justify-between lg:col-span-5">
          <div>
            <CardHeader
              title="الاعتماد الرسمي والتواصل المباشر"
              subtitle="بوابة MS.HUB Digital الرسمية للدعم والتعاقدات وتطوير الموديولات الخاصة"
              action={<ShieldCheck className="h-4 w-4 text-emerald-600" />}
            />
            <div className="space-y-3 p-5 text-xs text-slate-600 dark:text-slate-400">
              <p className="leading-relaxed">
                للتعاقدات المؤسسية الجديدة، ترقية الباقات، طلب تخصيصات برمجية أو ربط
                أنظمة خارجية (ERP Integrations / API / AI Agents)، يمكنكم زيارة موقعنا
                الرسمي أو التواصل مع فريق الهندسة مباشرة.
              </p>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
                <p className="font-bold text-slate-900 dark:text-slate-100">
                  {profile.stamp_label_ar}
                </p>
                <p className="mt-1 font-mono text-[11px] text-brand-700 dark:text-brand-300" dir="ltr">
                  {profile.website_url}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-4 dark:border-slate-800">
            <a
              href={profile.website_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-700 px-4 py-2 text-xs font-bold text-white hover:bg-brand-800"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>mshubdigital.com</span>
            </a>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <span>العودة للوحة التحكم</span>
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
