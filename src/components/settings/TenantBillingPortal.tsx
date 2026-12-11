"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Ban,
  CalendarClock,
  Check,
  CheckCircle2,
  CreditCard,
  Layers,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import {
  cancelSubscriptionAction,
  completeSandboxCheckoutAction,
  previewPlanChangeAction,
  reactivateSubscriptionAction,
  simulateSubscriptionLifecycleEventAction,
  startSandboxCheckoutAction,
} from "@/app/actions/billing";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  BillingCycle,
  PlatformSubscriptionInvoiceRecord,
  ProrationPreviewResult,
  SubscriptionStatus,
  TenantBillingPortalData,
  TenantRecord,
} from "@/types";

const SUB_STATUS_META: Record<
  SubscriptionStatus,
  { label: string; variant: BadgeVariant }
> = {
  trial: { label: "فترة تجريبية", variant: "amber" },
  active: { label: "اشتراك نشط", variant: "emerald" },
  past_due: { label: "متأخر السداد", variant: "amber" },
  grace_period: { label: "مهلة سماح السداد", variant: "amber" },
  suspended: { label: "موقوف (قراءة وتصدير فقط)", variant: "rose" },
  canceled: { label: "ملغى (قراءة وتصدير فقط)", variant: "rose" },
  archived: { label: "مؤرشف", variant: "slate" },
};

const INV_STATUS_META: Record<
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

interface TenantBillingPortalProps {
  tenant: TenantRecord;
  data: TenantBillingPortalData;
  enabledModulesCount: number;
  canManageBilling: boolean;
  welcome?: boolean;
}

export function TenantBillingPortal({
  tenant,
  data,
  enabledModulesCount,
  canManageBilling,
  welcome = false,
}: TenantBillingPortalProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(
    tenant.billing_cycle ?? "monthly"
  );
  const [preview, setPreview] = useState<ProrationPreviewResult | null>(null);
  const [activeCheckout, setActiveCheckout] = useState<{
    checkout_session_id: string;
    invoice_id: string;
    invoice_number: string;
    total_amount: number;
    currency_code: string;
  } | null>(
    data.pendingSessions[0]
      ? {
          checkout_session_id: data.pendingSessions[0].id,
          invoice_id: data.pendingSessions[0].invoice_id,
          invoice_number: "جلسة مفتوحة",
          total_amount: data.pendingSessions[0].amount,
          currency_code: data.pendingSessions[0].currency_code,
        }
      : null
  );

  // PCI-safe masked card inputs ONLY (no PAN, no CVV)
  const [cardBrand, setCardBrand] = useState<
    "visa" | "mastercard" | "meeza" | "amex" | "other"
  >("visa");
  const [last4, setLast4] = useState("4242");
  const [expMonth, setExpMonth] = useState(12);
  const [expYear, setExpYear] = useState(2029);
  const [holderName, setHolderName] = useState(tenant.name);

  // Cancellation modal/drawer state
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelImmediate, setCancelImmediate] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  const statusMeta = SUB_STATUS_META[tenant.subscription_status];
  const defaultPm =
    data.paymentMethods.find((m) => m.is_default) ?? data.paymentMethods[0] ?? null;

  const handlePreviewPlan = (planId: string) => {
    startTransition(async () => {
      const res = await previewPlanChangeAction(planId, billingCycle);
      if (res.status === "success" && res.data) {
        setPreview(res.data);
      } else {
        pushToast({
          title: "تعذّر حساب الترقية",
          description: res.message,
          variant: "error",
        });
      }
    });
  };

  const handleStartCheckout = (planId: string) => {
    startTransition(async () => {
      const res = await startSandboxCheckoutAction({
        targetPlanId: planId,
        billingCycle,
        billingEmail: tenant.billing_email ?? undefined,
        billingPhone: tenant.billing_phone ?? undefined,
      });
      if (res.status === "success" && res.data) {
        setActiveCheckout(res.data);
        setPreview(null);
        pushToast({
          title: "تم فتح جلسة الدفع (Sandbox)",
          description: res.message,
          variant: "info",
        });
      } else {
        pushToast({
          title: "تعذّر بدء الدفع",
          description: res.message,
          variant: "error",
        });
      }
    });
  };

  const handleCompleteSandbox = (outcome: "success" | "fail") => {
    if (!activeCheckout) return;
    startTransition(async () => {
      const res = await completeSandboxCheckoutAction({
        checkoutSessionId: activeCheckout.checkout_session_id,
        invoiceId: activeCheckout.invoice_id,
        outcome,
        cardBrand,
        last4,
        expMonth,
        expYear,
        holderName,
      });
      pushToast({
        title: outcome === "success" ? "تم السداد وتفعيل الباقة" : "تم تسجيل فشل السداد",
        description: res.message,
        variant: outcome === "success" ? "success" : "error",
      });
      if (outcome === "success" && res.status === "success") {
        setActiveCheckout(null);
      }
    });
  };

  const handleCancelSubscription = () => {
    startTransition(async () => {
      const res = await cancelSubscriptionAction({
        immediate: cancelImmediate,
        reason: cancelReason,
      });
      pushToast({
        title: res.status === "success" ? "تم تحديث الاشتراك" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "info" : "error",
      });
      if (res.status === "success") {
        setCancelOpen(false);
      }
    });
  };

  const handleReactivate = () => {
    startTransition(async () => {
      const res = await reactivateSubscriptionAction(billingCycle);
      if (res.status === "success") {
        if (
          res.data?.mode === "checkout_required" &&
          res.data.checkout_session_id &&
          res.data.invoice_id
        ) {
          setActiveCheckout({
            checkout_session_id: res.data.checkout_session_id,
            invoice_id: res.data.invoice_id,
            invoice_number: res.data.invoice_number ?? "SUB-REACTIVATE",
            total_amount: res.data.total_amount ?? 0,
            currency_code: tenant.currency_code || "EGP",
          });
        }
        pushToast({
          title: "إعادة تفعيل الاشتراك",
          description: res.message,
          variant: "success",
        });
      } else {
        pushToast({
          title: "تعذّرت إعادة التفعيل",
          description: res.message,
          variant: "error",
        });
      }
    });
  };

  const handleSimulateLifecycle = (
    ev: "payment_failed" | "grace_expired" | "subscription_renewed"
  ) => {
    startTransition(async () => {
      const res = await simulateSubscriptionLifecycleEventAction(ev);
      pushToast({
        title: "محاكاة دورة الاشتراك (Sandbox)",
        description: res.message,
        variant: res.status === "success" ? "info" : "error",
      });
    });
  };

  const invoiceColumns: DataTableColumn<PlatformSubscriptionInvoiceRecord>[] = [
    {
      id: "invoice_number",
      header: "رقم الفاتورة",
      accessor: (r) => r.invoice_number,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
            {r.invoice_number}
          </p>
          <p className="text-[11px] text-slate-500">
            {r.plan_name_ar ?? "—"} (v{r.plan_version})
          </p>
        </div>
      ),
    },
    {
      id: "period",
      header: "فترة الخدمة",
      accessor: (r) => r.period_start,
      render: (r) => (
        <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
          {new Date(r.period_start).toLocaleDateString("ar-EG")} →{" "}
          {new Date(r.period_end).toLocaleDateString("ar-EG")}
        </span>
      ),
    },
    {
      id: "amounts",
      header: "الصافي / الضريبة / الإجمالي",
      accessor: (r) => r.total_amount,
      sortable: true,
      render: (r) => (
        <div className="font-mono text-xs tabular-nums">
          <p className="font-bold text-slate-900 dark:text-slate-100">
            {formatMoney(r.total_amount)} {r.currency_code}
          </p>
          {r.credit_applied_amount > 0 ? (
            <p className="text-[11px] text-emerald-700">
              تسوية مخصومة: -{formatMoney(r.credit_applied_amount)}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => r.status,
      sortable: true,
      render: (r) => {
        const meta = INV_STATUS_META[r.status];
        return <Badge variant={meta.variant}>{meta.label}</Badge>;
      },
    },
    {
      id: "ref",
      header: "المرجع / السداد",
      accessor: (r) => r.provider_reference ?? "",
      render: (r) => (
        <span className="font-mono text-[11px] text-slate-500">
          {r.paid_at
            ? `${new Date(r.paid_at).toLocaleDateString("ar-EG")} (${r.provider_reference ?? r.provider})`
            : r.provider}
        </span>
      ),
    },
  ];

  const branchPct = Math.min(
    100,
    Math.round((data.usedBranches / Math.max(1, tenant.max_branches)) * 100)
  );
  const userPct = Math.min(
    100,
    Math.round((data.usedUsers / Math.max(1, tenant.max_users)) * 100)
  );

  return (
    <div className="space-y-6">
      {welcome ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs text-brand-900 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-200">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-brand-600" />
            <span>
              <strong>مرحبًا بك في MK ERP!</strong> تم تأسيس شركتك في الفترة التجريبية. يمكنك متابعة الترقية أو استكمال الدفع التجريبي (Sandbox Checkout) أدناه في أي وقت.
            </span>
          </div>
          <Link href="/" className="font-semibold underline">
            الانتقال إلى لوحة التحكم
          </Link>
        </div>
      ) : null}

      {/* Current Subscription Summary + Quota Consumption */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader
            title={`الاشتراك الحالي: ${tenant.plan?.name_ar ?? "مخصصة"}`}
            subtitle={`دورة الفوترة: ${tenant.billing_cycle === "annual" ? "سنوية" : "شهرية"} • ${tenant.locked_price_egp != null ? `السعر المثبّت لعقدك: ${formatMoney(tenant.locked_price_egp)} EGP` : ""}`}
            action={<Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>}
          />
          <div className="space-y-4 p-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-[11px] text-slate-500">استهلاك الفروع</p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                  {data.usedBranches} / {tenant.max_branches}
                </p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full ${branchPct >= 90 ? "bg-rose-500" : "bg-brand-600"}`}
                    style={{ width: `${branchPct}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-[11px] text-slate-500">استهلاك المستخدمين</p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                  {data.usedUsers} / {tenant.max_users}
                </p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full ${userPct >= 90 ? "bg-rose-500" : "bg-brand-600"}`}
                    style={{ width: `${userPct}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-[11px] text-slate-500">الوحدات المفعّلة</p>
                <p className="mt-1 flex items-center gap-1.5 font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                  <Layers className="h-4 w-4 text-brand-600" />
                  <span>{enabledModulesCount} وحدة</span>
                </p>
                <Link
                  href="/settings/modules"
                  className="mt-2 inline-block text-[11px] font-semibold text-brand-700 hover:underline dark:text-brand-300"
                >
                  إدارة وحدات النظام ←
                </Link>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-4">
                {tenant.current_period_end ? (
                  <span className="flex items-center gap-1.5">
                    <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
                    <span>
                      نهاية الدورة الحالية:{" "}
                      <strong className="font-mono text-slate-800 dark:text-slate-200">
                        {new Date(tenant.current_period_end).toLocaleDateString(
                          "ar-EG"
                        )}
                      </strong>
                    </span>
                  </span>
                ) : null}
                {tenant.grace_ends_at ? (
                  <span className="font-semibold text-amber-700 dark:text-amber-300">
                    مهلة السماح حتى:{" "}
                    {new Date(tenant.grace_ends_at).toLocaleDateString("ar-EG")}
                  </span>
                ) : null}
                {tenant.cancel_at_period_end ? (
                  <Badge variant="amber">مجدول للإلغاء بنهاية الدورة</Badge>
                ) : null}
              </div>

              {canManageBilling ? (
                <div className="flex flex-wrap items-center gap-2">
                  {tenant.subscription_status === "canceled" ||
                  tenant.subscription_status === "suspended" ||
                  tenant.cancel_at_period_end ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={handleReactivate}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>إعادة تفعيل الاشتراك</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setCancelOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      <span>إلغاء الاشتراك</span>
                    </button>
                  )}
                </div>
              ) : null}
            </div>

            {cancelOpen && canManageBilling ? (
              <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/60 p-4 dark:border-rose-900 dark:bg-rose-950/20">
                <p className="text-xs font-bold text-rose-900 dark:text-rose-200">
                  تأكيد إلغاء الاشتراك — تبقى جميع الفواتير والبيانات المحاسبية محفوظة للقراءة والتصدير
                </p>
                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={!cancelImmediate}
                      onChange={() => setCancelImmediate(false)}
                    />
                    <span>إلغاء بنهاية الدورة الحالية (يوقف التجديد التلقائي)</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={cancelImmediate}
                      onChange={() => setCancelImmediate(true)}
                    />
                    <span>إلغاء فوري (تحويل للقراءة والتصدير فقط)</span>
                  </label>
                </div>
                <input
                  type="text"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="سبب الإلغاء (اختياري)"
                  className="w-full rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs dark:border-rose-800 dark:bg-slate-900"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCancelOpen(false)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                  >
                    تراجع
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={handleCancelSubscription}
                    className="rounded-lg bg-rose-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
                  >
                    تأكيد الإلغاء
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </Card>

        {/* Payment Method & Sandbox Lifecycle Testing */}
        <Card className="lg:col-span-5">
          <CardHeader
            title="وسيلة الدفع المحفوظة وبيئة الاختبار"
            subtitle="تخزين آمن لرموز الدفع (Tokens) وآخر 4 أرقام فقط وفق معيار PCI"
            action={<ShieldCheck className="h-4 w-4 text-emerald-600" />}
          />
          <div className="space-y-4 p-5">
            {defaultPm ? (
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center gap-3">
                  <CreditCard className="h-5 w-5 text-brand-700" />
                  <div>
                    <p className="font-mono text-xs font-bold uppercase text-slate-900 dark:text-slate-100">
                      {defaultPm.brand} •••• {defaultPm.last4}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      تنتهي {String(defaultPm.exp_month).padStart(2, "0")}/
                      {defaultPm.exp_year} • {defaultPm.provider}
                    </p>
                  </div>
                </div>
                <Badge variant="emerald">افتراضية</Badge>
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-slate-300 p-3.5 text-center text-xs text-slate-500">
                لا توجد بطاقة محفوظة حتى الآن — تُحفظ آخر 4 أرقام والرمز المميز تلقائيًا بعد أول سداد تجريبي ناجح.
              </p>
            )}

            {canManageBilling ? (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 dark:border-indigo-900 dark:bg-indigo-950/30">
                <p className="mb-2 text-[11px] font-bold text-indigo-900 dark:text-indigo-200">
                  محاكي دورة الاشتراك والتحصيل (Sandbox Webhook Test)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSimulateLifecycle("payment_failed")}
                    className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                  >
                    فشل تجديد (مهلة سماح)
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSimulateLifecycle("grace_expired")}
                    className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    انتهاء المهلة (تعليق)
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSimulateLifecycle("subscription_renewed")}
                    className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                  >
                    تجديد ناجح (تفعيل)
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </Card>
      </div>

      {/* Active Sandbox Hosted Checkout Session */}
      {activeCheckout && canManageBilling ? (
        <Card className="border-brand-400 shadow-sm">
          <CardHeader
            title={`إتمام الدفع التجريبي الآمن (Sandbox Hosted Checkout) — ${activeCheckout.invoice_number}`}
            subtitle="بيئة تجريبية بالكامل: لا يتم تنفيذ أي خصم مالي حقيقي، ولا يُقبل إدخال رقم البطاقة الكامل أو CVV"
            action={
              <button
                type="button"
                onClick={() => setActiveCheckout(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            }
          />
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3 dark:bg-slate-900">
              <span className="text-xs text-slate-600 dark:text-slate-300">
                الإجمالي المستحق شامل ضريبة القيمة المضافة (14%):
              </span>
              <span className="font-mono text-lg font-bold text-brand-700 dark:text-brand-300">
                {formatMoney(activeCheckout.total_amount)}{" "}
                {activeCheckout.currency_code}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div>
                <label className="mb-1 block text-xs font-semibold">الشبكة</label>
                <select
                  value={cardBrand}
                  onChange={(e) =>
                    setCardBrand(e.target.value as typeof cardBrand)
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="visa">Visa</option>
                  <option value="mastercard">Mastercard</option>
                  <option value="meeza">Meeza (ميزة)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  آخر 4 أرقام فقط
                </label>
                <input
                  type="text"
                  maxLength={4}
                  dir="ltr"
                  value={last4}
                  onChange={(e) =>
                    setLast4(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))
                  }
                  placeholder="4242"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">الشهر</label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={expMonth}
                  onChange={(e) => setExpMonth(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">السنة</label>
                <input
                  type="number"
                  min={2025}
                  max={2040}
                  value={expYear}
                  onChange={(e) => setExpYear(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  اسم حامل البطاقة
                </label>
                <input
                  type="text"
                  value={holderName}
                  onChange={(e) => setHolderName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleCompleteSandbox("fail")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>محاكاة فشل الدفع (Dunning)</span>
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleCompleteSandbox("success")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{isPending ? "جاري التأكيد..." : "تأكيد السداد التجريبي الآن"}</span>
              </button>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Proration Preview Banner */}
      {preview ? (
        <Card className="border-indigo-300">
          <CardHeader
            title={`معاينة التغيير إلى باقة: ${preview.target_plan_name_ar}`}
            subtitle={`دورة ${preview.billing_cycle === "annual" ? "سنوية" : "شهرية"} • حساب تسوية المدة المتبقية (Proration)`}
            action={
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            }
          />
          <div className="space-y-4 p-5 text-xs">
            {!preview.quota_compatible && preview.quota_block_reason ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 font-semibold text-rose-800">
                {preview.quota_block_reason}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div>
                <p className="text-slate-500">سعر الباقة</p>
                <p className="mt-1 font-mono font-bold">
                  {formatMoney(preview.target_price_egp)} {preview.currency_code}
                </p>
              </div>
              <div>
                <p className="text-slate-500">رصيد المدة المتبقية</p>
                <p className="mt-1 font-mono font-bold text-emerald-700">
                  -{formatMoney(preview.unused_credit_egp)} {preview.currency_code}
                </p>
              </div>
              <div>
                <p className="text-slate-500">الصافي قبل الضريبة</p>
                <p className="mt-1 font-mono font-bold">
                  {formatMoney(preview.net_subtotal_egp)} {preview.currency_code}
                </p>
              </div>
              <div>
                <p className="text-slate-500">ضريبة القيمة المضافة (14%)</p>
                <p className="mt-1 font-mono font-bold">
                  {formatMoney(preview.tax_amount_egp)} {preview.currency_code}
                </p>
              </div>
              <div>
                <p className="text-slate-500">الإجمالي المستحق</p>
                <p className="mt-1 font-mono text-sm font-bold text-brand-700">
                  {formatMoney(preview.total_due_egp)} {preview.currency_code}
                </p>
              </div>
            </div>

            {canManageBilling && preview.quota_compatible ? (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleStartCheckout(preview.target_plan_id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                  <span>إصدار الفاتورة والانتقال للدفع التجريبي</span>
                </button>
              </div>
            ) : null}
          </div>
        </Card>
      ) : null}

      {/* Available Plans & Upgrade / Downgrade Selector */}
      <Card>
        <CardHeader
          title="الباقات المتاحة والترقية أو التغيير"
          subtitle="تخضع الترقية أو التخفيض للتحقق الفوري من استهلاك الفروع والمستخدمين الحاليين"
          action={
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setBillingCycle("monthly")}
                className={`rounded-md px-3 py-1 font-semibold ${
                  billingCycle === "monthly"
                    ? "bg-white text-brand-700 shadow-sm dark:bg-slate-900 dark:text-brand-300"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                اشتراك شهري
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle("annual")}
                className={`rounded-md px-3 py-1 font-semibold ${
                  billingCycle === "annual"
                    ? "bg-white text-brand-700 shadow-sm dark:bg-slate-900 dark:text-brand-300"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                اشتراك سنوي (وفر شهرين)
              </button>
            </div>
          }
        />

        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-3">
          {data.plans.map((plan) => {
            const isCurrent = plan.id === tenant.plan_id;
            const displayPrice =
              billingCycle === "annual"
                ? plan.annual_price_egp ?? plan.monthly_price_egp * 10
                : plan.monthly_price_egp;

            return (
              <div
                key={plan.id}
                className={`flex flex-col justify-between rounded-xl border p-4 ${
                  isCurrent
                    ? "border-brand-500 bg-brand-50/40 dark:border-brand-700 dark:bg-brand-950/20"
                    : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {plan.name_ar}
                    </h3>
                    {isCurrent ? (
                      <Badge variant="brand">باقتك الحالية</Badge>
                    ) : (
                      <Badge variant="slate">{plan.code}</Badge>
                    )}
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100">
                    {formatMoney(displayPrice)}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      {plan.currency_code ?? "EGP"} /{" "}
                      {billingCycle === "annual" ? "سنة" : "شهر"}
                    </span>
                  </p>
                  {plan.description_ar ? (
                    <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                      {plan.description_ar}
                    </p>
                  ) : null}
                  <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
                    <li className="flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>حتى {plan.max_branches} فروع نشطة</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>حتى {plan.max_users} مستخدم</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>
                        {plan.allowed_modules?.length ?? 0} وحدة مفعّلة في الباقة
                      </span>
                    </li>
                  </ul>
                </div>

                <div className="mt-4 pt-2">
                  {canManageBilling ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handlePreviewPlan(plan.id)}
                      className={`flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                        isCurrent
                          ? "border border-brand-300 bg-white text-brand-700 hover:bg-brand-50 dark:border-brand-700 dark:bg-slate-900 dark:text-brand-300"
                          : "bg-brand-700 text-white hover:bg-brand-800"
                      }`}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>
                        {isCurrent
                          ? "تجديد / تعديل الدورة"
                          : "معاينة التغيير والتسوية"}
                      </span>
                    </button>
                  ) : (
                    <p className="text-center text-[11px] text-slate-400">
                      عرض فقط
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Subscription Invoices Table (Always readable & exportable) */}
      <Card>
        <CardHeader
          title="سجل فواتير الاشتراك وسندات السداد"
          subtitle="متاح دائمًا للمراجعة والتصدير حتى في حالات الإيقاف أو الإلغاء"
        />
        <div className="p-4">
          <DataTable
            rows={data.invoices}
            columns={invoiceColumns}
            getRowId={(r) => r.id}
            exportFilename="mk-erp-subscription-invoices"
            emptyMessage="لا توجد فواتير اشتراك مصدرة حتى الآن."
          />
        </div>
      </Card>
    </div>
  );
}
