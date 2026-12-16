"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  CheckCircle2,
  CloudUpload,
  Copy,
  CreditCard,
  ExternalLink,
  HardDriveUpload,
  KeyRound,
  Loader2,
  Mail,
  MessageCircle,
  Plug,
  RefreshCw,
  ShieldCheck,
  Stamp,
  Webhook,
} from "lucide-react";
import {
  saveTenantIntegrationAction,
  testTenantIntegrationAction,
} from "@/app/actions/integrations";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { cn } from "@/lib/utils";
import type {
  IntegrationCategory,
  IntegrationDispatchLogRecord,
  IntegrationEnvironment,
  TenantIntegrationRecord,
  TreasuryAccountRecord,
} from "@/types";

interface IntegrationsHubWorkbenchProps {
  migrationReady: boolean;
  integrations: TenantIntegrationRecord[];
  dispatchLogs: IntegrationDispatchLogRecord[];
  treasuryAccounts: TreasuryAccountRecord[];
  canManage: boolean;
}

interface ConnectorBlueprint {
  category: IntegrationCategory;
  title: string;
  subtitle: string;
  badgeText: string;
  iconBg: string;
  providers: Array<{ value: string; label: string }>;
  defaultProvider: string;
}

const CONNECTORS: ConnectorBlueprint[] = [
  {
    category: "payment_gateway",
    title: "بوابات الدفع الإلكتروني وتحصيل الفواتير",
    subtitle: "توليد روابط دفع فورية للفواتير مع سداد البطاقات والمحافظ وترحيل آلي للخزينة عبر Webhook.",
    badgeText: "Payments",
    iconBg: "from-emerald-500 to-teal-600 shadow-emerald-500/20",
    defaultProvider: "paymob",
    providers: [
      { value: "paymob", label: "Paymob Egypt (Cards / Wallets / Meeza)" },
      { value: "fawry", label: "Fawry Pay (Reference Code & Cards)" },
      { value: "kashier", label: "Kashier Payments" },
      { value: "stripe", label: "Stripe Global Checkout" },
    ],
  },
  {
    category: "email_service",
    title: "البريد الإلكتروني وإشعارات الفواتير (Email API)",
    subtitle: "إرسال فواتير المبيعات وروابط الدفع وكشوف الحسابات آليًا إلى بريد العميل.",
    badgeText: "Email",
    iconBg: "from-sky-500 to-indigo-600 shadow-sky-500/20",
    defaultProvider: "resend",
    providers: [
      { value: "resend", label: "Resend Transactional Email" },
      { value: "sendgrid", label: "Twilio SendGrid" },
      { value: "smtp", label: "SMTP Server (Custom)" },
    ],
  },
  {
    category: "whatsapp_business",
    title: "واتساب للأعمال وتنبيهات التحصيل (WhatsApp)",
    subtitle: "إرسال رابط الفاتورة والدفع مباشرة عبر Meta Cloud API أو محادثة واتساب الفورية.",
    badgeText: "WhatsApp",
    iconBg: "from-green-500 to-emerald-600 shadow-green-500/20",
    defaultProvider: "whatsapp_direct",
    providers: [
      { value: "whatsapp_direct", label: "WhatsApp Direct Click-to-Chat (بدون مفاتيح)" },
      { value: "meta_cloud", label: "Meta WhatsApp Business Cloud API" },
      { value: "twilio", label: "Twilio WhatsApp Messaging" },
    ],
  },
  {
    category: "eta_live_signer",
    title: "جسر الفاتورة الإلكترونية المصرية الحية (ETA Live)",
    subtitle: "ربط Client ID / Secret وبوابة التوقيع الإلكتروني (USB Token Signer Agent) مع مصلحة الضرائب.",
    badgeText: "ETA Tax",
    iconBg: "from-amber-500 to-orange-600 shadow-amber-500/20",
    defaultProvider: "eta_egypt_v1",
    providers: [
      { value: "eta_egypt_v1", label: "ETA Egypt eInvoicing v1.0 (Live / Pre-Prod)" },
      { value: "eta_local_signer", label: "Local USB Token Signer Bridge (ePass2003)" },
    ],
  },
  {
    category: "cloud_storage",
    title: "الأرشيف السحابي ومرفقات المستندات",
    subtitle: "رفع عقود العملاء، إيصالات التسليم، وصور الفواتير في Supabase Storage أو S3.",
    badgeText: "Storage",
    iconBg: "from-violet-500 to-purple-600 shadow-violet-500/20",
    defaultProvider: "supabase_storage",
    providers: [
      { value: "supabase_storage", label: "Supabase Private Bucket (mk-erp-documents)" },
      { value: "s3_compatible", label: "AWS S3 / Cloudflare R2" },
    ],
  },
];

function getConnectorIcon(category: IntegrationCategory) {
  switch (category) {
    case "payment_gateway":
      return CreditCard;
    case "email_service":
      return Mail;
    case "whatsapp_business":
      return MessageCircle;
    case "eta_live_signer":
      return Stamp;
    case "cloud_storage":
      return HardDriveUpload;
  }
}

export function IntegrationsHubWorkbench({
  migrationReady,
  integrations,
  dispatchLogs,
  treasuryAccounts,
  canManage,
}: IntegrationsHubWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [activeCategory, setActiveCategory] = useState<IntegrationCategory>("payment_gateway");

  const integrationMap = useMemo(() => {
    const map = new Map<IntegrationCategory, TenantIntegrationRecord>();
    for (const row of integrations) map.set(row.category, row);
    return map;
  }, [integrations]);

  const [forms, setForms] = useState<
    Record<
      IntegrationCategory,
      {
        provider: string;
        isEnabled: boolean;
        environment: IntegrationEnvironment;
        apiKey: string;
        webhookSecret: string;
        clearSecrets: boolean;
        publicConfig: Record<string, string>;
      }
    >
  >(() => {
    const init = {} as Record<
      IntegrationCategory,
      {
        provider: string;
        isEnabled: boolean;
        environment: IntegrationEnvironment;
        apiKey: string;
        webhookSecret: string;
        clearSecrets: boolean;
        publicConfig: Record<string, string>;
      }
    >;

    for (const bp of CONNECTORS) {
      const existing = integrations.find((i) => i.category === bp.category);
      const rawCfg = (existing?.public_config ?? {}) as Record<string, unknown>;
      const strCfg: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawCfg)) {
        strCfg[k] = v === null || v === undefined ? "" : String(v);
      }
      init[bp.category] = {
        provider: existing?.provider ?? bp.defaultProvider,
        isEnabled: existing?.is_enabled ?? false,
        environment: existing?.environment ?? "sandbox",
        apiKey: "",
        webhookSecret: "",
        clearSecrets: false,
        publicConfig: strCfg,
      };
    }
    return init;
  });

  const enabledCount = Object.values(forms).filter((f) => f.isEnabled).length;
  const liveCount = Object.values(forms).filter(
    (f) => f.isEnabled && f.environment === "live"
  ).length;

  const selectedBlueprint =
    CONNECTORS.find((c) => c.category === activeCategory) ?? CONNECTORS[0];
  const selectedForm = forms[activeCategory];
  const selectedSaved = integrationMap.get(activeCategory);

  const updateSelected = (
    patch: Partial<(typeof forms)[IntegrationCategory]>
  ) => {
    setForms((prev) => ({
      ...prev,
      [activeCategory]: { ...prev[activeCategory], ...patch },
    }));
  };

  const updatePublicConfig = (key: string, val: string) => {
    setForms((prev) => ({
      ...prev,
      [activeCategory]: {
        ...prev[activeCategory],
        publicConfig: {
          ...prev[activeCategory].publicConfig,
          [key]: val,
        },
      },
    }));
  };

  const handleSave = (overrideEnabled?: boolean) => {
    if (!canManage) return;
    const nextEnabled =
      overrideEnabled !== undefined ? overrideEnabled : selectedForm.isEnabled;

    startTransition(async () => {
      const res = await saveTenantIntegrationAction({
        category: activeCategory,
        provider: selectedForm.provider,
        isEnabled: nextEnabled,
        environment: selectedForm.environment,
        publicConfig: selectedForm.publicConfig,
        apiKey: selectedForm.apiKey || null,
        webhookSecret: selectedForm.webhookSecret || null,
        clearSecrets: selectedForm.clearSecrets,
      });

      if (res.status === "success") {
        setForms((prev) => ({
          ...prev,
          [activeCategory]: {
            ...prev[activeCategory],
            isEnabled: nextEnabled,
            apiKey: "",
            webhookSecret: "",
            clearSecrets: false,
          },
        }));
        pushToast({
          title: "تم حفظ الإعدادات",
          description: res.message,
          variant: "success",
        });
      } else {
        pushToast({
          title: "تعذر الحفظ",
          description: res.message,
          variant: "error",
        });
      }
    });
  };

  const handleTest = () => {
    startTransition(async () => {
      const res = await testTenantIntegrationAction(activeCategory);
      pushToast({
        title: res.status === "success" ? "نجاح فحص الاتصال" : "تعذر الاتصال",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleCopyWebhook = async () => {
    try {
      const url = `${window.location.origin}/api/webhooks/invoice-payments`;
      await navigator.clipboard.writeText(url);
      pushToast({
        title: "تم نسخ رابط Webhook",
        description: url,
        variant: "info",
      });
    } catch {
      pushToast({
        title: "رابط Webhook",
        description: "/api/webhooks/invoice-payments",
        variant: "info",
      });
    }
  };

  if (!migrationReady) {
    return (
      <Card className="border-amber-200 bg-amber-50/70 p-6 dark:border-amber-900 dark:bg-amber-950/30">
        <div className="flex items-start gap-3">
          <Plug className="mt-0.5 h-5 w-5 text-amber-600" />
          <div className="space-y-1.5">
            <h2 className="text-sm font-bold text-amber-900 dark:text-amber-200">
              جداول مركز الربط الخارجي غير مطبّقة بعد على Supabase
            </h2>
            <p className="text-xs text-amber-800 dark:text-amber-300">
              اسحب الملف <code className="font-mono font-bold">supabase/APPLY_WAVE6_INTEGRATIONS_HUB.sql</code> في Supabase SQL Editor ثم اضغط Run لتفعيل كافة البوابات والربط الاختياري.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Executive Summary Bar */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">البوابات المفعّلة للشركة</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300">
              <Plug className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {enabledCount} <span className="text-sm font-normal text-slate-400">/ {CONNECTORS.length}</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            كل ربط اختياري بالكامل ويمكن تفعيله أو إيقافه فورًا
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">وضع التشغيل الحالي</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {liveCount > 0
              ? `${liveCount} Live`
              : enabledCount > 0
                ? "وضع الاختبار (Sandbox)"
                : "قيد التفعيل"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            خزنة مفاتيح معزولة على الخادم لا تصل للمتصفح نهائيًا
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">رابط استقبال Webhooks الدفع</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
              <Webhook className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 truncate rounded-lg bg-slate-100 px-2.5 py-1.5 font-mono text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              /api/webhooks/invoice-payments
            </code>
            <button
              type="button"
              onClick={handleCopyWebhook}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>نسخ</span>
            </button>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            توقيع رقمي HMAC-SHA256 في ترويسة <code className="font-mono">x-mk-payment-signature</code>
          </p>
        </Card>
      </div>

      {/* Main Split: 5 Connector Cards + Live Configuration Drawer */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-5">
          {CONNECTORS.map((bp) => {
            const Icon = getConnectorIcon(bp.category);
            const state = forms[bp.category];
            const saved = integrationMap.get(bp.category);
            const isSelected = activeCategory === bp.category;

            return (
              <button
                key={bp.category}
                type="button"
                onClick={() => setActiveCategory(bp.category)}
                className={cn(
                  "flex w-full items-start gap-3.5 rounded-2xl border p-4 text-start transition-all",
                  isSelected
                    ? "border-brand-500 bg-white shadow-md ring-2 ring-brand-500/15 dark:border-brand-500 dark:bg-slate-900"
                    : "border-slate-200/90 bg-white hover:border-slate-300 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900/70"
                )}
              >
                <span
                  className={cn(
                    "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md",
                    bp.iconBg
                  )}
                >
                  <Icon className="h-5 w-5" />
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {bp.title}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={state.isEnabled ? "emerald" : "slate"}>
                        {state.isEnabled ? "مفعّل" : "قيد التفعيل"}
                      </Badge>
                      {state.isEnabled ? (
                        <Badge variant={state.environment === "live" ? "brand" : "amber"}>
                          {state.environment === "live" ? "Live" : "Sandbox"}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {bp.subtitle}
                  </p>
                  {saved?.last_tested_at ? (
                    <p className="mt-1.5 text-[10px] text-slate-400">
                      آخر فحص: {new Date(saved.last_tested_at).toLocaleString("ar-EG")} •{" "}
                      <span
                        className={
                          saved.last_test_status === "ok"
                            ? "font-semibold text-emerald-600"
                            : "font-semibold text-rose-600"
                        }
                      >
                        {saved.last_test_status === "ok" ? "ناجح" : "يحتاج مراجعة"}
                      </span>
                    </p>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Connector Configuration Panel */}
        <Card className="p-6 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {selectedBlueprint.title}
                </h2>
                <Badge variant={selectedForm.isEnabled ? "emerald" : "slate"}>
                  {selectedForm.isEnabled ? "مفعّل ويعمل" : "قيد التفعيل"}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {selectedBlueprint.subtitle}
              </p>
            </div>

            {canManage ? (
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleSave(!selectedForm.isEnabled)}
                className={cn(
                  "inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition-all",
                  selectedForm.isEnabled
                    ? "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
                    : "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700"
                )}
              >
                {selectedForm.isEnabled ? "إيقاف هذا الخيار" : "تفعيل هذا الخيار الآن"}
              </button>
            ) : null}
          </div>

          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  المزوّد / المنصة (Provider)
                </label>
                <select
                  value={selectedForm.provider}
                  disabled={!canManage}
                  onChange={(e) => updateSelected({ provider: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {selectedBlueprint.providers.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  بيئة التشغيل (Mode)
                </label>
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800">
                  <button
                    type="button"
                    disabled={!canManage}
                    onClick={() => updateSelected({ environment: "sandbox" })}
                    className={cn(
                      "rounded-lg py-1.5 text-xs font-semibold transition-colors",
                      selectedForm.environment === "sandbox"
                        ? "bg-white text-amber-700 shadow-sm dark:bg-slate-900 dark:text-amber-300"
                        : "text-slate-500 hover:text-slate-800"
                    )}
                  >
                    تجربة (Sandbox)
                  </button>
                  <button
                    type="button"
                    disabled={!canManage}
                    onClick={() => updateSelected({ environment: "live" })}
                    className={cn(
                      "rounded-lg py-1.5 text-xs font-semibold transition-colors",
                      selectedForm.environment === "live"
                        ? "bg-brand-600 text-white shadow-sm"
                        : "text-slate-500 hover:text-slate-800"
                    )}
                  >
                    إنتاج فعلي (Live)
                  </button>
                </div>
              </div>
            </div>

            {/* Category-Specific Configuration Fields */}
            {activeCategory === "payment_gateway" ? (
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    حساب الخزينة أو البنك الافتراضي لاستلام التحصيلات الإلكترونية
                  </label>
                  <select
                    value={selectedForm.publicConfig.default_treasury_account_id ?? ""}
                    disabled={!canManage}
                    onChange={(e) =>
                      updatePublicConfig("default_treasury_account_id", e.target.value)
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="">-- اختر حساب الخزينة / البنك --</option>
                    {treasuryAccounts
                      .filter((t) => t.is_active)
                      .map((ta) => (
                        <option key={ta.id} value={ta.id}>
                          {ta.code} — {ta.name_ar} ({ta.currency_code})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    معرّف التاجر / التكامل (Integration / Merchant ID)
                  </label>
                  <input
                    type="text"
                    value={selectedForm.publicConfig.merchant_id ?? ""}
                    onChange={(e) => updatePublicConfig("merchant_id", e.target.value)}
                    placeholder="مثال: 845120"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    iFrame / Checkout Profile ID
                  </label>
                  <input
                    type="text"
                    value={selectedForm.publicConfig.iframe_id ?? ""}
                    onChange={(e) => updatePublicConfig("iframe_id", e.target.value)}
                    placeholder="اختياري لبوابات البطاقات"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              </div>
            ) : null}

            {activeCategory === "email_service" ? (
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    عنوان المُرسِل الموثّق (From Email)
                  </label>
                  <input
                    type="text"
                    value={selectedForm.publicConfig.from_email ?? ""}
                    onChange={(e) => updatePublicConfig("from_email", e.target.value)}
                    placeholder="invoices@yourcompany.com"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    بريد الرد (Reply-To)
                  </label>
                  <input
                    type="text"
                    value={selectedForm.publicConfig.reply_to ?? ""}
                    onChange={(e) => updatePublicConfig("reply_to", e.target.value)}
                    placeholder="accounts@yourcompany.com"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              </div>
            ) : null}

            {activeCategory === "whatsapp_business" ? (
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Meta Phone Number ID (لوضع Cloud API)
                  </label>
                  <input
                    type="text"
                    value={selectedForm.publicConfig.phone_number_id ?? ""}
                    onChange={(e) => updatePublicConfig("phone_number_id", e.target.value)}
                    placeholder="109283746501"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    كود الدولة الافتراضي للأرقام المحلية
                  </label>
                  <input
                    type="text"
                    value={selectedForm.publicConfig.default_country_code ?? "20"}
                    onChange={(e) => updatePublicConfig("default_country_code", e.target.value)}
                    placeholder="20"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              </div>
            ) : null}

            {activeCategory === "eta_live_signer" ? (
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    ETA Client ID
                  </label>
                  <input
                    type="text"
                    value={selectedForm.publicConfig.eta_client_id ?? ""}
                    onChange={(e) => updatePublicConfig("eta_client_id", e.target.value)}
                    placeholder="ETA Portal Client ID"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    رابط برنامج التوقيع المحلي (USB Token Bridge)
                  </label>
                  <input
                    type="text"
                    value={selectedForm.publicConfig.signer_bridge_url ?? "http://localhost:8065/sign"}
                    onChange={(e) => updatePublicConfig("signer_bridge_url", e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div className="sm:col-span-2 flex items-center justify-between rounded-lg bg-white/80 px-3 py-2 text-xs dark:bg-slate-900">
                  <span className="text-slate-600 dark:text-slate-300">
                    تهيئة الملف الضريبي والأصناف المصرية تتم من شاشة ETA المتخصصة
                  </span>
                  <Link
                    href="/settings/tax-eta"
                    className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline dark:text-brand-300"
                  >
                    <span>فتح مركز الضرائب ETA</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            ) : null}

            {activeCategory === "cloud_storage" ? (
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    اسم الحاوية السحابية (Bucket Name)
                  </label>
                  <input
                    type="text"
                    value={selectedForm.publicConfig.bucket_name ?? "mk-erp-documents"}
                    onChange={(e) => updatePublicConfig("bucket_name", e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    الحد الأقصى للملف (MB)
                  </label>
                  <input
                    type="text"
                    value={selectedForm.publicConfig.max_file_mb ?? "10"}
                    onChange={(e) => updatePublicConfig("max_file_mb", e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              </div>
            ) : null}

            {/* Isolated Secrets Vault Inputs */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-800/30">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                  <KeyRound className="h-4 w-4 text-brand-600" />
                  <span>خزنة المفاتيح السرية (Server-Only Secrets Vault)</span>
                </div>
                <span className="text-[11px] text-slate-400">
                  لا تُقرأ من المتصفح مطلقًا — اتركها فارغة للإبقاء على المفاتيح المحفوظة
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-400">
                    <span>API Secret Key / Token</span>
                    {selectedSaved?.has_api_key ? (
                      <span className="font-mono text-[10px] text-emerald-600">
                        محفوظ ({selectedSaved.api_key_masked})
                      </span>
                    ) : null}
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={selectedForm.apiKey}
                    disabled={!canManage}
                    onChange={(e) => updateSelected({ apiKey: e.target.value })}
                    placeholder={
                      selectedSaved?.has_api_key
                        ? "أدخل مفتاحًا جديدًا للاستبدال فقط"
                        : "أدخل API Key عند تشغيل وضع Live"
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-400">
                    <span>Webhook HMAC Secret</span>
                    {selectedSaved?.has_webhook_secret ? (
                      <span className="font-mono text-[10px] text-emerald-600">
                        محفوظ ({selectedSaved.webhook_secret_masked})
                      </span>
                    ) : null}
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={selectedForm.webhookSecret}
                    disabled={!canManage}
                    onChange={(e) => updateSelected({ webhookSecret: e.target.value })}
                    placeholder={
                      selectedSaved?.has_webhook_secret
                        ? "أدخل سرًا جديدًا للاستبدال فقط"
                        : "لتوقيع Webhooks (اختياري)"
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              </div>
            </div>

            {canManage ? (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-500">
                  <input
                    type="checkbox"
                    checked={selectedForm.clearSecrets}
                    onChange={(e) =>
                      updateSelected({ clearSecrets: e.target.checked })
                    }
                    className="h-3.5 w-3.5 rounded border-slate-300"
                  />
                  <span>مسح المفاتيح السرية المحفوظة عند الحفظ</span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={handleTest}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <RefreshCw className={cn("h-3.5 w-3.5", isPending && "animate-spin")} />
                    <span>اختبار الاتصال</span>
                  </button>

                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSave()}
                    className="inline-flex items-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-brand-800 disabled:opacity-50"
                  >
                    {isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    <span>حفظ إعدادات البوابة</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </Card>
      </div>

      {/* Dispatch & Webhook Activity Log */}
      <Card className="overflow-hidden">
        <CardHeader
          title="سجل عمليات الربط والإرسال والتحصيل الإلكتروني"
          subtitle="يتضمن فحوصات الاتصال، رسائل البريد وواتساب، وتأكيدات سداد الفواتير عبر بوابة الدفع"
          action={<CloudUpload className="h-4 w-4 text-slate-400" />}
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-xs">
            <thead>
              <tr className="border-y border-slate-200 bg-slate-50/90 text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                <th className="px-4 py-3 text-start">القناة</th>
                <th className="px-4 py-3 text-start">المزوّد / البيئة</th>
                <th className="px-4 py-3 text-start">المستلم / المرجع</th>
                <th className="px-4 py-3 text-start">الموضوع</th>
                <th className="px-4 py-3 text-start">الحالة</th>
                <th className="px-4 py-3 text-start">الوقت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {dispatchLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    لم يتم تنفيذ أي عملية إرسال أو تحصيل إلكتروني حتى الآن.
                  </td>
                </tr>
              ) : (
                dispatchLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-slate-800 dark:text-slate-200">
                      {log.category}
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {log.provider} ({log.environment})
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                      {log.recipient ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                      {log.subject ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          log.status === "delivered" || log.status === "sent"
                            ? "emerald"
                            : log.status === "failed"
                              ? "rose"
                              : "amber"
                        }
                      >
                        {log.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-500 tabular-nums">
                      {new Date(log.created_at).toLocaleString("ar-EG")}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
