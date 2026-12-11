"use client";

import { useActionState, useState } from "react";
import { Building2, Check, GitBranch, Rocket, Sparkles } from "lucide-react";
import {
  onboardNewTenantAction,
  type OnboardingActionState,
} from "@/app/actions/onboarding";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import type { SubscriptionPlanRecord } from "@/types";

const INITIAL_STATE: OnboardingActionState = { status: "idle", message: null };

interface OnboardingWizardProps {
  plans: SubscriptionPlanRecord[];
  userEmail?: string;
}

function toSlugCandidate(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function OnboardingWizard({ plans, userEmail }: OnboardingWizardProps) {
  const [state, formAction, isPending] = useActionState(
    onboardNewTenantAction,
    INITIAL_STATE
  );
  const [selectedPlanCode, setSelectedPlanCode] = useState<string>(
    plans.find((p) => p.code === "business")?.code ?? plans[0]?.code ?? "business"
  );
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);

  const handleCompanyNameChange = (value: string) => {
    if (slugTouched) return;
    const candidate = toSlugCandidate(value);
    if (candidate.length >= 3) {
      setSlug(candidate);
    }
  };

  return (
    <form action={formAction} className="space-y-6">
      {state.message ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
        >
          {state.message}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Step 1: Company Info & HQ Branch */}
        <Card className="lg:col-span-7">
          <CardHeader
            title="1. بيانات الشركة والفرع الرئيسي"
            subtitle={
              userEmail
                ? `سيتم تعيينك كمدير عام (Tenant Admin) للشركة بحساب ${userEmail}`
                : "تأسيس بيئة مستقلة ومعزولة بالكامل في MK ERP"
            }
            action={<Building2 className="h-4 w-4 text-brand-600" />}
          />

          <div className="space-y-4 p-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="onboard-company-name"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  اسم الشركة التجاري *
                </label>
                <input
                  id="onboard-company-name"
                  name="company_name"
                  type="text"
                  required
                  minLength={2}
                  onChange={(e) => handleCompanyNameChange(e.target.value)}
                  placeholder="مثال: شركة النيل للتجارة"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="onboard-legal-name"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  الاسم القانوني / السجل التجاري (اختياري)
                </label>
                <input
                  id="onboard-legal-name"
                  name="legal_name"
                  type="text"
                  placeholder="مثال: النيل للتجارة والتوزيع ش.ذ.م.م"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="onboard-slug"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  المعرّف الفريد للشركة (Slug — بالإنجليزية) *
                </label>
                <input
                  id="onboard-slug"
                  name="slug"
                  type="text"
                  required
                  dir="ltr"
                  minLength={3}
                  pattern="[a-zA-Z0-9-]+"
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value);
                  }}
                  placeholder="nile-trading"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-left font-mono text-sm text-slate-900 focus:border-brand-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="onboard-currency"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  العملة الأساسية للنظام *
                </label>
                <select
                  id="onboard-currency"
                  name="currency_code"
                  defaultValue="EGP"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="EGP">جنيه مصري (EGP)</option>
                  <option value="SAR">ريال سعودي (SAR)</option>
                  <option value="AED">درهم إماراتي (AED)</option>
                  <option value="USD">دولار أمريكي (USD)</option>
                  <option value="EUR">يورو (EUR)</option>
                </select>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="mb-3 flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                <GitBranch className="h-4 w-4 text-brand-600" />
                <span>الفرع الرئيسي الافتتاحي (HQ-01)</span>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="onboard-branch-ar"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    اسم الفرع بالعربية
                  </label>
                  <input
                    id="onboard-branch-ar"
                    name="branch_name_ar"
                    type="text"
                    required
                    defaultValue="الفرع الرئيسي"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="onboard-branch-en"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    اسم الفرع بالإنجليزية
                  </label>
                  <input
                    id="onboard-branch-en"
                    name="branch_name_en"
                    type="text"
                    required
                    dir="ltr"
                    defaultValue="Main Branch"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-left text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>
          </div>
        </Card>

        {/* Step 2: Plan Selection */}
        <Card className="lg:col-span-5">
          <CardHeader
            title="2. اختر باقة الاشتراك (فترة تجريبية)"
            subtitle="تبدأ الشركة بفترة تجريبية مجانية وفق حدود الباقة المختارة"
            action={<Sparkles className="h-4 w-4 text-amber-500" />}
          />
          <input type="hidden" name="plan_code" value={selectedPlanCode} />

          <div className="space-y-3 p-5">
            {plans.map((plan) => {
              const isSelected = selectedPlanCode === plan.code;
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => setSelectedPlanCode(plan.code)}
                  className={cn(
                    "w-full rounded-xl border p-4 text-start transition-all",
                    isSelected
                      ? "border-brand-600 bg-brand-50/70 ring-2 ring-brand-600/20 dark:border-brand-500 dark:bg-brand-900/25"
                      : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {plan.name_ar}
                        </span>
                        <Badge variant={isSelected ? "brand" : "slate"}>
                          {plan.trial_days} يوم تجربة
                        </Badge>
                      </div>
                      {plan.description_ar ? (
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          {plan.description_ar}
                        </p>
                      ) : null}
                    </div>
                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                        isSelected
                          ? "border-brand-600 bg-brand-600 text-white"
                          : "border-slate-300 dark:border-slate-600"
                      )}
                    >
                      {isSelected ? <Check className="h-3.5 w-3.5" /> : null}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-3 border-t border-slate-100 pt-2.5 text-[11px] font-medium text-slate-700 dark:border-slate-800 dark:text-slate-300">
                    <span>حتى {plan.max_branches} فروع</span>
                    <span>•</span>
                    <span>حتى {plan.max_users} مستخدم</span>
                    <span>•</span>
                    <span className="font-mono">
                      {Number(plan.monthly_price_egp ?? 0).toFixed(0)} {plan.currency_code ?? "EGP"} / شهر
                      {plan.annual_price_egp
                        ? ` (${Number(plan.annual_price_egp).toFixed(0)} سنويًا)`
                        : ""}
                    </span>
                  </div>
                </button>
              );
            })}

            <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-400">
              بالبدء، تُنشأ شركتك مجانًا طوال الفترة التجريبية الموضحة لكل باقة، دون خصم تلقائي أثناء التجربة، ويمكنك الترقية أو الإلغاء في أي وقت من صفحة الاشتراك والفوترة.
            </p>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="submit"
                name="next_step"
                value="dashboard"
                disabled={isPending}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-3 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-brand-800 disabled:opacity-50"
              >
                <Rocket className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isPending
                    ? "جاري التأسيس..."
                    : "تأسيس الشركة وبدء التجربة"}
                </span>
              </button>
              <button
                type="submit"
                name="next_step"
                value="billing"
                disabled={isPending}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-brand-300 bg-brand-50 px-4 py-3 text-xs font-semibold text-brand-800 transition-colors hover:bg-brand-100 disabled:opacity-50 dark:border-brand-700 dark:bg-brand-950/40 dark:text-brand-200"
              >
                <span>تأسيس والمتابعة للدفع (Sandbox)</span>
              </button>
            </div>
          </div>
        </Card>
      </div>
    </form>
  );
}
