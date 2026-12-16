"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  Building2,
  CheckCircle2,
  FilePlus,
  FileText,
  ImagePlus,
  Plus,
  Printer,
  Save,
  Sparkles,
  Stamp,
  Trash2,
} from "lucide-react";
import {
  savePlatformProviderProfileAction,
  updateSubscriptionContractStatusPlatformAction,
  upsertSubscriptionContractPlatformAction,
} from "@/app/actions/wave10-platform";
import {
  OfficialContractPrintDocument,
  type OfficialContractDocumentProps,
} from "@/components/platform-admin/OfficialContractPrintDocument";
import { MODULE_CATALOG } from "@/components/settings/ModuleEntitlementsManager";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import { compressImageFileToDataUrl } from "@/lib/wave10/logo-upload";
import { cn } from "@/lib/utils";
import type {
  ContractClauseItem,
  ContractModuleScopeItem,
  PlatformProviderProfile,
  PlatformSubscriptionContractRecord,
  PlatformTenantCockpitData,
  PlatformTenantUsageRow,
  SubscriptionContractStatus,
  SubscriptionPlanRecord,
} from "@/types";

const DEFAULT_CONTRACT_CLAUSES: ContractClauseItem[] = [
  {
    id: "c1",
    title_ar: "نطاق الترخيص والاستخدام السحابي",
    body_ar:
      "يمنح الطرف الأول (MS.HUB Digital) للطرف الثاني ترخيص استخدام غير حصري لنظام MK ERP السحابي عبر الإنترنت وفق الباقة والفروع وعدد المستخدمين والموديولات المحددة في جدول النطاق أعلاه.",
  },
  {
    id: "c2",
    title_ar: "أمان البيانات والخصوصية والعزل الكامل",
    body_ar:
      "تظل كافة البيانات والسجلات المحاسبية والتجارية المدخلة ملكية خالصة للطرف الثاني، وتخضع لعزل تام بين الشركات على مستوى قاعدة البيانات (PostgreSQL Row Level Security) ولا يحق للطرف الأول مشاركتها مع أي طرف ثالث.",
  },
  {
    id: "c3",
    title_ar: "التفعيل، التدريب، والدعم الفني (SLA)",
    body_ar:
      "يلتزم الطرف الأول بتسليم البيئة التشغيلية مهيأة بالفروع والموديولات المتفق عليها، وتوفير التحديثات الأمنية الدورية والدعم الفني عبر القنوات الرسمية خلال مواعيد العمل المعتمدة.",
  },
  {
    id: "c4",
    title_ar: "المقابل المالي والتجديد",
    body_ar:
      "يلتزم الطرف الثاني بسداد رسوم التأسيس والاشتراك الدوري في مواعيد الاستحقاق المحددة. وفي حال التأخر بعد انتهاء مهلة السماح يحق للنظام تحويل الحساب لوضع القراءة والتصدير فقط لحين إتمام السداد.",
  },
  {
    id: "c5",
    title_ar: "الملكية الفكرية للتصميم والبرمجيات",
    body_ar:
      "تبقى حقوق الملكية الفكرية للكود المصدري والتصميم الهندسي والعلامة التجارية MK ERP وMS.HUB Digital مملوكة بالكامل للطرف الأول ولا يترتب على هذا العقد نقل ملكية الكود ما لم يُنص كتابيًا على غير ذلك.",
  },
  {
    id: "c6",
    title_ar: "الإضافات والربط الخارجي والتخصيصات",
    body_ar:
      "أي موديولات إضافية مستقبلية أو ربط مع أنظمة خارجية أو بوابات دفع ورسائل يتم احتسابها وتوثيقها بملحق تعاقدي أو تحديث معتمد للباقة.",
  },
];

const CONTRACT_STATUS_META: Record<
  SubscriptionContractStatus,
  { label: string; variant: BadgeVariant }
> = {
  draft: { label: "مسودة", variant: "slate" },
  issued: { label: "صادر للعميل", variant: "brand" },
  signed: { label: "موقّع ومعتمد", variant: "emerald" },
  expired: { label: "منتهي", variant: "amber" },
  cancelled: { label: "ملغى", variant: "rose" },
};

function buildModuleScopeFromCockpit(
  cockpit: PlatformTenantCockpitData | null
): ContractModuleScopeItem[] {
  if (!cockpit) return [];
  const branchMap = new Map(
    cockpit.branches.map((b) => [b.id, b.name_ar ?? b.name])
  );
  return MODULE_CATALOG.filter((item) => {
    const ent = cockpit.entitlements.find((e) => e.module_key === item.key);
    return ent ? ent.is_enabled : true;
  }).map((item) => {
    const ent = cockpit.entitlements.find((e) => e.module_key === item.key);
    const rawIds = ent?.config?.allowed_branch_ids;
    const ids = Array.isArray(rawIds) ? rawIds.map(String) : [];
    const branchNames = ids
      .map((id) => branchMap.get(id))
      .filter((n): n is string => Boolean(n));
    return {
      module_key: item.key,
      title_ar: item.titleAr,
      branch_names: branchNames,
      all_branches: branchNames.length === 0,
    };
  });
}

export function PlatformContractsStudio({
  initialTab = "designer",
  provider: initialProvider,
  tenants,
  plans,
  contracts,
  selectedCockpit,
  initialContractId,
}: {
  initialTab?: "designer" | "contracts" | "provider";
  provider: PlatformProviderProfile;
  tenants: PlatformTenantUsageRow[];
  plans: SubscriptionPlanRecord[];
  contracts: PlatformSubscriptionContractRecord[];
  selectedCockpit: PlatformTenantCockpitData | null;
  initialContractId?: string;
}) {
  const router = useRouter();
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<"designer" | "contracts" | "provider">(initialTab);

  // Provider Profile State (Tab 3)
  const [provider, setProvider] = useState<PlatformProviderProfile>(initialProvider);
  const [provCompanyAr, setProvCompanyAr] = useState(initialProvider.company_name_ar);
  const [provCompanyEn, setProvCompanyEn] = useState(initialProvider.company_name_en);
  const [provTagline, setProvTagline] = useState(initialProvider.tagline_ar);
  const [provWebsite, setProvWebsite] = useState(initialProvider.website_url);
  const [provDesignerName, setProvDesignerName] = useState(initialProvider.designer_name_ar);
  const [provDesignerTitle, setProvDesignerTitle] = useState(initialProvider.designer_title_ar);
  const [provEmail, setProvEmail] = useState(initialProvider.support_email);
  const [provPhone, setProvPhone] = useState(initialProvider.support_phone ?? "");
  const [provAddress, setProvAddress] = useState(initialProvider.address_ar);
  const [provTax, setProvTax] = useState(initialProvider.tax_registration_number ?? "");
  const [provCr, setProvCr] = useState(initialProvider.commercial_register ?? "");
  const [provLogoUrl, setProvLogoUrl] = useState(initialProvider.logo_url ?? "");
  const [provStampLabel, setProvStampLabel] = useState(initialProvider.stamp_label_ar);
  const [provBank, setProvBank] = useState(initialProvider.bank_payment_details ?? "");
  const [provAbout, setProvAbout] = useState(initialProvider.about_summary_ar);

  const matchedInitialContract = useMemo(
    () =>
      (initialContractId ? contracts.find((c) => c.id === initialContractId) : null) ??
      null,
    [contracts, initialContractId]
  );

  // Contract Designer State (Tab 1)
  const activeTenantId =
    matchedInitialContract?.tenant_id ??
    selectedCockpit?.tenant.id ??
    tenants[0]?.tenant_id ??
    "";

  const matchedPlan =
    plans.find(
      (p) =>
        p.id === (matchedInitialContract?.plan_id ?? selectedCockpit?.tenant.plan_id)
    ) ?? plans[0];

  const today = new Date().toISOString().slice(0, 10);
  const nextYear = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const [contractId, setContractId] = useState<string | null>(
    matchedInitialContract?.id ?? null
  );
  const [contractNumber, setContractNumber] = useState(
    matchedInitialContract?.contract_number ?? ""
  );
  const [verificationCode, setVerificationCode] = useState(
    matchedInitialContract?.verification_code ?? "MSHUB-OFFICIAL"
  );
  const [contractStatus, setContractStatus] = useState<SubscriptionContractStatus>(
    matchedInitialContract?.status ?? "draft"
  );
  const [titleAr, setTitleAr] = useState(
    matchedInitialContract?.title_ar ??
      "عقد ترخيص واشتراك وتوريد نظام MK ERP السحابي"
  );
  const [issueDate, setIssueDate] = useState(
    matchedInitialContract?.issue_date ?? today
  );
  const [startDate, setStartDate] = useState(
    matchedInitialContract?.start_date ?? today
  );
  const [endDate, setEndDate] = useState(matchedInitialContract?.end_date ?? nextYear);
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">(
    matchedInitialContract?.billing_cycle ??
      selectedCockpit?.tenant.billing_cycle ??
      "annual"
  );
  const [currencyCode, setCurrencyCode] = useState(
    matchedInitialContract?.currency_code ??
      selectedCockpit?.tenant.currency_code ??
      "EGP"
  );

  const defaultRecurring =
    matchedInitialContract?.recurring_amount ??
    selectedCockpit?.tenant.locked_price_egp ??
    (matchedPlan
      ? billingCycle === "annual"
        ? (matchedPlan.annual_price_egp ?? matchedPlan.monthly_price_egp * 10)
        : matchedPlan.monthly_price_egp
      : 0);

  const [setupFee, setSetupFee] = useState<number>(
    matchedInitialContract?.setup_fee ?? Number(matchedPlan?.setup_fee_egp ?? 0)
  );
  const [recurringAmount, setRecurringAmount] = useState<number>(
    Number(defaultRecurring ?? 0)
  );
  const [discountAmount, setDiscountAmount] = useState<number>(
    matchedInitialContract?.discount_amount ?? 0
  );
  const [taxRatePercent, setTaxRatePercent] = useState<number>(
    Math.round((matchedInitialContract?.tax_rate ?? 0.14) * 100)
  );

  // Client snapshot editable fields
  const defaultLe =
    selectedCockpit?.legal_entities.find((l) => l.is_default) ??
    selectedCockpit?.legal_entities[0];
  const [clientName, setClientName] = useState(
    String(matchedInitialContract?.client_snapshot?.name ?? "") ||
      selectedCockpit?.tenant.name ||
      ""
  );
  const [clientLegalName, setClientLegalName] = useState(
    String(matchedInitialContract?.client_snapshot?.legal_name ?? "") ||
      selectedCockpit?.tenant.legal_name ||
      defaultLe?.legal_name_ar ||
      selectedCockpit?.tenant.name ||
      ""
  );
  const [clientLogoUrl, setClientLogoUrl] = useState(
    String(matchedInitialContract?.client_snapshot?.logo_url ?? "") ||
      selectedCockpit?.tenant.settings?.logo_url ||
      ""
  );
  const [clientTax, setClientTax] = useState(
    String(matchedInitialContract?.client_snapshot?.tax_registration_number ?? "") ||
      selectedCockpit?.tenant.settings?.tax_registration_number ||
      defaultLe?.tax_registration_number ||
      ""
  );
  const [clientCr, setClientCr] = useState(
    String(matchedInitialContract?.client_snapshot?.commercial_register ?? "") ||
      selectedCockpit?.tenant.settings?.commercial_register ||
      defaultLe?.commercial_register ||
      ""
  );
  const [clientAddress, setClientAddress] = useState(
    String(matchedInitialContract?.client_snapshot?.address ?? "") ||
      selectedCockpit?.tenant.settings?.company_address ||
      ""
  );
  const [clientEmail, setClientEmail] = useState(
    String(matchedInitialContract?.client_snapshot?.email ?? "") ||
      selectedCockpit?.tenant.billing_email ||
      ""
  );
  const [clientPhone, setClientPhone] = useState(
    String(matchedInitialContract?.client_snapshot?.phone ?? "") ||
      selectedCockpit?.tenant.billing_phone ||
      ""
  );
  const [clientRepName, setClientRepName] = useState(
    matchedInitialContract?.client_signatory_name ||
      selectedCockpit?.tenant.settings?.representative_name ||
      ""
  );
  const [clientRepTitle, setClientRepTitle] = useState(
    matchedInitialContract?.client_signatory_title ||
      selectedCockpit?.tenant.settings?.representative_title ||
      "المدير العام / المفوض بالتوقيع"
  );

  const [providerRepName, setProviderRepName] = useState(
    matchedInitialContract?.provider_signatory_name || initialProvider.designer_name_ar
  );
  const [providerRepTitle, setProviderRepTitle] = useState(
    matchedInitialContract?.provider_signatory_title || initialProvider.designer_title_ar
  );

  const [clauses, setClauses] = useState<ContractClauseItem[]>(
    matchedInitialContract?.clauses && matchedInitialContract.clauses.length > 0
      ? matchedInitialContract.clauses
      : DEFAULT_CONTRACT_CLAUSES
  );
  const [specialTerms, setSpecialTerms] = useState(
    matchedInitialContract?.special_terms ?? ""
  );

  const computedTaxRate = Math.max(0, taxRatePercent) / 100;
  const netSubtotal = Math.max(0, setupFee + recurringAmount - discountAmount);
  const taxAmount = Math.round(netSubtotal * computedTaxRate * 100) / 100;
  const totalAmount = Math.round((netSubtotal + taxAmount) * 100) / 100;

  const scopeSnapshot = useMemo(() => {
    if (matchedInitialContract?.scope_snapshot?.modules?.length) {
      return matchedInitialContract.scope_snapshot;
    }
    return {
      plan_name_ar:
        selectedCockpit?.tenant.plan?.name_ar ?? matchedPlan?.name_ar ?? "مخصصة",
      max_branches: selectedCockpit?.tenant.max_branches ?? matchedPlan?.max_branches ?? 1,
      max_users: selectedCockpit?.tenant.max_users ?? matchedPlan?.max_users ?? 5,
      branches: (selectedCockpit?.branches ?? []).map((b) => ({
        code: b.code,
        name_ar: b.name_ar ?? b.name,
        location: b.location,
      })),
      modules: buildModuleScopeFromCockpit(selectedCockpit),
    };
  }, [matchedInitialContract, selectedCockpit, matchedPlan]);

  const docProps: OfficialContractDocumentProps = {
    contractNumber: contractNumber || "MSHUB-CTR-NEW",
    verificationCode,
    status: contractStatus,
    titleAr,
    issueDate,
    startDate,
    endDate: endDate || null,
    billingCycle,
    currencyCode,
    setupFee,
    recurringAmount,
    discountAmount,
    taxRate: computedTaxRate,
    taxAmount,
    totalAmount,
    provider: {
      company_name_ar: provCompanyAr,
      company_name_en: provCompanyEn,
      website_url: provWebsite,
      designer_name_ar: provDesignerName,
      designer_title_ar: provDesignerTitle,
      support_email: provEmail,
      support_phone: provPhone,
      address_ar: provAddress,
      tax_registration_number: provTax || null,
      commercial_register: provCr || null,
      logo_url: provLogoUrl || null,
      stamp_label_ar: provStampLabel,
      bank_payment_details: provBank || null,
    },
    client: {
      name: clientName || selectedCockpit?.tenant.name || "الشركة المشتركة",
      legal_name: clientLegalName || clientName || "الشركة المشتركة",
      logo_url: clientLogoUrl || null,
      tax_registration_number: clientTax || null,
      commercial_register: clientCr || null,
      address: clientAddress || null,
      email: clientEmail || null,
      phone: clientPhone || null,
      representative_name: clientRepName || null,
      representative_title: clientRepTitle || null,
    },
    scope: scopeSnapshot,
    clauses,
    specialTerms,
    providerSignatoryName: providerRepName,
    providerSignatoryTitle: providerRepTitle,
    clientSignatoryName: clientRepName,
    clientSignatoryTitle: clientRepTitle,
  };

  const handleSaveContract = (nextStatus: SubscriptionContractStatus) => {
    if (!activeTenantId) {
      pushToast({
        title: "اختر الشركة أولاً",
        description: "يرجى تحديد الشركة المشتركة لحفظ العقد.",
        variant: "error",
      });
      return;
    }

    startTransition(async () => {
      const res = await upsertSubscriptionContractPlatformAction({
        id: contractId,
        contract_number: contractNumber,
        tenant_id: activeTenantId,
        plan_id: selectedCockpit?.tenant.plan_id ?? matchedPlan?.id ?? null,
        status: nextStatus,
        title_ar: titleAr,
        issue_date: issueDate,
        start_date: startDate,
        end_date: endDate || null,
        billing_cycle: billingCycle,
        currency_code: currencyCode,
        setup_fee: setupFee,
        recurring_amount: recurringAmount,
        discount_amount: discountAmount,
        tax_rate: computedTaxRate,
        tax_amount: taxAmount,
        total_amount: totalAmount,
        provider_snapshot: docProps.provider,
        client_snapshot: docProps.client,
        scope_snapshot: scopeSnapshot,
        clauses,
        special_terms: specialTerms || null,
        provider_signatory_name: providerRepName,
        provider_signatory_title: providerRepTitle,
        client_signatory_name: clientRepName,
        client_signatory_title: clientRepTitle,
      });

      if (res.status === "success" && res.data) {
        setContractId(res.data.id);
        setContractNumber(res.data.contract_number);
        setVerificationCode(res.data.verification_code);
        setContractStatus(res.data.status);
        pushToast({ title: "تم حفظ العقد الرسمي", description: res.message, variant: "success" });
        router.refresh();
      } else {
        pushToast({ title: "تعذّر حفظ العقد", description: res.message, variant: "error" });
      }
    });
  };

  const handleSaveProvider = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await savePlatformProviderProfileAction({
        company_name_ar: provCompanyAr,
        company_name_en: provCompanyEn,
        tagline_ar: provTagline,
        website_url: provWebsite,
        designer_name_ar: provDesignerName,
        designer_title_ar: provDesignerTitle,
        support_email: provEmail,
        support_phone: provPhone.trim() || null,
        address_ar: provAddress,
        tax_registration_number: provTax || null,
        commercial_register: provCr || null,
        logo_url: provLogoUrl || null,
        stamp_label_ar: provStampLabel,
        bank_payment_details: provBank || null,
        about_summary_ar: provAbout,
      });

      if (res.status === "success" && res.data) {
        setProvider(res.data);
        pushToast({ title: "تم حفظ هوية المصمم", description: res.message, variant: "success" });
        router.refresh();
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* Studio Tabs */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab("designer")}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors",
              tab === "designer"
                ? "bg-indigo-700 text-white"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300"
            )}
          >
            <FilePlus className="h-4 w-4" />
            <span>مصمم العقد الرسمي (A4 PDF)</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("contracts")}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors",
              tab === "contracts"
                ? "bg-indigo-700 text-white"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300"
            )}
          >
            <FileText className="h-4 w-4" />
            <span>سجل العقود المحفوظة ({contracts.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("provider")}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors",
              tab === "provider"
                ? "bg-indigo-700 text-white"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300"
            )}
          >
            <Stamp className="h-4 w-4" />
            <span>هوية المصمم والشركة ({provider.company_name_en})</span>
          </button>
        </div>

        {tab === "designer" ? (
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#F06A4E] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#e1593c]"
          >
            <Printer className="h-4 w-4" />
            <span>طباعة / تصدير PDF رسمي A4</span>
          </button>
        ) : null}
      </div>

      {/* TAB 1: DESIGNER & LIVE A4 PREVIEW */}
      {tab === "designer" ? (
        <div className="space-y-6">
          {/* Controls (hidden when printing) */}
          <Card className="no-print border-indigo-200 dark:border-indigo-900">
            <CardHeader
              title="إعداد وتخصيص بنود العقد الرسمي"
              subtitle="اختر الشركة المشتركة لجلب بياناتها الضريبية وشعارها وفروعها وموديولاتها تلقائيًا، ثم خصص البنود والقيم"
              action={<Sparkles className="h-4 w-4 text-indigo-600" />}
            />

            <div className="space-y-5 p-5">
              {/* Company Switcher & Contract Identity */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold">الشركة المشتركة (الطرف الثاني)</label>
                  <select
                    value={activeTenantId}
                    onChange={(e) => {
                      const nextTenantId = e.target.value;
                      router.push(`/platform/contracts?tenant=${nextTenantId}`);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    {tenants.map((t) => (
                      <option key={t.tenant_id} value={t.tenant_id}>
                        {t.name} ({t.slug})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs font-semibold">عنوان العقد الرسمي</label>
                  <input
                    type="text"
                    value={titleAr}
                    onChange={(e) => setTitleAr(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">رقم العقد التسلسلي (تلقائي إذا تُرك فارغًا)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={contractNumber}
                    onChange={(e) => setContractNumber(e.target.value)}
                    placeholder="MSHUB-CTR-2026-0001"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              {/* Client Tax & Signatory + Financials */}
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50 md:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">الاسم القانوني للعميل</label>
                  <input
                    type="text"
                    value={clientLegalName}
                    onChange={(e) => setClientLegalName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">الرقم الضريبي للعميل</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={clientTax}
                    onChange={(e) => setClientTax(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">السجل التجاري للعميل</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={clientCr}
                    onChange={(e) => setClientCr(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">شعار العميل بالعقد</label>
                  <label className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-700">
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>{clientLogoUrl ? "تغيير الشعار" : "رفع شعار العميل"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const dataUrl = await compressImageFileToDataUrl(file, 320);
                        setClientLogoUrl(dataUrl);
                      }}
                    />
                  </label>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold">تاريخ البداية</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">تاريخ الانتهاء</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">دورة الفوترة والعملة</label>
                  <div className="flex gap-2">
                    <select
                      value={billingCycle}
                      onChange={(e) =>
                        setBillingCycle(e.target.value as "monthly" | "annual")
                      }
                      className="w-2/3 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="annual">سنوي</option>
                      <option value="monthly">شهري</option>
                    </select>
                    <input
                      type="text"
                      dir="ltr"
                      value={currencyCode}
                      onChange={(e) => setCurrencyCode(e.target.value)}
                      className="w-1/3 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">المفوض بالتوقيع (العميل)</label>
                  <input
                    type="text"
                    value={clientRepName}
                    onChange={(e) => setClientRepName(e.target.value)}
                    placeholder="اسم المفوض عن الشركة"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold">رسوم التأسيس والإعداد</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={setupFee}
                    onChange={(e) => setSetupFee(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">قيمة الاشتراك الدوري</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={recurringAmount}
                    onChange={(e) => setRecurringAmount(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">خصم تعاقدي</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold">ضريبة القيمة المضافة %</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={taxRatePercent}
                    onChange={(e) => setTaxRatePercent(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              {/* Editable Legal Clauses */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                    البنود التعاقدية ({clauses.length}) — قابلة للتعديل والإضافة
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setClauses((prev) => [
                        ...prev,
                        {
                          id: `c-${Date.now()}`,
                          title_ar: "بند إضافي مخصص",
                          body_ar: "اكتب نص الالتزام التعاقدي هنا...",
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>إضافة بند</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {clauses.map((cl, idx) => (
                    <div
                      key={cl.id}
                      className="space-y-1.5 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-slate-400">
                          {idx + 1}.
                        </span>
                        <input
                          type="text"
                          value={cl.title_ar}
                          onChange={(e) => {
                            const val = e.target.value;
                            setClauses((prev) =>
                              prev.map((x) =>
                                x.id === cl.id ? { ...x, title_ar: val } : x
                              )
                            );
                          }}
                          className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setClauses((prev) => prev.filter((x) => x.id !== cl.id))
                          }
                          aria-label="حذف البند"
                          className="rounded p-1 text-rose-500 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={cl.body_ar}
                        onChange={(e) => {
                          const val = e.target.value;
                          setClauses((prev) =>
                            prev.map((x) => (x.id === cl.id ? { ...x, body_ar: val } : x))
                          );
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  ))}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold">شروط أو اتفاقات خاصة إضافية</label>
                  <textarea
                    rows={2}
                    value={specialTerms}
                    onChange={(e) => setSpecialTerms(e.target.value)}
                    placeholder="مثال: يشمل العقد تدريب عدد 10 موظفين أونلاين وتهيئة الفاتورة الإلكترونية المصرية..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="text-xs text-slate-500">
                  الإجمالي النهائي:{" "}
                  <strong className="font-mono text-sm text-indigo-700">
                    {formatMoney(totalAmount, currencyCode)}
                  </strong>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSaveContract("draft")}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <Save className="h-4 w-4" />
                    <span>حفظ كمسودة</span>
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSaveContract("issued")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800"
                  >
                    <FileText className="h-4 w-4" />
                    <span>إصدار رسمي (يظهر للعميل)</span>
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSaveContract("signed")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>اعتماد كموقّع</span>
                  </button>
                </div>
              </div>
            </div>
          </Card>

          {/* Live A4 Official Contract Document Preview */}
          <OfficialContractPrintDocument doc={docProps} />
        </div>
      ) : null}

      {/* TAB 2: SAVED CONTRACTS ARCHIVE */}
      {tab === "contracts" ? (
        <Card>
          <CardHeader
            title="سجل العقود الرسمية المحفوظة"
            subtitle="جميع عقود الترخيص والاشتراك الصادرة بين MS.HUB Digital والشركات المشتركة"
            action={<Badge variant="brand">{contracts.length} عقد</Badge>}
          />
          <div className="divide-y divide-slate-100 p-5 dark:divide-slate-800">
            {contracts.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500">
                لا توجد عقود محفوظة بعد. انتقل إلى مصمم العقد لإنشاء أول عقد رسمي.
              </p>
            ) : (
              contracts.map((c) => {
                const st = CONTRACT_STATUS_META[c.status] ?? {
                  label: c.status,
                  variant: "slate" as BadgeVariant,
                };
                return (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-4 py-3.5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-extrabold text-indigo-700">
                          {c.contract_number}
                        </span>
                        <Badge variant={st.variant}>{st.label}</Badge>
                        {c.tenant_name ? (
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                            {c.tenant_name}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        {c.title_ar} • من {c.start_date} إلى {c.end_date ?? "مفتوح"} •{" "}
                        <strong className="font-mono">
                          {formatMoney(c.total_amount, c.currency_code)}
                        </strong>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={c.status}
                        disabled={isPending}
                        onChange={(e) => {
                          const next = e.target.value as SubscriptionContractStatus;
                          startTransition(async () => {
                            const res = await updateSubscriptionContractStatusPlatformAction(
                              c.id,
                              next
                            );
                            if (res.status === "success") {
                              pushToast({
                                title: "تم تحديث الحالة",
                                description: res.message,
                                variant: "success",
                              });
                              router.refresh();
                            } else {
                              pushToast({
                                title: "خطأ",
                                description: res.message,
                                variant: "error",
                              });
                            }
                          });
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value="draft">مسودة</option>
                        <option value="issued">صادر للعميل</option>
                        <option value="signed">موقّع ومعتمد</option>
                        <option value="expired">منتهي</option>
                        <option value="cancelled">ملغى</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => {
                          router.push(
                            `/platform/contracts?tenant=${c.tenant_id}&contract=${c.id}`
                          );
                          setTab("designer");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>فتح / طباعة</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>
      ) : null}

      {/* TAB 3: PROVIDER / DESIGNER IDENTITY SETTINGS (MS.HUB Digital) */}
      {tab === "provider" ? (
        <Card>
          <CardHeader
            title="بيانات المصمم والشركة المالكة والمطوّرة (MS.HUB Digital)"
            subtitle="تظهر هذه البيانات تلقائيًا في صفحة (من نحن) وفي خانة الطرف الأول والمصمم بجميع العقود الرسمية"
            action={<Building2 className="h-4 w-4 text-indigo-600" />}
          />
          <form onSubmit={handleSaveProvider} className="space-y-4 p-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">اسم الشركة المطوّرة (عربي)</label>
                <input
                  type="text"
                  required
                  value={provCompanyAr}
                  onChange={(e) => setProvCompanyAr(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">اسم الشركة (إنجليزي)</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={provCompanyEn}
                  onChange={(e) => setProvCompanyEn(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">الموقع الإلكتروني الرسمي</label>
                <input
                  type="url"
                  required
                  dir="ltr"
                  value={provWebsite}
                  onChange={(e) => setProvWebsite(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">اسم المصمم ومهندس النظام *</label>
                <input
                  type="text"
                  required
                  value={provDesignerName}
                  onChange={(e) => {
                    setProvDesignerName(e.target.value);
                    setProviderRepName(e.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">المسمى الوظيفي للمصمم</label>
                <input
                  type="text"
                  value={provDesignerTitle}
                  onChange={(e) => {
                    setProvDesignerTitle(e.target.value);
                    setProviderRepTitle(e.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">نص الختم الرسمي بالعقود</label>
                <input
                  type="text"
                  value={provStampLabel}
                  onChange={(e) => setProvStampLabel(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">البريد الإلكتروني</label>
                <input
                  type="email"
                  dir="ltr"
                  value={provEmail}
                  onChange={(e) => setProvEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">الهاتف الرسمي</label>
                <input
                  type="text"
                  dir="ltr"
                  value={provPhone}
                  onChange={(e) => setProvPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">العنوان الرسمي</label>
                <input
                  type="text"
                  value={provAddress}
                  onChange={(e) => setProvAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">التسجيل الضريبي (إن وجد)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={provTax}
                  onChange={(e) => setProvTax(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">السجل التجاري (إن وجد)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={provCr}
                  onChange={(e) => setProvCr(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">تخصيص شعار إضافي (اختياري — الافتراضي شعار MS.HUB)</label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-indigo-300 bg-indigo-50/60 px-3 py-2 text-xs font-semibold text-indigo-700">
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>{provLogoUrl ? "تغيير الشعار" : "استخدام الافتراضي أو رفع"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const dataUrl = await compressImageFileToDataUrl(file, 320);
                        setProvLogoUrl(dataUrl);
                      }}
                    />
                  </label>
                  {provLogoUrl ? (
                    <button
                      type="button"
                      onClick={() => setProvLogoUrl("")}
                      className="rounded-lg border border-slate-200 px-2.5 py-2 text-[11px]"
                    >
                      الافتراضي
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">العبارة التعريفية (Tagline)</label>
              <input
                type="text"
                value={provTagline}
                onChange={(e) => setProvTagline(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">نبذة (من نحن) لصفحة التعريف الرسمية</label>
              <textarea
                rows={3}
                value={provAbout}
                onChange={(e) => setProvAbout(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">بيانات السداد والتحويل البنكي / InstaPay (تظهر أسفل جدول العقد)</label>
              <input
                type="text"
                value={provBank}
                onChange={(e) => setProvBank(e.target.value)}
                placeholder="مثال: حساب بنك CIB رقم .... أو إنستاباي: mshub@instapay"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="flex justify-end border-t border-slate-200 pt-4 dark:border-slate-800">
              <button
                type="submit"
                disabled={isPending}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-6 py-2.5 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>{isPending ? "جارٍ الحفظ..." : "حفظ بيانات المصمم والشركة"}</span>
              </button>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
