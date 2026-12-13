"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Copy,
  CreditCard,
  Edit3,
  FileText,
  GitBranch,
  ImagePlus,
  KeyRound,
  Layers,
  Lock,
  Plus,
  Save,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import {
  addOrUpdateTenantMemberPlatformAction,
  setTenantModuleEntitlementPlatformAction,
  updateTenantProfileAndTaxPlatformAction,
  updateTenantSubscriptionFullPlatformAction,
  upsertTenantBranchPlatformAction,
  upsertTenantRolePermissionsPlatformAction,
} from "@/app/actions/wave10-platform";
import { MODULE_CATALOG } from "@/components/settings/ModuleEntitlementsManager";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import { compressImageFileToDataUrl } from "@/lib/wave10/logo-upload";
import { cn } from "@/lib/utils";
import type {
  BranchRecord,
  BranchScope,
  PlatformTenantCockpitData,
  PlatformTenantCockpitMember,
  SubscriptionPlanRecord,
  SubscriptionStatus,
} from "@/types";

type CockpitTab =
  | "profile"
  | "subscription"
  | "branches"
  | "modules"
  | "users"
  | "contracts";

const STATUS_META: Record<SubscriptionStatus, { label: string; variant: BadgeVariant }> = {
  trial: { label: "فترة تجريبية", variant: "amber" },
  active: { label: "اشتراك نشط", variant: "emerald" },
  past_due: { label: "متأخر السداد", variant: "rose" },
  grace_period: { label: "مهلة سماح", variant: "amber" },
  suspended: { label: "موقوف", variant: "rose" },
  canceled: { label: "ملغى", variant: "rose" },
  archived: { label: "مؤرشف", variant: "slate" },
};

export function PlatformTenantCockpit({
  cockpit,
  plans,
}: {
  cockpit: PlatformTenantCockpitData;
  plans: SubscriptionPlanRecord[];
}) {
  const router = useRouter();
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<CockpitTab>("profile");

  const { tenant, legal_entities, branches, entitlements, members, invitations, roles, all_permissions, contracts, subscription_events } =
    cockpit;
  const defaultLe = legal_entities.find((l) => l.is_default) ?? legal_entities[0] ?? null;

  // Tab 1: Profile & Tax State
  const [name, setName] = useState(tenant.name);
  const [legalName, setLegalName] = useState(tenant.legal_name ?? defaultLe?.legal_name_ar ?? tenant.name);
  const [legalNameEn, setLegalNameEn] = useState(defaultLe?.legal_name_en ?? tenant.name);
  const [currencyCode, setCurrencyCode] = useState(tenant.currency_code);
  const [timezone, setTimezone] = useState(tenant.timezone);
  const [billingEmail, setBillingEmail] = useState(tenant.billing_email ?? "");
  const [billingPhone, setBillingPhone] = useState(tenant.billing_phone ?? "");
  const [isActive, setIsActive] = useState(tenant.is_active);
  const [logoUrl, setLogoUrl] = useState(tenant.settings?.logo_url ?? "");
  const [taxNumber, setTaxNumber] = useState(
    tenant.settings?.tax_registration_number ?? defaultLe?.tax_registration_number ?? ""
  );
  const [commercialReg, setCommercialReg] = useState(
    tenant.settings?.commercial_register ?? defaultLe?.commercial_register ?? ""
  );
  const [taxActivity, setTaxActivity] = useState(
    tenant.settings?.tax_activity_code ?? defaultLe?.tax_activity_code ?? ""
  );
  const [etaEnv, setEtaEnv] = useState<"disabled" | "preprod" | "production">(
    tenant.settings?.eta_environment ?? "disabled"
  );
  const [repName, setRepName] = useState(tenant.settings?.representative_name ?? "");
  const [repTitle, setRepTitle] = useState(
    tenant.settings?.representative_title ?? "المدير العام / المفوض بالتوقيع"
  );
  const [companyAddress, setCompanyAddress] = useState(tenant.settings?.company_address ?? "");
  const [sodEnforced, setSodEnforced] = useState(
    Boolean(tenant.settings?.enforce_segregation_of_duties)
  );

  // Tab 2: Subscription State
  const [planId, setPlanId] = useState(tenant.plan_id ?? plans[0]?.id ?? "");
  const [subStatus, setSubStatus] = useState<SubscriptionStatus>(tenant.subscription_status);
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">(
    tenant.billing_cycle ?? "annual"
  );
  const [maxBranches, setMaxBranches] = useState(tenant.max_branches);
  const [maxUsers, setMaxUsers] = useState(tenant.max_users);
  const [lockedPrice, setLockedPrice] = useState(
    tenant.locked_price_egp != null ? String(tenant.locked_price_egp) : ""
  );
  const [trialEndsAt, setTrialEndsAt] = useState(
    tenant.trial_ends_at ? tenant.trial_ends_at.slice(0, 10) : ""
  );
  const [periodEnd, setPeriodEnd] = useState(
    tenant.current_period_end ? tenant.current_period_end.slice(0, 10) : ""
  );
  const [subNotes, setSubNotes] = useState("");

  // Tab 3: Branch CRUD State
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [brCode, setBrCode] = useState("");
  const [brNameAr, setBrNameAr] = useState("");
  const [brNameEn, setBrNameEn] = useState("");
  const [brLocation, setBrLocation] = useState("");
  const [brPhone, setBrPhone] = useState("");
  const [brIsHq, setBrIsHq] = useState(false);
  const [brIsActive, setBrIsActive] = useState(true);

  // Tab 4: Module Entitlements & Per-Branch Scope State
  const [moduleState, setModuleState] = useState<
    Record<string, { isEnabled: boolean; allowedBranchIds: string[] }>
  >(() => {
    const map: Record<string, { isEnabled: boolean; allowedBranchIds: string[] }> = {};
    for (const item of MODULE_CATALOG) {
      const existing = entitlements.find((e) => e.module_key === item.key);
      const rawBranches = existing?.config?.allowed_branch_ids;
      map[item.key] = {
        isEnabled: existing ? existing.is_enabled : true,
        allowedBranchIds: Array.isArray(rawBranches)
          ? rawBranches.map(String)
          : [],
      };
    }
    return map;
  });

  // Tab 5: Users & Role Permissions State
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserFullName, setNewUserFullName] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRoleId, setNewUserRoleId] = useState(roles[0]?.id ?? "");
  const [newUserScope, setNewUserScope] = useState<BranchScope>("all");
  const [newUserBranchIds, setNewUserBranchIds] = useState<string[]>([]);
  const [createdInviteToken, setCreatedInviteToken] = useState<string | null>(null);

  const [editingMember, setEditingMember] = useState<PlatformTenantCockpitMember | null>(null);
  const [editMemRoleId, setEditMemRoleId] = useState("");
  const [editMemScope, setEditMemScope] = useState<BranchScope>("all");
  const [editMemBranches, setEditMemBranches] = useState<string[]>([]);
  const [editMemStatus, setEditMemStatus] = useState<"active" | "suspended">("active");

  const [selectedRoleId, setSelectedRoleId] = useState<string>(roles[0]?.id ?? "new");
  const [roleNameAr, setRoleNameAr] = useState(roles[0]?.name_ar ?? "");
  const [roleDescAr, setRoleDescAr] = useState(roles[0]?.description_ar ?? "");
  const [rolePerms, setRolePerms] = useState<string[]>(roles[0]?.permissions ?? []);

  const permissionsByModule = useMemo(() => {
    const groups: Record<string, typeof all_permissions> = {};
    for (const perm of all_permissions) {
      if (!groups[perm.module]) groups[perm.module] = [];
      groups[perm.module].push(perm);
    }
    return groups;
  }, [all_permissions]);

  const statusMeta = STATUS_META[tenant.subscription_status] ?? {
    label: tenant.subscription_status,
    variant: "slate" as BadgeVariant,
  };

  const handleSaveProfileAndTax = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateTenantProfileAndTaxPlatformAction(tenant.id, {
        name,
        legal_name: legalName,
        legal_name_en: legalNameEn,
        currency_code: currencyCode,
        timezone,
        billing_email: billingEmail,
        billing_phone: billingPhone,
        is_active: isActive,
        logo_url: logoUrl,
        tax_registration_number: taxNumber,
        commercial_register: commercialReg,
        tax_activity_code: taxActivity,
        eta_environment: etaEnv,
        representative_name: repName,
        representative_title: repTitle,
        company_address: companyAddress,
        enforce_segregation_of_duties: sodEnforced,
      });
      if (res.status === "success") {
        pushToast({ title: "تم الحفظ", description: res.message, variant: "success" });
        router.refresh();
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleSaveSubscription = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateTenantSubscriptionFullPlatformAction({
        tenantId: tenant.id,
        planId,
        status: subStatus,
        billingCycle,
        maxBranches,
        maxUsers,
        lockedPriceEgp: lockedPrice ? Number(lockedPrice) : null,
        trialEndsAt: trialEndsAt || null,
        periodEnd: periodEnd || null,
        notes: subNotes,
      });
      if (res.status === "success") {
        pushToast({ title: "تم التحديث", description: res.message, variant: "success" });
        router.refresh();
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const startEditBranch = (b: BranchRecord) => {
    setEditingBranchId(b.id);
    setBrCode(b.code);
    setBrNameAr(b.name_ar ?? b.name);
    setBrNameEn(b.name);
    setBrLocation(b.location ?? "");
    setBrPhone(b.phone ?? "");
    setBrIsHq(b.is_headquarters);
    setBrIsActive(b.is_active);
  };

  const resetBranchForm = () => {
    setEditingBranchId(null);
    setBrCode("");
    setBrNameAr("");
    setBrNameEn("");
    setBrLocation("");
    setBrPhone("");
    setBrIsHq(false);
    setBrIsActive(true);
  };

  const handleSaveBranch = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertTenantBranchPlatformAction({
        tenantId: tenant.id,
        branchId: editingBranchId,
        code: brCode,
        name: brNameEn || brNameAr,
        nameAr: brNameAr,
        location: brLocation,
        phone: brPhone,
        isHeadquarters: brIsHq,
        isActive: brIsActive,
      });
      if (res.status === "success") {
        pushToast({ title: "تم حفظ الفرع", description: res.message, variant: "success" });
        resetBranchForm();
        router.refresh();
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleSaveSingleModule = (
    moduleKey: string,
    nextEnabled: boolean,
    nextBranchIds: string[]
  ) => {
    setModuleState((prev) => ({
      ...prev,
      [moduleKey]: { isEnabled: nextEnabled, allowedBranchIds: nextBranchIds },
    }));
    startTransition(async () => {
      const res = await setTenantModuleEntitlementPlatformAction({
        tenantId: tenant.id,
        moduleKey,
        isEnabled: nextEnabled,
        allowedBranchIds: nextBranchIds,
      });
      if (res.status === "success") {
        pushToast({
          title: "تم تحديث الموديول",
          description: res.message,
          variant: "success",
        });
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleAddMember = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await addOrUpdateTenantMemberPlatformAction({
        tenantId: tenant.id,
        email: newUserEmail,
        fullName: newUserFullName,
        tempPassword: newUserPassword,
        roleId: newUserRoleId,
        branchScope: newUserScope,
        branchIds: newUserBranchIds,
        status: "active",
      });
      if (res.status === "success") {
        pushToast({ title: "تم التنفيذ", description: res.message, variant: "success" });
        setCreatedInviteToken(res.data?.invite_token ?? null);
        setNewUserEmail("");
        setNewUserFullName("");
        setNewUserPassword("");
        router.refresh();
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleSaveEditedMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    startTransition(async () => {
      const res = await addOrUpdateTenantMemberPlatformAction({
        tenantId: tenant.id,
        membershipId: editingMember.id,
        email: editingMember.email,
        roleId: editMemRoleId,
        branchScope: editMemScope,
        branchIds: editMemBranches,
        status: editMemStatus,
      });
      if (res.status === "success") {
        pushToast({ title: "تم تحديث العضوية", description: res.message, variant: "success" });
        setEditingMember(null);
        router.refresh();
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleSelectRoleForEdit = (id: string) => {
    setSelectedRoleId(id);
    if (id === "new") {
      setRoleNameAr("");
      setRoleDescAr("");
      setRolePerms(["tenant.read"]);
      return;
    }
    const found = roles.find((r) => r.id === id);
    if (found) {
      setRoleNameAr(found.name_ar);
      setRoleDescAr(found.description_ar ?? "");
      setRolePerms(found.permissions);
    }
  };

  const handleSaveRolePermissions = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertTenantRolePermissionsPlatformAction({
        tenantId: tenant.id,
        roleId: selectedRoleId === "new" ? null : selectedRoleId,
        nameAr: roleNameAr,
        descriptionAr: roleDescAr,
        permissionKeys: rolePerms,
      });
      if (res.status === "success") {
        pushToast({ title: "تم حفظ الصلاحيات", description: res.message, variant: "success" });
        router.refresh();
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* Header Summary Card */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-4">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl}
              alt={tenant.name}
              className="h-14 w-14 rounded-2xl border border-slate-200 bg-white object-contain p-1 dark:border-slate-700"
            />
          ) : (
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              <Building2 className="h-7 w-7" />
            </div>
          )}

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                {tenant.name}
              </h1>
              <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
              <Badge variant="brand">{tenant.plan?.name_ar ?? "مخصصة"}</Badge>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Slug: <span className="font-mono">{tenant.slug}</span> • الفروع:{" "}
              <strong>{branches.length}/{tenant.max_branches}</strong> • المستخدمون:{" "}
              <strong>{members.length}/{tenant.max_users}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/platform/contracts?tenant=${tenant.id}`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F06A4E] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#e1593c]"
          >
            <FileText className="h-4 w-4" />
            <span>تصميم العقد الرسمي A4</span>
          </Link>
          <Link
            href="/platform/tenants"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <ArrowRight className="h-4 w-4" />
            <span>كل الشركات</span>
          </Link>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
        {(
          [
            { id: "profile", label: "الهوية والضرائب والشعار", icon: Building2 },
            { id: "subscription", label: "الاشتراك والتسعير والحصص", icon: CreditCard },
            { id: "branches", label: `الفروع (${branches.length})`, icon: GitBranch },
            { id: "modules", label: "الموديولات لكل فرع", icon: Layers },
            { id: "users", label: `المستخدمون والصلاحيات (${members.length})`, icon: Users },
            { id: "contracts", label: `العقود الرسمية (${contracts.length})`, icon: FileText },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors",
                active
                  ? "bg-indigo-700 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: PROFILE, TAX & LOGO */}
      {tab === "profile" ? (
        <Card>
          <CardHeader
            title="بيانات الشركة، الشعار، والملف الضريبي والقانوني"
            subtitle="تُستخدم هذه البيانات تلقائيًا في الفواتير والضرائب وعقد الاشتراك الرسمي"
          />
          <form onSubmit={handleSaveProfileAndTax} className="space-y-5 p-5">
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50">
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={logoUrl}
                  alt={name}
                  className="h-16 w-16 rounded-xl border border-slate-200 bg-white object-contain p-1"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-slate-400">
                  <ImagePlus className="h-6 w-6" />
                </div>
              )}
              <div className="space-y-1.5">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  شعار الشركة المشتركة (يظهر في القائمة الجانبية، العقد، والفواتير)
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-800">
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>رفع / تغيير الشعار</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const dataUrl = await compressImageFileToDataUrl(file, 320);
                        setLogoUrl(dataUrl);
                      }}
                    />
                  </label>
                  {logoUrl ? (
                    <button
                      type="button"
                      onClick={() => setLogoUrl("")}
                      className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700"
                    >
                      إزالة الشعار
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">اسم الشركة التجاري</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">الاسم القانوني (عربي)</label>
                <input
                  type="text"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">الاسم القانوني (إنجليزي)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={legalNameEn}
                  onChange={(e) => setLegalNameEn(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">رقم التسجيل الضريبي</label>
                <input
                  type="text"
                  dir="ltr"
                  value={taxNumber}
                  onChange={(e) => setTaxNumber(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">السجل التجاري</label>
                <input
                  type="text"
                  dir="ltr"
                  value={commercialReg}
                  onChange={(e) => setCommercialReg(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">كود النشاط الضريبي وبيئة ETA</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    placeholder="4719"
                    value={taxActivity}
                    onChange={(e) => setTaxActivity(e.target.value)}
                    className="w-1/2 rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <select
                    value={etaEnv}
                    onChange={(e) =>
                      setEtaEnv(e.target.value as "disabled" | "preprod" | "production")
                    }
                    className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="disabled">ETA معطّل</option>
                    <option value="preprod">ETA تجريبي</option>
                    <option value="production">ETA فعلي</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">الممثل القانوني / المفوض بالتوقيع</label>
                <input
                  type="text"
                  value={repName}
                  onChange={(e) => setRepName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">الصفة الوظيفية للمفوض</label>
                <input
                  type="text"
                  value={repTitle}
                  onChange={(e) => setRepTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">العملة والمنطقة الزمنية</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value)}
                    className="w-1/3 rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    type="text"
                    dir="ltr"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="w-2/3 rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">البريد الإلكتروني للفوترة</label>
                <input
                  type="email"
                  dir="ltr"
                  value={billingEmail}
                  onChange={(e) => setBillingEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">هاتف الشركة</label>
                <input
                  type="text"
                  dir="ltr"
                  value={billingPhone}
                  onChange={(e) => setBillingPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">عنوان المقر الرئيسي</label>
                <input
                  type="text"
                  value={companyAddress}
                  onChange={(e) => setCompanyAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 border-t border-slate-200 pt-4 dark:border-slate-800">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                <span>حساب الشركة نشط ومسموح بالدخول</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={sodEnforced}
                  onChange={(e) => setSodEnforced(e.target.checked)}
                />
                <span>تفعيل فصل الواجبات (SoD — منع منشئ المستند من اعتماده)</span>
              </label>

              <button
                type="submit"
                disabled={isPending}
                className="ms-auto inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>{isPending ? "جارٍ الحفظ..." : "حفظ الهوية والملف الضريبي"}</span>
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      {/* TAB 2: SUBSCRIPTION, PRICING & QUOTAS */}
      {tab === "subscription" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-7">
            <CardHeader
              title="الباقة، التسعير المخصص، وحصص الفروع والمستخدمين"
              subtitle="تحديث فوري على مستوى PostgreSQL مع توثيق تلقائي في سجل الاشتراكات"
            />
            <form onSubmit={handleSaveSubscription} className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold">الباقة</label>
                  <select
                    value={planId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setPlanId(nextId);
                      const p = plans.find((x) => x.id === nextId);
                      if (p) {
                        setMaxBranches(p.max_branches);
                        setMaxUsers(p.max_users);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name_ar}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold">حالة الاشتراك</label>
                  <select
                    value={subStatus}
                    onChange={(e) => setSubStatus(e.target.value as SubscriptionStatus)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="trial">تجريبي (trial)</option>
                    <option value="active">نشط (active)</option>
                    <option value="past_due">متأخر السداد (past_due)</option>
                    <option value="grace_period">مهلة سماح (grace_period)</option>
                    <option value="suspended">موقوف (suspended)</option>
                    <option value="canceled">ملغى (canceled)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold">دورة الفوترة</label>
                  <select
                    value={billingCycle}
                    onChange={(e) => setBillingCycle(e.target.value as "monthly" | "annual")}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="monthly">شهري (Monthly)</option>
                    <option value="annual">سنوي (Annual)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold">الحد الأقصى للفروع</label>
                  <input
                    type="number"
                    min={Math.max(1, branches.length)}
                    value={maxBranches}
                    onChange={(e) => setMaxBranches(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold">الحد الأقصى للمستخدمين</label>
                  <input
                    type="number"
                    min={Math.max(1, members.length)}
                    value={maxUsers}
                    onChange={(e) => setMaxUsers(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold">السعر التعاقدي المثبت</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={lockedPrice}
                    onChange={(e) => setLockedPrice(e.target.value)}
                    placeholder="سعر الباقة الافتراضي"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold">نهاية الفترة التجريبية</label>
                  <input
                    type="date"
                    value={trialEndsAt}
                    onChange={(e) => setTrialEndsAt(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold">نهاية فترة الاشتراك الحالية</label>
                  <input
                    type="date"
                    value={periodEnd}
                    onChange={(e) => setPeriodEnd(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold">ملاحظات التسجيل</label>
                  <input
                    type="text"
                    value={subNotes}
                    onChange={(e) => setSubNotes(e.target.value)}
                    placeholder="سبب التعديل أو رقم العقد"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="flex justify-end border-t border-slate-200 pt-4 dark:border-slate-800">
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  <span>{isPending ? "جارٍ الاعتماد..." : "حفظ إعدادات الاشتراك والحصص"}</span>
                </button>
              </div>
            </form>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader
              title="سجل أحداث الاشتراك"
              subtitle="آخر 20 تغييرًا على باقة وحدود الشركة"
            />
            <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto p-4 text-xs dark:divide-slate-800">
              {subscription_events.length === 0 ? (
                <p className="py-8 text-center text-slate-400">لا توجد أحداث مسجلة بعد.</p>
              ) : (
                subscription_events.map((ev) => (
                  <div key={ev.id} className="space-y-1 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="brand">{ev.event_type}</Badge>
                      <span className="font-mono text-[10px] text-slate-400">
                        {new Date(ev.created_at).toLocaleDateString("ar-EG")}
                      </span>
                    </div>
                    <p className="font-medium text-slate-700 dark:text-slate-300">
                      {ev.notes || `${ev.previous_status ?? "—"} -> ${ev.new_status ?? "—"}`}
                    </p>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      ) : null}

      {/* TAB 3: BRANCHES */}
      {tab === "branches" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-7">
            <CardHeader
              title="فروع الشركة ومقراتها"
              subtitle={`الحد المسموح في الباقة: ${maxBranches} فرع`}
              action={<Badge variant="brand">{branches.length} فرع</Badge>}
            />
            <div className="divide-y divide-slate-100 p-4 dark:divide-slate-800">
              {branches.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-indigo-700">
                        {b.code}
                      </span>
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {b.name_ar ?? b.name}
                      </p>
                      {b.is_headquarters ? <Badge variant="emerald">المقر الرئيسي</Badge> : null}
                      <Badge variant={b.is_active ? "brand" : "rose"}>
                        {b.is_active ? "نشط" : "معطّل"}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {b.location || "بدون عنوان"} {b.phone ? `• ${b.phone}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => startEditBranch(b)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>تعديل</span>
                  </button>
                </div>
              ))}
            </div>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader
              title={editingBranchId ? "تعديل بيانات الفرع" : "إضافة فرع جديد للشركة"}
              subtitle="خاضع لحد الفروع المتفق عليه في الاشتراك"
            />
            <form onSubmit={handleSaveBranch} className="space-y-3 p-5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold">كود الفرع *</label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={brCode}
                    onChange={(e) => setBrCode(e.target.value)}
                    placeholder="BR-03"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">الهاتف</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={brPhone}
                    onChange={(e) => setBrPhone(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">اسم الفرع (عربي) *</label>
                <input
                  type="text"
                  required
                  value={brNameAr}
                  onChange={(e) => setBrNameAr(e.target.value)}
                  placeholder="فرع الإسكندرية"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">اسم الفرع (إنجليزي)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={brNameEn}
                  onChange={(e) => setBrNameEn(e.target.value)}
                  placeholder="Alexandria Branch"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">العنوان / الموقع</label>
                <input
                  type="text"
                  value={brLocation}
                  onChange={(e) => setBrLocation(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="flex flex-wrap gap-4 pt-1">
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={brIsHq}
                    onChange={(e) => setBrIsHq(e.target.checked)}
                  />
                  <span>المقر الرئيسي (HQ)</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={brIsActive}
                    onChange={(e) => setBrIsActive(e.target.checked)}
                  />
                  <span>فرع نشط</span>
                </label>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={isPending}
                  className="flex-1 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
                >
                  {editingBranchId ? "حفظ تعديلات الفرع" : "إضافة الفرع"}
                </button>
                {editingBranchId ? (
                  <button
                    type="button"
                    onClick={resetBranchForm}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
                  >
                    إلغاء
                  </button>
                ) : null}
              </div>
            </form>
          </Card>
        </div>
      ) : null}

      {/* TAB 4: COMPANY & PER-BRANCH MODULES */}
      {tab === "modules" ? (
        <Card>
          <CardHeader
            title="إدارة الموديولات للشركة وعلى مستوى كل فرع"
            subtitle="يمكنك تفعيل أو إيقاف أي موديول للشركة بالكامل، أو قصره على فروع محددة فقط من فروع الشركة"
            action={
              <Badge variant="brand">
                {Object.values(moduleState).filter((m) => m.isEnabled).length} /{" "}
                {MODULE_CATALOG.length} مفعّل
              </Badge>
            }
          />
          <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2 xl:grid-cols-3">
            {MODULE_CATALOG.map((item) => {
              const st = moduleState[item.key] ?? {
                isEnabled: true,
                allowedBranchIds: [],
              };
              const isAllBranches = st.allowedBranchIds.length === 0;

              return (
                <div
                  key={item.key}
                  className={cn(
                    "flex flex-col justify-between rounded-2xl border p-4 transition-colors",
                    st.isEnabled
                      ? "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                      : "border-slate-200/70 bg-slate-50/70 opacity-80 dark:border-slate-800 dark:bg-slate-950"
                  )}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                          {item.titleAr}
                        </h3>
                        <p className="font-mono text-[10px] text-slate-400">
                          {item.key}
                        </p>
                      </div>
                      <Badge
                        variant={
                          item.locked ? "slate" : st.isEnabled ? "emerald" : "rose"
                        }
                      >
                        {item.locked ? "أساسي دائم" : st.isEnabled ? "مفعّل" : "موقوف"}
                      </Badge>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {item.descriptionAr}
                    </p>

                    {/* Branch Scope Picker */}
                    {st.isEnabled && branches.length > 0 && item.key !== "overview" ? (
                      <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                            نطاق التفعيل في الفروع:
                          </span>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleSaveSingleModule(item.key, true, [])}
                            className={cn(
                              "rounded px-1.5 py-0.5 text-[10px] font-bold",
                              isAllBranches
                                ? "bg-indigo-700 text-white"
                                : "bg-white text-slate-600 ring-1 ring-slate-200"
                            )}
                          >
                            جميع الفروع
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {branches.map((br) => {
                            const checked = st.allowedBranchIds.includes(br.id);
                            return (
                              <button
                                key={br.id}
                                type="button"
                                disabled={isPending}
                                onClick={() => {
                                  const nextIds = checked
                                    ? st.allowedBranchIds.filter((x) => x !== br.id)
                                    : [...st.allowedBranchIds, br.id];
                                  handleSaveSingleModule(item.key, true, nextIds);
                                }}
                                className={cn(
                                  "rounded-lg px-2 py-0.5 text-[10px] font-semibold transition-colors",
                                  checked
                                    ? "bg-emerald-600 text-white"
                                    : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
                                )}
                              >
                                {br.name_ar ?? br.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                    <span className="text-[11px] font-medium text-slate-500">
                      {!st.isEnabled
                        ? "موقوف عن الشركة"
                        : isAllBranches
                          ? "متاح لكل الفروع"
                          : `مخصص لـ ${st.allowedBranchIds.length} فرع`}
                    </span>

                    {item.locked ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                        <Lock className="h-3 w-3" />
                        <span>إلزامي</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() =>
                          handleSaveSingleModule(
                            item.key,
                            !st.isEnabled,
                            st.allowedBranchIds
                          )
                        }
                        className={cn(
                          "inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors",
                          st.isEnabled
                            ? "border border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
                            : "bg-indigo-700 text-white hover:bg-indigo-800"
                        )}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{st.isEnabled ? "إيقاف" : "تفعيل"}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* TAB 5: USERS, BRANCH SCOPE & GRANULAR ROLE PERMISSIONS */}
      {tab === "users" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Add / Invite Member */}
            <Card className="lg:col-span-5">
              <CardHeader
                title="إضافة أو دعوة مستخدم للشركة"
                subtitle="ربط فوري لحساب موجود، أو إنشاء حساب/دعوة آمنة مع تحديد الدور والفروع"
                action={<UserPlus className="h-4 w-4 text-indigo-600" />}
              />
              <form onSubmit={handleAddMember} className="space-y-3 p-5">
                {createdInviteToken ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                    <p className="font-bold">تم إنشاء رابط الدعوة الآمن للمستخدم:</p>
                    <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-white p-2 font-mono text-[11px]" dir="ltr">
                      <span className="truncate">/invite/{createdInviteToken}</span>
                      <button
                        type="button"
                        onClick={() => {
                          const url = `${window.location.origin}/invite/${createdInviteToken}`;
                          navigator.clipboard.writeText(url);
                          pushToast({ title: "تم النسخ", description: url, variant: "success" });
                        }}
                        className="shrink-0 text-indigo-700"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : null}

                <div>
                  <label className="mb-1 block text-xs font-semibold">البريد الإلكتروني *</label>
                  <input
                    type="email"
                    required
                    dir="ltr"
                    value={newUserEmail}
                    onChange={(e) => setNewUserEmail(e.target.value)}
                    placeholder="user@company.com"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">الاسم الكامل</label>
                    <input
                      type="text"
                      value={newUserFullName}
                      onChange={(e) => setNewUserFullName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">كلمة مرور مبدئية (اختياري)</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={newUserPassword}
                      onChange={(e) => setNewUserPassword(e.target.value)}
                      placeholder="اختياري"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">الدور الوظيفي</label>
                  <select
                    value={newUserRoleId}
                    onChange={(e) => setNewUserRoleId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name_ar} ({r.permissions.length} صلاحية)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">نطاق الفروع المسموحة للمستخدم</label>
                  <select
                    value={newUserScope}
                    onChange={(e) => setNewUserScope(e.target.value as BranchScope)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="all">جميع فروع الشركة</option>
                    <option value="assigned">فروع محددة فقط</option>
                  </select>
                </div>

                {newUserScope === "assigned" ? (
                  <div className="space-y-1.5 rounded-lg border border-slate-200 p-2.5 dark:border-slate-700">
                    <p className="text-[11px] font-semibold">اختر الفروع:</p>
                    <div className="flex flex-wrap gap-2">
                      {branches.map((b) => {
                        const checked = newUserBranchIds.includes(b.id);
                        return (
                          <label key={b.id} className="flex items-center gap-1 text-xs">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setNewUserBranchIds((prev) => [...prev, b.id]);
                                } else {
                                  setNewUserBranchIds((prev) => prev.filter((x) => x !== b.id));
                                }
                              }}
                            />
                            <span>{b.name_ar ?? b.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={isPending}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  <span>{isPending ? "جارٍ التنفيذ..." : "إضافة / دعوة المستخدم"}</span>
                </button>
              </form>
            </Card>

            {/* Current Members & Pending Invites */}
            <Card className="lg:col-span-7">
              <CardHeader
                title="قائمة مستخدمي الشركة وصلاحيات فروعهم"
                subtitle={`الإجمالي: ${members.length} / ${maxUsers} مستخدم`}
              />
              <div className="divide-y divide-slate-100 p-4 dark:divide-slate-800">
                {members.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">
                    لا يوجد مستخدمون مفعلون بعد.
                  </p>
                ) : (
                  members.map((m) => (
                    <div key={m.id} className="space-y-2 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                              {m.full_name}
                            </p>
                            <Badge variant={m.status === "active" ? "emerald" : "rose"}>
                              {m.status === "active" ? "نشط" : "موقوف"}
                            </Badge>
                            <Badge variant="brand">{m.role_name_ar}</Badge>
                          </div>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500" dir="ltr">
                            {m.email}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            النطاق:{" "}
                            {m.branch_scope === "all"
                              ? "جميع الفروع"
                              : `فروع محددة (${m.assigned_branch_ids.length})`}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setEditingMember(m);
                            setEditMemRoleId(m.role_id);
                            setEditMemScope(m.branch_scope);
                            setEditMemBranches(m.assigned_branch_ids);
                            setEditMemStatus(m.status === "suspended" ? "suspended" : "active");
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>تعديل الدور والفروع</span>
                        </button>
                      </div>

                      {editingMember?.id === m.id ? (
                        <form
                          onSubmit={handleSaveEditedMember}
                          className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 dark:border-indigo-900 dark:bg-indigo-950/30"
                        >
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold">الدور الوظيفي</label>
                              <select
                                value={editMemRoleId}
                                onChange={(e) => setEditMemRoleId(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                              >
                                {roles.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.name_ar}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold">نطاق الفروع</label>
                              <select
                                value={editMemScope}
                                onChange={(e) => setEditMemScope(e.target.value as BranchScope)}
                                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                              >
                                <option value="all">جميع الفروع</option>
                                <option value="assigned">فروع محددة</option>
                              </select>
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold">الحالة</label>
                              <select
                                value={editMemStatus}
                                onChange={(e) =>
                                  setEditMemStatus(e.target.value as "active" | "suspended")
                                }
                                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                              >
                                <option value="active">نشط</option>
                                <option value="suspended">موقوف</option>
                              </select>
                            </div>
                          </div>

                          {editMemScope === "assigned" ? (
                            <div className="flex flex-wrap gap-2">
                              {branches.map((b) => {
                                const checked = editMemBranches.includes(b.id);
                                return (
                                  <label key={b.id} className="flex items-center gap-1 text-xs">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setEditMemBranches((prev) => [...prev, b.id]);
                                        } else {
                                          setEditMemBranches((prev) =>
                                            prev.filter((x) => x !== b.id)
                                          );
                                        }
                                      }}
                                    />
                                    <span>{b.name_ar ?? b.name}</span>
                                  </label>
                                );
                              })}
                            </div>
                          ) : null}

                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingMember(null)}
                              className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs"
                            >
                              إلغاء
                            </button>
                            <button
                              type="submit"
                              disabled={isPending}
                              className="rounded-lg bg-indigo-700 px-3 py-1 text-xs font-bold text-white"
                            >
                              حفظ التعديلات
                            </button>
                          </div>
                        </form>
                      ) : null}
                    </div>
                  ))
                )}

                {invitations.length > 0 ? (
                  <div className="pt-4">
                    <p className="mb-2 text-xs font-bold text-slate-600 dark:text-slate-300">
                      الدعوات الصادرة ({invitations.length})
                    </p>
                    <div className="space-y-1.5">
                      {invitations.slice(0, 8).map((inv) => (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs dark:bg-slate-800/60"
                        >
                          <span className="font-mono" dir="ltr">
                            {inv.email}
                          </span>
                          <div className="flex items-center gap-2">
                            <span>{inv.role_name_ar ?? "دور"}</span>
                            <Badge variant={inv.status === "accepted" ? "emerald" : "amber"}>
                              {inv.status}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </Card>
          </div>

          {/* Granular Role & Per-User Permission Matrix */}
          <Card>
            <CardHeader
              title="مصفوفة صلاحيات الأدوار وتفصيل صلاحية كل مستخدم (RBAC Matrix)"
              subtitle="عدّل صلاحيات أي دور قائم أو أنشئ دورًا مخصصًا لمستخدم معيّن وعيّنه له"
              action={<KeyRound className="h-4 w-4 text-indigo-600" />}
            />
            <form onSubmit={handleSaveRolePermissions} className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold">اختر الدور أو أنشئ مخصصًا</label>
                  <select
                    value={selectedRoleId}
                    onChange={(e) => handleSelectRoleForEdit(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name_ar} {r.is_system ? "(قياسي)" : "(مخصص)"}
                      </option>
                    ))}
                    <option value="new">+ إنشاء دور بصلاحيات مخصصة</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">اسم الدور (عربي)</label>
                  <input
                    type="text"
                    required
                    value={roleNameAr}
                    onChange={(e) => setRoleNameAr(e.target.value)}
                    placeholder="مثال: مشرف فرع التجمع"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">الوصف</label>
                  <input
                    type="text"
                    value={roleDescAr}
                    onChange={(e) => setRoleDescAr(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={isPending}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>حفظ مصفوفة الصلاحيات ({rolePerms.length})</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {Object.entries(permissionsByModule).map(([modName, perms]) => (
                  <div
                    key={modName}
                    className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50"
                  >
                    <div className="mb-2 flex items-center justify-between border-b border-slate-200 pb-1.5 dark:border-slate-800">
                      <span className="font-mono text-xs font-extrabold uppercase text-indigo-700 dark:text-indigo-300">
                        {modName}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const keys = perms.map((p) => p.key);
                          const allSelected = keys.every((k) => rolePerms.includes(k));
                          if (allSelected) {
                            setRolePerms((prev) => prev.filter((k) => !keys.includes(k)));
                          } else {
                            setRolePerms((prev) => Array.from(new Set([...prev, ...keys])));
                          }
                        }}
                        className="text-[10px] font-bold text-slate-500 hover:text-indigo-700"
                      >
                        تحديد/إلغاء الكل
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {perms.map((p) => {
                        const checked = rolePerms.includes(p.key);
                        return (
                          <label
                            key={p.key}
                            className="flex cursor-pointer items-start gap-2 text-xs"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setRolePerms((prev) => Array.from(new Set([...prev, p.key])));
                                } else {
                                  setRolePerms((prev) => prev.filter((x) => x !== p.key));
                                }
                              }}
                              className="mt-0.5"
                            />
                            <div>
                              <p className="font-semibold text-slate-800 dark:text-slate-200">
                                {p.description_ar}
                              </p>
                              <p className="font-mono text-[10px] text-slate-400">{p.key}</p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </form>
          </Card>
        </div>
      ) : null}

      {/* TAB 6: CONTRACTS */}
      {tab === "contracts" ? (
        <Card>
          <CardHeader
            title={`العقود الرسمية لشركة ${tenant.name}`}
            subtitle="عقود الترخيص والاشتراك المصممة بين MS.HUB Digital والشركة المشتركة"
            action={
              <Link
                href={`/platform/contracts?tenant=${tenant.id}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>تصميم عقد جديد</span>
              </Link>
            }
          />
          <div className="divide-y divide-slate-100 p-5 dark:divide-slate-800">
            {contracts.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                <p>لا توجد عقود محفوظة لهذه الشركة حتى الآن.</p>
                <Link
                  href={`/platform/contracts?tenant=${tenant.id}`}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#F06A4E] px-4 py-2 text-xs font-bold text-white"
                >
                  <FileText className="h-4 w-4" />
                  <span>فتح مصمم العقود لإنشاء أول عقد</span>
                </Link>
              </div>
            ) : (
              contracts.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-indigo-700">
                        {c.contract_number}
                      </span>
                      <Badge variant={c.status === "signed" ? "emerald" : "brand"}>
                        {c.status}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                      {c.title_ar}
                    </p>
                    <p className="text-xs text-slate-500">
                      من {c.start_date} إلى {c.end_date ?? "تجديد تلقائي"} • الإجمالي:{" "}
                      <strong>{formatMoney(c.total_amount, c.currency_code)}</strong>
                    </p>
                  </div>
                  <Link
                    href={`/platform/contracts?tenant=${tenant.id}&contract=${c.id}`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>معاينة وطباعة A4</span>
                  </Link>
                </div>
              ))
            )}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
