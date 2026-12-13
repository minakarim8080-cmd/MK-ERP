"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import {
  Building2,
  CheckCircle2,
  Copy,
  FileText,
  ImagePlus,
  Plus,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import {
  manageTenantSubscriptionAction,
  type PlatformActionState,
} from "@/app/actions/platform-admin";
import { provisionCompleteTenantAction } from "@/app/actions/wave10-platform";
import { MODULE_CATALOG } from "@/components/settings/ModuleEntitlementsManager";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { compressImageFileToDataUrl } from "@/lib/wave10/logo-upload";
import type {
  PlatformTenantUsageRow,
  SubscriptionPlanRecord,
  SubscriptionStatus,
} from "@/types";

const INITIAL_STATE: PlatformActionState = { status: "idle", message: null };

interface TenantsManagerProps {
  tenants: PlatformTenantUsageRow[];
  plans: SubscriptionPlanRecord[];
}

const SUBSCRIPTION_META: Record<
  SubscriptionStatus,
  { label: string; variant: BadgeVariant }
> = {
  trial: { label: "تجريبي", variant: "amber" },
  active: { label: "نشط", variant: "emerald" },
  past_due: { label: "متأخر السداد", variant: "rose" },
  grace_period: { label: "مهلة سماح", variant: "amber" },
  suspended: { label: "موقوف", variant: "rose" },
  canceled: { label: "ملغى", variant: "rose" },
  archived: { label: "مؤرشف", variant: "slate" },
};

function QuotaMeter({ used, max }: { used: number; max: number }) {
  const pct = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
  const barColor =
    pct >= 90 ? "bg-rose-500" : pct >= 70 ? "bg-amber-500" : "bg-brand-600";

  return (
    <div className="min-w-[84px]">
      <div className="flex items-center justify-between text-[11px] tabular-nums">
        <span className="font-bold text-slate-900 dark:text-slate-100">
          {used} / {max}
        </span>
        <span className="text-slate-400">{pct}%</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function TenantsManager({ tenants, plans }: TenantsManagerProps) {
  const router = useRouter();
  const { pushToast } = useUiPreferences();
  const [isProvisioning, startProvision] = useTransition();
  const [manageState, manageAction, isManaging] = useActionState(
    manageTenantSubscriptionAction,
    INITIAL_STATE
  );

  const [editingTenant, setEditingTenant] =
    useState<PlatformTenantUsageRow | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [selectedMaxBranches, setSelectedMaxBranches] = useState<number>(3);
  const [selectedMaxUsers, setSelectedMaxUsers] = useState<number>(15);

  // Full 360° Onboarding Wizard State
  const [wizardOpen, setWizardOpen] = useState(false);
  const defaultPlan = plans.find((p) => p.code === "business") ?? plans[0];

  const [name, setName] = useState("");
  const [legalName, setLegalName] = useState("");
  const [slug, setSlug] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [taxNumber, setTaxNumber] = useState("");
  const [commercialRegister, setCommercialRegister] = useState("");
  const [taxActivityCode, setTaxActivityCode] = useState("");
  const [repName, setRepName] = useState("");
  const [repTitle, setRepTitle] = useState("المدير العام / المفوض بالتوقيع");
  const [companyAddress, setCompanyAddress] = useState("");
  const [billingEmail, setBillingEmail] = useState("");
  const [billingPhone, setBillingPhone] = useState("");
  const [currencyCode, setCurrencyCode] = useState("EGP");

  const [planId, setPlanId] = useState(defaultPlan?.id ?? "");
  const [subStatus, setSubStatus] = useState<SubscriptionStatus>("active");
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">("annual");
  const [maxBranches, setMaxBranches] = useState(defaultPlan?.max_branches ?? 5);
  const [maxUsers, setMaxUsers] = useState(defaultPlan?.max_users ?? 25);
  const [lockedPrice, setLockedPrice] = useState<string>(
    defaultPlan ? String(defaultPlan.annual_price_egp ?? defaultPlan.monthly_price_egp ?? 0) : ""
  );
  const [trialDays, setTrialDays] = useState(defaultPlan?.trial_days ?? 14);

  const [branchesText, setBranchesText] = useState("الفرع الرئيسي\nفرع المعادي");
  const [selectedModules, setSelectedModules] = useState<string[]>(() =>
    MODULE_CATALOG.map((m) => m.key)
  );
  const [adminEmail, setAdminEmail] = useState("");
  const [adminFullName, setAdminFullName] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [openContractAfter, setOpenContractAfter] = useState(true);
  const [createdResult, setCreatedResult] = useState<{
    tenant_id: string;
    slug: string;
    invite_token: string | null;
    admin_bound: boolean;
  } | null>(null);

  const openManageModal = (row: PlatformTenantUsageRow) => {
    setEditingTenant(row);
    setSelectedPlanId(row.plan_id ?? plans[0]?.id ?? "");
    setSelectedMaxBranches(row.max_branches);
    setSelectedMaxUsers(row.max_users);
  };

  const handlePlanSelectChange = (nextPlanId: string) => {
    setSelectedPlanId(nextPlanId);
    const matched = plans.find((p) => p.id === nextPlanId);
    if (matched) {
      setSelectedMaxBranches(matched.max_branches);
      setSelectedMaxUsers(matched.max_users);
    }
  };

  const handleWizardPlanChange = (nextPlanId: string) => {
    setPlanId(nextPlanId);
    const matched = plans.find((p) => p.id === nextPlanId);
    if (matched) {
      setMaxBranches(matched.max_branches);
      setMaxUsers(matched.max_users);
      setTrialDays(matched.trial_days);
      setLockedPrice(
        String(
          billingCycle === "annual"
            ? (matched.annual_price_egp ?? matched.monthly_price_egp * 10)
            : matched.monthly_price_egp
        )
      );
      if (Array.isArray(matched.allowed_modules) && matched.allowed_modules.length > 0) {
        setSelectedModules(
          Array.from(new Set(["overview", "accounting", ...matched.allowed_modules]))
        );
      }
    }
  };

  const handleLogoUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 320);
      setLogoUrl(dataUrl);
      pushToast({
        title: "تم تحميل شعار الشركة",
        description: "سيظهر الشعار في ملف الشركة والعقد الرسمي.",
        variant: "success",
      });
    } catch (err) {
      pushToast({
        title: "تعذّر رفع الشعار",
        description: err instanceof Error ? err.message : "صيغة غير مدعومة.",
        variant: "error",
      });
    }
  };

  const handleProvisionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedBranches = branchesText
      .split(/[،,\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((label, idx) => ({
        code: `BR-${String(idx + 1).padStart(2, "0")}`,
        name: label,
        name_ar: label,
      }));

    startProvision(async () => {
      const res = await provisionCompleteTenantAction({
        name,
        legal_name: legalName || name,
        slug,
        plan_id: planId || undefined,
        subscription_status: subStatus,
        billing_cycle: billingCycle,
        currency_code: currencyCode,
        max_branches: maxBranches,
        max_users: maxUsers,
        locked_price_egp: lockedPrice ? Number(lockedPrice) : null,
        trial_days: trialDays,
        logo_url: logoUrl || undefined,
        tax_registration_number: taxNumber || undefined,
        commercial_register: commercialRegister || undefined,
        tax_activity_code: taxActivityCode || undefined,
        eta_environment: "disabled",
        representative_name: repName || undefined,
        representative_title: repTitle || undefined,
        company_address: companyAddress || undefined,
        billing_email: billingEmail || undefined,
        billing_phone: billingPhone || undefined,
        branches: parsedBranches.length > 0 ? parsedBranches : [{ code: "HQ-01", name: "Main Branch", name_ar: "الفرع الرئيسي" }],
        enabled_modules: selectedModules,
        admin_email: adminEmail || undefined,
        admin_full_name: adminFullName || undefined,
        admin_password: adminPassword || undefined,
      });

      if (res.status === "success" && res.data) {
        setCreatedResult(res.data);
        pushToast({
          title: "تم تأسيس الشركة بنجاح",
          description: res.message,
          variant: "success",
        });
        router.refresh();
        if (openContractAfter && !res.data.invite_token) {
          router.push(`/platform/contracts?tenant=${res.data.tenant_id}`);
        }
      } else {
        pushToast({
          title: "تعذّر تأسيس الشركة",
          description: res.message,
          variant: "error",
        });
      }
    });
  };

  const columns: DataTableColumn<PlatformTenantUsageRow>[] = [
    {
      id: "company",
      header: "الشركة (Tenant)",
      accessor: (r) => `${r.name} ${r.slug}`,
      sortable: true,
      render: (r) => (
        <div>
          <Link
            href={`/platform/tenants/${r.tenant_id}`}
            className="text-xs font-bold text-slate-900 hover:text-indigo-700 hover:underline dark:text-slate-100"
          >
            {r.name}
          </Link>
          <p className="font-mono text-[11px] text-slate-500">
            {r.slug} • {r.currency_code}
          </p>
        </div>
      ),
    },
    {
      id: "plan",
      header: "الباقة والحالة",
      accessor: (r) => `${r.plan_name_ar ?? ""} ${r.subscription_status}`,
      sortable: true,
      render: (r) => {
        const meta = SUBSCRIPTION_META[r.subscription_status] ?? {
          label: r.subscription_status,
          variant: "slate" as BadgeVariant,
        };
        return (
          <div className="space-y-1">
            <Badge variant={meta.variant}>{meta.label}</Badge>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              {r.plan_name_ar ?? "مخصصة"}
            </p>
          </div>
        );
      },
    },
    {
      id: "branches",
      header: "الفروع",
      accessor: (r) => r.branches_count,
      sortable: true,
      render: (r) => <QuotaMeter used={r.branches_count} max={r.max_branches} />,
    },
    {
      id: "users",
      header: "المستخدمون",
      accessor: (r) => r.active_users_count,
      sortable: true,
      render: (r) => <QuotaMeter used={r.active_users_count} max={r.max_users} />,
    },
    {
      id: "volume",
      header: "النشاط التشغيلي",
      accessor: (r) =>
        r.journals_count + r.sales_invoices_count + r.purchase_invoices_count,
      sortable: true,
      render: (r) => (
        <div className="space-y-0.5 text-[11px] text-slate-600 tabular-nums dark:text-slate-400">
          <p>
            قيود: <strong className="text-slate-900 dark:text-slate-100">{r.journals_count}</strong>{" "}
            • أصناف: <strong className="text-slate-900 dark:text-slate-100">{r.items_count}</strong>
          </p>
          <p>
            فواتير بيع/شراء:{" "}
            <strong className="text-slate-900 dark:text-slate-100">
              {r.sales_invoices_count + r.purchase_invoices_count}
            </strong>
          </p>
        </div>
      ),
    },
    {
      id: "actions",
      header: "تحكم كامل 360°",
      accessor: (r) => r.tenant_id,
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Link
            href={`/platform/tenants/${r.tenant_id}`}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-700 px-2.5 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-indigo-800"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>لوحة 360°</span>
          </Link>
          <Link
            href={`/platform/contracts?tenant=${r.tenant_id}`}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 transition-colors hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>العقد</span>
          </Link>
          <button
            type="button"
            onClick={() => openManageModal(r)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>سريع</span>
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-gradient-to-l from-indigo-50/90 via-white to-amber-50/50 p-4 dark:border-indigo-900/50 dark:from-indigo-950/40 dark:via-slate-900 dark:to-slate-900">
        <div>
          <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
            غرفة عمليات الاشتراكات وتأسيس الشركات (Platform 360°)
          </p>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            أنشئ شركة جديدة بكامل بياناتها الضريبية والشعار والفروع والمستخدمين والصلاحيات، أو اصنع عقد اشتراك رسمي A4.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setWizardOpen((v) => !v)}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-indigo-800"
          >
            {wizardOpen ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            <span>{wizardOpen ? "إغلاق معالج التأسيس" : "تأسيس شركة متكاملة جديدة"}</span>
          </button>
          <Link
            href="/platform/contracts"
            className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 py-2.5 text-xs font-bold text-indigo-800 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-200"
          >
            <FileText className="h-4 w-4" />
            <span>استوديو العقود الرسمية</span>
          </Link>
        </div>
      </div>

      {/* Created Result Invitation Banner */}
      {createdResult ? (
        <Card className="border-emerald-300 bg-emerald-50/70 p-5 dark:border-emerald-800 dark:bg-emerald-950/30">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="flex items-center gap-2 text-sm font-extrabold text-emerald-900 dark:text-emerald-200">
                <CheckCircle2 className="h-4 w-4" />
                <span>تم تأسيس الشركة بنجاح!</span>
              </p>
              {createdResult.invite_token ? (
                <p className="text-xs text-emerald-800 dark:text-emerald-300">
                  رابط الدعوة الآمن لمدير الشركة:{" "}
                  <code className="rounded bg-white px-2 py-0.5 font-mono text-[11px] dark:bg-slate-900" dir="ltr">
                    /invite/{createdResult.invite_token}
                  </code>
                </p>
              ) : (
                <p className="text-xs text-emerald-800 dark:text-emerald-300">
                  {createdResult.admin_bound
                    ? "تم ربط مدير الشركة تلقائيًا وتفعيل حسابه."
                    : "الشركة جاهزة الآن؛ يمكنك إضافة المستخدمين من لوحة 360°."}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {createdResult.invite_token ? (
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}/invite/${createdResult.invite_token}`;
                    navigator.clipboard.writeText(url);
                    pushToast({
                      title: "تم نسخ رابط الدعوة",
                      description: url,
                      variant: "success",
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>نسخ رابط الدعوة</span>
                </button>
              ) : null}
              <Link
                href={`/platform/tenants/${createdResult.tenant_id}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-bold text-white"
              >
                <span>فتح لوحة 360°</span>
              </Link>
              <Link
                href={`/platform/contracts?tenant=${createdResult.tenant_id}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F06A4E] px-3 py-1.5 text-xs font-bold text-white"
              >
                <span>تصميم العقد الرسمي</span>
              </Link>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Enterprise 360° Tenant Provisioning Wizard */}
      {wizardOpen ? (
        <Card className="border-indigo-200 dark:border-indigo-900">
          <CardHeader
            title="معالج تأسيس شركة مشتركة كاملة (Enterprise Onboarding)"
            subtitle="يتضمن الهوية والشعار، الملف الضريبي، الباقة والسعر المخصص، الفروع، الموديولات، وحساب مدير الشركة"
            action={<Sparkles className="h-4 w-4 text-indigo-600" />}
          />

          <form onSubmit={handleProvisionSubmit} className="space-y-6 p-5">
            {/* Section 1: Company & Logo & Tax */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  اسم الشركة التجاري *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: مجموعة النيل للتجارة"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  الاسم القانوني الرسمي (للعقد والفواتير)
                </label>
                <input
                  type="text"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  placeholder="شركة النيل للتجارة ش.م.م"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  المعرّف الفريد (Slug — إنجليزي) *
                </label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="nile-group"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  شعار الشركة (Logo PNG/JPG/SVG)
                </label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-indigo-300 bg-indigo-50/50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/30 dark:text-indigo-200">
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>{logoUrl ? "تغيير الشعار" : "رفع شعار الشركة"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleLogoUpload(e.target.files?.[0])}
                    />
                  </label>
                  {logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={logoUrl}
                      alt="معاينة"
                      className="h-9 w-9 rounded-lg border border-slate-200 bg-white object-contain p-0.5"
                    />
                  ) : null}
                </div>
              </div>
            </div>

            {/* Section 2: Tax & Legal Representative */}
            <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-900/50 md:grid-cols-3 lg:grid-cols-6">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  رقم التسجيل الضريبي
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={taxNumber}
                  onChange={(e) => setTaxNumber(e.target.value)}
                  placeholder="123-456-789"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  السجل التجاري
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={commercialRegister}
                  onChange={(e) => setCommercialRegister(e.target.value)}
                  placeholder="CR-98412"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  كود النشاط الضريبي
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={taxActivityCode}
                  onChange={(e) => setTaxActivityCode(e.target.value)}
                  placeholder="4719"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  الممثل القانوني / المفوض
                </label>
                <input
                  type="text"
                  value={repName}
                  onChange={(e) => setRepName(e.target.value)}
                  placeholder="أ. محمد أحمد"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  الصفة القانونية
                </label>
                <input
                  type="text"
                  value={repTitle}
                  onChange={(e) => setRepTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  العملة الرئيسية
                </label>
                <select
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="EGP">EGP</option>
                  <option value="SAR">SAR</option>
                  <option value="AED">AED</option>
                  <option value="USD">USD</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  عنوان المقر الرئيسي للشركة
                </label>
                <input
                  type="text"
                  value={companyAddress}
                  onChange={(e) => setCompanyAddress(e.target.value)}
                  placeholder="القاهرة الجديدة، التجمع الخامس..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  بريد الفوترة والتواصل
                </label>
                <input
                  type="email"
                  dir="ltr"
                  value={billingEmail}
                  onChange={(e) => setBillingEmail(e.target.value)}
                  placeholder="finance@company.com"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  هاتف الشركة
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={billingPhone}
                  onChange={(e) => setBillingPhone(e.target.value)}
                  placeholder="+20 10..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            {/* Section 3: Plan, Custom Pricing, Quotas, Branches & Admin User */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="space-y-3 rounded-xl border border-slate-200/80 p-4 dark:border-slate-800 lg:col-span-6">
                <p className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                  تفاصيل الباقة والاشتراك والتسعير المتفق عليه
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold">الباقة</label>
                    <select
                      value={planId}
                      onChange={(e) => handleWizardPlanChange(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name_ar}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold">الحالة</label>
                    <select
                      value={subStatus}
                      onChange={(e) => setSubStatus(e.target.value as SubscriptionStatus)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="active">نشط (active)</option>
                      <option value="trial">تجريبي (trial)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold">دورة الفوترة</label>
                    <select
                      value={billingCycle}
                      onChange={(e) =>
                        setBillingCycle(e.target.value as "monthly" | "annual")
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="annual">سنوي (Annual)</option>
                      <option value="monthly">شهري (Monthly)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold">حد الفروع</label>
                    <input
                      type="number"
                      min={1}
                      value={maxBranches}
                      onChange={(e) => setMaxBranches(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold">حد المستخدمين</label>
                    <input
                      type="number"
                      min={1}
                      value={maxUsers}
                      onChange={(e) => setMaxUsers(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold">السعر المتفق عليه</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={lockedPrice}
                      onChange={(e) => setLockedPrice(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold">
                    الفروع المبدئية (سطر لكل فرع أو افصل بفاصلة)
                  </label>
                  <textarea
                    rows={2}
                    value={branchesText}
                    onChange={(e) => setBranchesText(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200/80 p-4 dark:border-slate-800 lg:col-span-6">
                <p className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                  مدير الشركة الأول (Admin User) + العقد التلقائي
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold">
                      البريد الإلكتروني للمدير
                    </label>
                    <input
                      type="email"
                      dir="ltr"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="owner@company.com"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold">
                      الاسم الكامل للمدير
                    </label>
                    <input
                      type="text"
                      value={adminFullName}
                      onChange={(e) => setAdminFullName(e.target.value)}
                      placeholder="أ. محمد ..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold">
                      كلمة مرور مؤقتة (اختياري)
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="اتركه فارغًا لإنشاء رابط دعوة"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="pt-1">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      الموديولات المفعّلة مبدئيًا ({selectedModules.length} / {MODULE_CATALOG.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedModules(
                          selectedModules.length === MODULE_CATALOG.length
                            ? ["overview", "accounting", "sales", "purchases", "inventory", "treasury"]
                            : MODULE_CATALOG.map((m) => m.key)
                        )
                      }
                      className="text-[11px] font-bold text-indigo-700 hover:underline"
                    >
                      {selectedModules.length === MODULE_CATALOG.length
                        ? "الاكتفاء بالأساسي"
                        : "تحديد الكل"}
                    </button>
                  </div>
                  <div className="grid max-h-28 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-900/50 sm:grid-cols-3">
                    {MODULE_CATALOG.map((mod) => {
                      const checked = selectedModules.includes(mod.key);
                      return (
                        <label
                          key={mod.key}
                          className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300"
                        >
                          <input
                            type="checkbox"
                            disabled={mod.locked}
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedModules((prev) => Array.from(new Set([...prev, mod.key])));
                              } else {
                                setSelectedModules((prev) => prev.filter((k) => k !== mod.key));
                              }
                            }}
                          />
                          <span className="truncate">{mod.titleAr}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={openContractAfter}
                  onChange={(e) => setOpenContractAfter(e.target.checked)}
                />
                <span>فتح استوديو تصميم العقد الرسمي (A4 PDF) فور الإنشاء</span>
              </label>

              <button
                type="submit"
                disabled={isProvisioning}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-6 py-2.5 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                <Building2 className="h-4 w-4" />
                <span>
                  {isProvisioning ? "جارٍ التأسيس الكامل..." : "اعتماد وتأسيس الشركة الآن"}
                </span>
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      {/* Quick Subscription & Quota Management Drawer/Panel */}
      {editingTenant ? (
        <Card className="border-indigo-200 dark:border-indigo-900">
          <CardHeader
            title={`تعديل سريع لاشتراك: ${editingTenant.name}`}
            subtitle={`للتحكم الكامل في الفروع والموديولات والضرائب والمستخدمين استخدم لوحة 360°`}
            action={
              <button
                type="button"
                onClick={() => setEditingTenant(null)}
                aria-label="إغلاق لوحة إدارة الاشتراك"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            }
          />
          <form action={manageAction} className="space-y-4 p-5">
            <input type="hidden" name="tenant_id" value={editingTenant.tenant_id} />

            {manageState.message ? (
              <div
                role="status"
                className={
                  manageState.status === "success"
                    ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
                    : "rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                }
              >
                {manageState.message}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label
                  htmlFor="manage-plan"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  الباقة
                </label>
                <select
                  id="manage-plan"
                  name="plan_id"
                  value={selectedPlanId}
                  onChange={(e) => handlePlanSelectChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name_ar}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="manage-status"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  حالة الاشتراك
                </label>
                <select
                  id="manage-status"
                  name="subscription_status"
                  defaultValue={editingTenant.subscription_status}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="trial">تجريبي (trial)</option>
                  <option value="active">نشط (active)</option>
                  <option value="past_due">متأخر السداد (past_due)</option>
                  <option value="grace_period">مهلة سماح (grace_period)</option>
                  <option value="suspended">موقوف (suspended)</option>
                  <option value="canceled">ملغى (canceled)</option>
                  <option value="archived">مؤرشف (archived)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="manage-branches"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  الحد الأقصى للفروع
                </label>
                <input
                  id="manage-branches"
                  name="max_branches"
                  type="number"
                  min={Math.max(1, editingTenant.branches_count)}
                  value={selectedMaxBranches}
                  onChange={(e) => setSelectedMaxBranches(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="manage-users"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  الحد الأقصى للمستخدمين
                </label>
                <input
                  id="manage-users"
                  name="max_users"
                  type="number"
                  min={Math.max(1, editingTenant.active_users_count)}
                  value={selectedMaxUsers}
                  onChange={(e) => setSelectedMaxUsers(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="manage-trial"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  نهاية الفترة التجريبية
                </label>
                <input
                  id="manage-trial"
                  name="trial_ends_at"
                  type="date"
                  defaultValue={
                    editingTenant.trial_ends_at
                      ? editingTenant.trial_ends_at.slice(0, 10)
                      : ""
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label
                  htmlFor="manage-notes"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  ملاحظات التغيير
                </label>
                <input
                  id="manage-notes"
                  name="notes"
                  type="text"
                  placeholder="مثال: ترقية إلى باقة الأعمال وتفعيل الاشتراك السنوي"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={isManaging}
                className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-indigo-700 px-5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                <span>{isManaging ? "جاري الحفظ..." : "اعتماد التحديث"}</span>
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      {/* Full Width Tenants Directory */}
      <Card className="overflow-hidden">
        <CardHeader
          title="الشركات المشتركة ومؤشرات الاستخدام والتحكم الكامل"
          subtitle="اضغط على (لوحة 360°) للتحكم في البيانات الضريبية، الشعار، الفروع، الموديولات لكل فرع، المستخدمين وصلاحية كل مستخدم"
          action={<Badge variant="brand">{tenants.length} شركة</Badge>}
        />
        <div className="p-4">
          <DataTable
            rows={tenants}
            columns={columns}
            getRowId={(r) => r.tenant_id}
            exportFilename="mk-erp-platform-tenants"
            emptyMessage="لا توجد شركات مسجلة حتى الآن."
          />
        </div>
      </Card>
    </div>
  );
}
