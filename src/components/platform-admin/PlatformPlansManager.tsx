"use client";

import { useState, useTransition } from "react";
import {
  Activity,
  AlertTriangle,
  CreditCard,
  Edit3,
  History,
  Plus,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  runPlatformDunningSweepAction,
  upsertSubscriptionPlanAction,
} from "@/app/actions/platform-admin";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { formatMoney } from "@/lib/accounting/format";
import type {
  PlatformAdminRole,
  PlatformBillingOverviewMetrics,
  PlatformSubscriptionInvoiceRecord,
  PlatformTenantUsageRow,
  PlatformWebhookEventRecord,
  SubscriptionEventRecord,
  SubscriptionPlanRecord,
  SubscriptionPlanVersionRecord,
} from "@/types";

const MODULE_OPTIONS: Array<{ key: string; label: string; locked?: boolean }> = [
  { key: "overview", label: "نظرة عامة", locked: true },
  { key: "accounting", label: "المحاسبة والأستاذ العام", locked: true },
  { key: "treasury", label: "الخزائن والبنوك" },
  { key: "sales", label: "المبيعات وأوامر البيع" },
  { key: "purchases", label: "المشتريات والاستلام" },
  { key: "inventory", label: "المخزون والمستودعات" },
  { key: "pos", label: "نقاط البيع (POS)" },
  { key: "expenses", label: "المصروفات والعهد" },
  { key: "crm", label: "إدارة العملاء (CRM)" },
  { key: "hr", label: "الموارد البشرية" },
  { key: "approvals", label: "الاعتمادات" },
  { key: "reports", label: "التقارير المالية (IFRS)" },
  { key: "ai_center", label: "الذكاء الاصطناعي" },
  { key: "payroll", label: "الرواتب (متقدم)" },
  { key: "fixed_assets", label: "الأصول الثابتة (متقدم)" },
  { key: "manufacturing", label: "التصنيع (متقدم)" },
];

const INVOICE_STATUS_META: Record<
  PlatformSubscriptionInvoiceRecord["status"],
  { label: string; variant: BadgeVariant }
> = {
  draft: { label: "مسودة", variant: "slate" },
  open: { label: "بانتظار السداد", variant: "amber" },
  paid: { label: "مدفوعة", variant: "emerald" },
  failed: { label: "فشلت", variant: "rose" },
  void: { label: "ملغاة", variant: "slate" },
  refunded: { label: "مستردة", variant: "slate" },
};

const WEBHOOK_STATUS_META: Record<
  PlatformWebhookEventRecord["processing_status"],
  { label: string; variant: BadgeVariant }
> = {
  processed: { label: "مُعالج", variant: "emerald" },
  duplicate_ignored: { label: "مكرر (Idempotent)", variant: "slate" },
  rejected_signature: { label: "توقيع مرفوض (401)", variant: "rose" },
  ignored_stale: { label: "متأخر (مُهمل)", variant: "amber" },
  failed: { label: "خطأ", variant: "rose" },
};

interface PlatformPlansManagerProps {
  adminRole: PlatformAdminRole;
  plans: SubscriptionPlanRecord[];
  versions: SubscriptionPlanVersionRecord[];
  invoices: PlatformSubscriptionInvoiceRecord[];
  webhookEvents: PlatformWebhookEventRecord[];
  overview: PlatformBillingOverviewMetrics | null;
  usageRows: PlatformTenantUsageRow[];
  subscriptionEvents: SubscriptionEventRecord[];
}

export function PlatformPlansManager({
  adminRole,
  plans,
  versions,
  invoices,
  webhookEvents,
  overview,
  usageRows,
  subscriptionEvents,
}: PlatformPlansManagerProps) {
  const canEditPlans =
    adminRole === "super_admin" || adminRole === "billing_admin";

  const [tab, setTab] = useState<
    "catalog" | "versions" | "invoices" | "webhooks" | "events"
  >("catalog");
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    status: "success" | "error";
    message: string;
  } | null>(null);

  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [descriptionAr, setDescriptionAr] = useState("");
  const [monthlyPriceEgp, setMonthlyPriceEgp] = useState(950);
  const [annualPriceEgp, setAnnualPriceEgp] = useState(9500);
  const [currencyCode, setCurrencyCode] = useState("EGP");
  const [billingInterval, setBillingInterval] = useState<"monthly" | "annual">(
    "monthly"
  );
  const [trialDays, setTrialDays] = useState(14);
  const [gracePeriodDays, setGracePeriodDays] = useState(7);
  const [maxBranches, setMaxBranches] = useState(3);
  const [maxUsers, setMaxUsers] = useState(15);
  const [allowedModules, setAllowedModules] = useState<string[]>([
    "overview",
    "accounting",
    "treasury",
    "sales",
    "purchases",
    "inventory",
    "expenses",
    "reports",
  ]);
  const [isActive, setIsActive] = useState(true);
  const [changeReason, setChangeReason] = useState("");

  const tenantCountsByPlan = new Map<
    string,
    { total: number; active: number; trial: number }
  >();
  for (const row of usageRows) {
    if (!row.plan_id) continue;
    const prev = tenantCountsByPlan.get(row.plan_id) ?? {
      total: 0,
      active: 0,
      trial: 0,
    };
    prev.total += 1;
    if (row.subscription_status === "active") prev.active += 1;
    if (row.subscription_status === "trial") prev.trial += 1;
    tenantCountsByPlan.set(row.plan_id, prev);
  }

  const openCreateEditor = () => {
    setEditingPlanId(null);
    setCode("");
    setName("");
    setNameAr("");
    setDescriptionAr("");
    setMonthlyPriceEgp(1500);
    setAnnualPriceEgp(15000);
    setCurrencyCode("EGP");
    setBillingInterval("monthly");
    setTrialDays(14);
    setGracePeriodDays(7);
    setMaxBranches(3);
    setMaxUsers(15);
    setAllowedModules([
      "overview",
      "accounting",
      "treasury",
      "sales",
      "purchases",
      "inventory",
      "expenses",
      "reports",
    ]);
    setIsActive(true);
    setChangeReason("إنشاء باقة جديدة في كتالوج المنصة");
    setEditorOpen(true);
  };

  const openEditEditor = (plan: SubscriptionPlanRecord) => {
    setEditingPlanId(plan.id);
    setCode(plan.code);
    setName(plan.name);
    setNameAr(plan.name_ar);
    setDescriptionAr(plan.description_ar ?? "");
    setMonthlyPriceEgp(Number(plan.monthly_price_egp ?? 0));
    setAnnualPriceEgp(Number(plan.annual_price_egp ?? 0));
    setCurrencyCode(plan.currency_code ?? "EGP");
    setBillingInterval(plan.billing_interval ?? "monthly");
    setTrialDays(Number(plan.trial_days ?? 14));
    setGracePeriodDays(Number(plan.grace_period_days ?? 7));
    setMaxBranches(Number(plan.max_branches ?? 1));
    setMaxUsers(Number(plan.max_users ?? 5));
    setAllowedModules(
      plan.allowed_modules && plan.allowed_modules.length > 0
        ? plan.allowed_modules
        : ["overview", "accounting"]
    );
    setIsActive(plan.is_active);
    setChangeReason("");
    setEditorOpen(true);
  };

  const toggleModule = (key: string) => {
    if (key === "overview" || key === "accounting") return;
    setAllowedModules((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const handleSavePlan = () => {
    startTransition(async () => {
      const res = await upsertSubscriptionPlanAction({
        planId: editingPlanId,
        code,
        name,
        nameAr,
        descriptionAr,
        monthlyPriceEgp,
        annualPriceEgp,
        currencyCode,
        billingInterval,
        trialDays,
        gracePeriodDays,
        maxBranches,
        maxUsers,
        allowedModules,
        isActive,
        changeReason,
      });
      setFeedback({
        status: res.status === "success" ? "success" : "error",
        message: res.message ?? "",
      });
      if (res.status === "success") {
        setEditorOpen(false);
      }
    });
  };

  const handleDunningSweep = () => {
    startTransition(async () => {
      const res = await runPlatformDunningSweepAction();
      setFeedback({
        status: res.status === "success" ? "success" : "error",
        message: res.message ?? "",
      });
    });
  };

  return (
    <div className="space-y-6">
      {feedback ? (
        <div
          role="status"
          className={
            feedback.status === "success"
              ? "rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800"
              : "rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700"
          }
        >
          {feedback.message}
        </div>
      ) : null}

      {/* Revenue, Collections, Dunning & Security Overview */}
      {overview ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card className="p-4">
            <p className="text-xs text-slate-500">الإيراد الشهري المتكرر (MRR)</p>
            <p className="mt-1.5 font-mono text-xl font-bold text-slate-900 tabular-nums">
              {formatMoney(overview.mrr_egp)} EGP
            </p>
            <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
              ARR السنوي: {formatMoney(overview.arr_egp)} EGP
            </p>
          </Card>

          <Card className="p-4">
            <p className="text-xs text-slate-500">التحصيل خلال آخر 30 يومًا</p>
            <p className="mt-1.5 font-mono text-xl font-bold text-emerald-700 tabular-nums">
              {formatMoney(overview.collected_30d_egp)} EGP
            </p>
            <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
              الإجمالي التراكمي: {formatMoney(overview.total_collected_egp)} EGP
            </p>
          </Card>

          <Card className="p-4">
            <p className="text-xs text-slate-500">فواتير مفتوحة ومتابعة التحصيل</p>
            <p className="mt-1.5 font-mono text-xl font-bold text-amber-700 tabular-nums">
              {overview.open_invoices_count} مفتوحة / {overview.dunning_tenants_count} مهلة
            </p>
            <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
              موقوف: {overview.suspended_tenants_count} • ملغى: {overview.canceled_tenants_count}
            </p>
          </Card>

          <Card className="p-4">
            <p className="text-xs text-slate-500">أمان Webhooks (HMAC)</p>
            <p className="mt-1.5 font-mono text-xl font-bold text-indigo-700 tabular-nums">
              {overview.processed_webhooks_count} مُعالج
            </p>
            <p className="mt-1 text-[11px] text-rose-600 tabular-nums">
              {overview.invalid_webhooks_count} محاولة بتوقيع غير صالح مرفوضة
            </p>
          </Card>
        </div>
      ) : null}

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
          {[
            { id: "catalog", label: `الباقات (${plans.length})`, icon: CreditCard },
            { id: "versions", label: `تاريخ الأسعار (${versions.length})`, icon: History },
            { id: "invoices", label: `فواتير المنصة (${invoices.length})`, icon: Receipt },
            { id: "webhooks", label: `سجل Webhooks (${webhookEvents.length})`, icon: ShieldCheck },
            { id: "events", label: `أحداث الاشتراكات (${subscriptionEvents.length})`, icon: Activity },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  tab === item.id
                    ? "bg-indigo-700 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEditPlans ? (
            <>
              <button
                type="button"
                disabled={isPending}
                onClick={handleDunningSweep}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>فحص تعليق انتهاء مهلة السماح</span>
              </button>
              <button
                type="button"
                onClick={openCreateEditor}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة باقة جديدة</span>
              </button>
            </>
          ) : (
            <Badge variant="amber">وضع عرض فقط ({adminRole})</Badge>
          )}
        </div>
      </div>

      {/* Plan Create/Edit Drawer */}
      {editorOpen && canEditPlans ? (
        <Card className="border-indigo-300">
          <CardHeader
            title={
              editingPlanId
                ? `تعديل الباقة (${code}) — يُنشئ إصدار تسعير جديد دون المساس بالمشتركين الحاليين`
                : "إضافة باقة اشتراك جديدة إلى كتالوج MK ERP"
            }
            subtitle="تعديلات الأسعار تنطبق على المشتركين الجدد والترقيات فقط (Price Lock Protection)"
            action={
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            }
          />
          <div className="space-y-4 p-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  الكود البرمجي (Code)
                </label>
                <input
                  type="text"
                  dir="ltr"
                  disabled={Boolean(editingPlanId)}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="scale_pro"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  الاسم بالعربية
                </label>
                <input
                  type="text"
                  value={nameAr}
                  onChange={(e) => setNameAr(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  الاسم بالإنجليزية
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  الحالة في الكتالوج
                </label>
                <select
                  value={isActive ? "true" : "false"}
                  onChange={(e) => setIsActive(e.target.value === "true")}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="true">نشطة ومتاحة للاشتراك</option>
                  <option value="false">موقوفة عن المشتركين الجدد</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  السعر الشهري ({currencyCode})
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={monthlyPriceEgp}
                  onChange={(e) => setMonthlyPriceEgp(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  السعر السنوي ({currencyCode})
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={annualPriceEgp}
                  onChange={(e) => setAnnualPriceEgp(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  حد الفروع
                </label>
                <input
                  type="number"
                  min={1}
                  value={maxBranches}
                  onChange={(e) => setMaxBranches(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  حد المستخدمين
                </label>
                <input
                  type="number"
                  min={1}
                  value={maxUsers}
                  onChange={(e) => setMaxUsers(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  أيام التجربة
                </label>
                <input
                  type="number"
                  min={0}
                  value={trialDays}
                  onChange={(e) => setTrialDays(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  مهلة السماح (أيام)
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={gracePeriodDays}
                  onChange={(e) => setGracePeriodDays(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-slate-700">
                الوحدات المسموح بتفعيلها ضمن الباقة (Entitlements)
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {MODULE_OPTIONS.map((mod) => {
                  const checked = allowedModules.includes(mod.key);
                  return (
                    <label
                      key={mod.key}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                        checked
                          ? "border-indigo-300 bg-indigo-50/70 text-indigo-900"
                          : "border-slate-200 bg-white text-slate-600"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={mod.locked}
                        onChange={() => toggleModule(mod.key)}
                      />
                      <span>{mod.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  وصف الباقة
                </label>
                <input
                  type="text"
                  value={descriptionAr}
                  onChange={(e) => setDescriptionAr(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  سبب تعديل الإصدار / السعر (يُسجّل في سجل التدقيق)
                </label>
                <input
                  type="text"
                  value={changeReason}
                  onChange={(e) => setChangeReason(e.target.value)}
                  placeholder="مثال: تحديث تسعير الربع السنوي وإضافة وحدة الذكاء الاصطناعي"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={handleSavePlan}
                className="rounded-lg bg-indigo-700 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                {isPending ? "جاري الحفظ..." : "حفظ الباقة وإصدار النسخة"}
              </button>
            </div>
          </div>
        </Card>
      ) : null}

      {/* TAB 1: Plans Catalog */}
      {tab === "catalog" ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {plans.map((plan) => {
            const counts = tenantCountsByPlan.get(plan.id) ?? {
              total: 0,
              active: 0,
              trial: 0,
            };
            return (
              <Card key={plan.id}>
                <CardHeader
                  title={plan.name_ar}
                  subtitle={`${plan.name} • v${plan.version_number ?? 1}`}
                  action={
                    <div className="flex items-center gap-1.5">
                      <Badge variant={plan.is_active ? "brand" : "slate"}>
                        {plan.code}
                      </Badge>
                      {canEditPlans ? (
                        <button
                          type="button"
                          onClick={() => openEditEditor(plan)}
                          aria-label={`تعديل باقة ${plan.name_ar}`}
                          className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-indigo-700"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  }
                />
                <div className="space-y-3 p-5 text-sm">
                  {plan.description_ar ? (
                    <p className="text-xs leading-relaxed text-slate-600">
                      {plan.description_ar}
                    </p>
                  ) : null}
                  <dl className="divide-y divide-slate-100 text-xs">
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">الشركات المشتركة</dt>
                      <dd className="font-mono font-bold text-indigo-700">
                        {counts.total} ({counts.active} نشط / {counts.trial} تجريبي)
                      </dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">السعر الشهري / السنوي</dt>
                      <dd className="font-mono font-bold text-slate-900">
                        {formatMoney(plan.monthly_price_egp)} /{" "}
                        {formatMoney(plan.annual_price_egp ?? 0)}{" "}
                        {plan.currency_code ?? "EGP"}
                      </dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">الفروع / المستخدمون</dt>
                      <dd className="font-mono font-bold text-slate-900">
                        {plan.max_branches} فروع • {plan.max_users} مستخدم
                      </dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">التجربة / مهلة السماح</dt>
                      <dd className="font-mono font-bold text-slate-900">
                        {plan.trial_days} يوم • {plan.grace_period_days ?? 7} يوم
                      </dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-500">الوحدات المضمنة</dt>
                      <dd className="font-mono font-semibold text-slate-700">
                        {plan.allowed_modules?.length ?? 0} وحدة
                      </dd>
                    </div>
                  </dl>
                </div>
              </Card>
            );
          })}
        </div>
      ) : null}

      {/* TAB 2: Immutable Plan Version History */}
      {tab === "versions" ? (
        <Card>
          <CardHeader
            title="سجل إصدارات وتعديلات أسعار الباقات"
            subtitle="سجل غير قابل للتعديل يضمن بقاء المشتركين القدامى على أسعار عقودهم عند تغيير التسعير"
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="px-4 py-3">الباقة / الإصدار</th>
                  <th className="px-4 py-3">الشهري</th>
                  <th className="px-4 py-3">السنوي</th>
                  <th className="px-4 py-3">الحدود</th>
                  <th className="px-4 py-3">سبب التغيير</th>
                  <th className="px-4 py-3">ساري من</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {versions.map((v) => (
                  <tr key={v.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {v.plan_name_ar ?? v.plan_code}{" "}
                      <Badge variant="brand">v{v.version_number}</Badge>
                    </td>
                    <td className="px-4 py-3 font-mono font-bold">
                      {formatMoney(v.monthly_price_egp)} {v.currency_code}
                    </td>
                    <td className="px-4 py-3 font-mono font-bold">
                      {formatMoney(v.annual_price_egp)} {v.currency_code}
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {v.max_branches} فروع / {v.max_users} مستخدم
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {v.change_reason ?? "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-500">
                      {new Date(v.effective_from).toLocaleString("ar-EG")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {/* TAB 3: Platform Subscription Invoices */}
      {tab === "invoices" ? (
        <Card>
          <CardHeader
            title="فواتير اشتراكات المنصة"
            subtitle="تتبع الفواتير المصدرة والمدفوعة والمتعثرة بدون كشف أي أسرار دفع"
          />
          {invoices.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              لا توجد فواتير اشتراك مصدرة حتى الآن.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <th className="px-4 py-3">رقم الفاتورة</th>
                    <th className="px-4 py-3">الشركة</th>
                    <th className="px-4 py-3">الباقة والدورة</th>
                    <th className="px-4 py-3">خصم تسوية</th>
                    <th className="px-4 py-3">الإجمالي</th>
                    <th className="px-4 py-3">الحالة</th>
                    <th className="px-4 py-3">تاريخ الإصدار</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoices.map((inv) => {
                    const meta = INVOICE_STATUS_META[inv.status];
                    return (
                      <tr key={inv.id}>
                        <td className="px-4 py-3 font-mono font-bold text-slate-900">
                          {inv.invoice_number}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-800">
                          {inv.tenant_name ?? inv.tenant_id}
                        </td>
                        <td className="px-4 py-3">
                          {inv.plan_name_ar ?? "—"} ({inv.billing_cycle})
                        </td>
                        <td className="px-4 py-3 font-mono text-emerald-700">
                          {formatMoney(inv.credit_applied_amount)}
                        </td>
                        <td className="px-4 py-3 font-mono font-bold">
                          {formatMoney(inv.total_amount)} {inv.currency_code}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={meta.variant}>{meta.label}</Badge>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-500">
                          {new Date(inv.created_at).toLocaleDateString("ar-EG")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {/* TAB 4: Payment Webhook & Security Events */}
      {tab === "webhooks" ? (
        <Card>
          <CardHeader
            title="سجل بوابات الدفع والتحقق من التوقيعات (Webhooks & Security)"
            subtitle="عرض أحداث الدفع الموقعة ومحاولات التوقيع المرفوضة والرسائل المكررة (Idempotency)"
            action={<ShieldAlert className="h-4 w-4 text-indigo-600" />}
          />
          {webhookEvents.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              لم تصل أي أحداث Webhook بعد.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <th className="px-4 py-3">المعرّف (Event ID)</th>
                    <th className="px-4 py-3">المزود / النوع</th>
                    <th className="px-4 py-3">التوقيع</th>
                    <th className="px-4 py-3">النتيجة</th>
                    <th className="px-4 py-3">ملاحظة</th>
                    <th className="px-4 py-3">الوقت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {webhookEvents.map((ev) => {
                    const meta = WEBHOOK_STATUS_META[ev.processing_status];
                    return (
                      <tr key={ev.id}>
                        <td className="px-4 py-3 font-mono text-slate-900">
                          {ev.provider_event_id}
                        </td>
                        <td className="px-4 py-3 font-mono">
                          {ev.provider} • {ev.event_type}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={ev.signature_valid ? "emerald" : "rose"}>
                            {ev.signature_valid ? "صالح HMAC" : "مرفوض"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={meta.variant}>{meta.label}</Badge>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {ev.error_message ?? "—"}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-500">
                          {new Date(ev.processed_at).toLocaleString("ar-EG")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {/* TAB 5: Subscription Lifecycle Events */}
      {tab === "events" ? (
        <Card>
          <CardHeader
            title="سجل تغييرات الباقات والاشتراكات"
            subtitle="آخر أحداث الاشتراك المسجلة على مستوى منصة MK ERP"
          />
          {subscriptionEvents.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              لا توجد أحداث مسجلة بعد.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <th className="px-5 py-3">الشركة</th>
                    <th className="px-4 py-3">الحدث</th>
                    <th className="px-4 py-3">الباقة</th>
                    <th className="px-4 py-3">الانتقال</th>
                    <th className="px-4 py-3">الحدود</th>
                    <th className="px-5 py-3">التاريخ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {subscriptionEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="px-5 py-3 font-semibold text-slate-900">
                        {ev.tenant_name}
                      </td>
                      <td className="px-4 py-3 font-mono text-indigo-700">
                        {ev.event_type}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {ev.plan_name_ar ?? "—"}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600">
                        {ev.previous_status ? `${ev.previous_status} → ` : ""}
                        {ev.new_status ?? "—"}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700">
                        {ev.max_branches_snapshot ?? "-"} فروع /{" "}
                        {ev.max_users_snapshot ?? "-"} مستخدم
                      </td>
                      <td className="px-5 py-3 font-mono text-slate-500">
                        {new Date(ev.created_at).toLocaleDateString("ar-EG")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {overview && overview.dunning_tenants_count > 0 ? (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            توجد {overview.dunning_tenants_count} شركة حاليًا في مرحلة متأخرات أو مهلة سماح، ويمكنك تشغيل فحص التعليق التلقائي أعلاه عند انتهاء المهلة.
          </span>
        </div>
      ) : null}
    </div>
  );
}
