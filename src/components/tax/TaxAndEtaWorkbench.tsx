"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileBadge2,
  KeyRound,
  Percent,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import {
  createDatedTaxRateAction,
  prepareEtaSubmissionAction,
  recordEtaOutcomeAction,
  saveEtaConfigurationAction,
  testEtaConnectionAction,
  validateSalesInvoiceForEtaAction,
} from "@/app/actions/phase3-finance";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  EtaConfigurationRecord,
  EtaEnvironment,
  EtaSubmissionRecord,
  EtaValidationResult,
  LegalEntityRecord,
  SalesInvoiceRecord,
  TaxRateRecord,
  VatTaxReportRow,
} from "@/types";

interface TaxAndEtaWorkbenchProps {
  currencyCode: string;
  configs: EtaConfigurationRecord[];
  submissions: EtaSubmissionRecord[];
  taxRates: TaxRateRecord[];
  vatReportRows: VatTaxReportRow[];
  postedInvoices: SalesInvoiceRecord[];
  postableAccounts: AccountRecord[];
  legalEntities: LegalEntityRecord[];
  canManageEta: boolean;
  canSubmitEta: boolean;
  canManageTaxes: boolean;
}

type TabKey = "eta_config" | "tax_rates" | "submissions" | "vat_report";

export function TaxAndEtaWorkbench({
  currencyCode,
  configs,
  submissions,
  taxRates,
  vatReportRows,
  postedInvoices,
  postableAccounts,
  legalEntities,
  canManageEta,
  canSubmitEta,
  canManageTaxes,
}: TaxAndEtaWorkbenchProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("eta_config");
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  // ETA config form
  const [env, setEnv] = useState<EtaEnvironment>("preprod");
  const currentCfg = configs.find((c) => c.environment === env);
  const [legalEntityId, setLegalEntityId] = useState(
    currentCfg?.legal_entity_id ?? legalEntities[0]?.id ?? ""
  );
  const [isEnabled, setIsEnabled] = useState(currentCfg?.is_enabled ?? false);
  const [trn, setTrn] = useState(currentCfg?.tax_registration_number ?? "");
  const [commReg, setCommReg] = useState(currentCfg?.commercial_register ?? "");
  const [actCode, setActCode] = useState(currentCfg?.activity_code ?? "");
  const [branchCode, setBranchCode] = useState(currentCfg?.branch_code ?? "0");
  const [issuerName, setIssuerName] = useState(currentCfg?.issuer_name_ar ?? "");
  const [gov, setGov] = useState(currentCfg?.governorate ?? "القاهرة");
  const [street, setStreet] = useState(currentCfg?.street ?? "");
  const [bldg, setBldg] = useState(currentCfg?.building_number ?? "");
  const [clientIdPlain, setClientIdPlain] = useState("");
  const [clientSecretPlain, setClientSecretPlain] = useState("");
  const [tokenPinPlain, setTokenPinPlain] = useState("");
  const [hasSigningCert, setHasSigningCert] = useState(
    currentCfg?.has_signing_cert ?? false
  );

  // Dated tax rate form
  const [tCode, setTCode] = useState("");
  const [tNameAr, setTNameAr] = useState("");
  const [tRate, setTRate] = useState("14");
  const [tType, setTType] = useState("T1");
  const [tSubType, setTSubType] = useState("V009");
  const [tExempt, setTExempt] = useState(false);
  const [tExReason, setTExReason] = useState("");
  const [tEffFrom, setTEffFrom] = useState("2026-01-01");
  const [tAppliesTo, setTAppliesTo] = useState<"both" | "sales" | "purchases">(
    "both"
  );
  const [tRounding, setTRounding] = useState<"line" | "invoice">("line");
  const [tOutGl, setTOutGl] = useState("");
  const [tInGl, setTInGl] = useState("");

  // Submissions workbench
  const [selectedInvId, setSelectedInvId] = useState(
    postedInvoices[0]?.id ?? ""
  );
  const [validationResult, setValidationResult] =
    useState<EtaValidationResult | null>(null);
  const [previewPayload, setPreviewPayload] = useState<Record<
    string,
    unknown
  > | null>(null);

  const switchEnvironment = (nextEnv: EtaEnvironment) => {
    setEnv(nextEnv);
    const match = configs.find((c) => c.environment === nextEnv);
    setLegalEntityId(match?.legal_entity_id ?? legalEntities[0]?.id ?? "");
    setIsEnabled(match?.is_enabled ?? false);
    setTrn(match?.tax_registration_number ?? "");
    setCommReg(match?.commercial_register ?? "");
    setActCode(match?.activity_code ?? "");
    setBranchCode(match?.branch_code ?? "0");
    setIssuerName(match?.issuer_name_ar ?? "");
    setGov(match?.governorate ?? "القاهرة");
    setStreet(match?.street ?? "");
    setBldg(match?.building_number ?? "");
    setHasSigningCert(match?.has_signing_cert ?? false);
    setClientIdPlain("");
    setClientSecretPlain("");
    setTokenPinPlain("");
  };

  const handleSaveEtaConfig = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await saveEtaConfigurationAction({
        environment: env,
        legalEntityId: legalEntityId || null,
        isEnabled,
        taxRegistrationNumber: trn,
        commercialRegister: commReg,
        activityCode: actCode,
        branchCode,
        issuerNameAr: issuerName,
        governorate: gov,
        street,
        buildingNumber: bldg,
        clientIdPlain,
        clientSecretPlain,
        tokenPinPlain,
        hasSigningCert,
      });
      setFeedback({ type: res.status, text: res.message });
      if (res.status === "success") {
        setClientIdPlain("");
        setClientSecretPlain("");
        setTokenPinPlain("");
      }
    });
  };

  const handleTestConnection = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await testEtaConnectionAction(env);
      setFeedback({ type: res.status, text: res.message });
    });
  };

  const handleCreateTaxRate = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createDatedTaxRateAction({
        code: tCode,
        nameAr: tNameAr,
        nameEn: tNameAr,
        ratePercent: Number(tRate),
        taxTypeCode: tType,
        taxSubtypeCode: tSubType,
        isExempt: tExempt,
        exemptionReasonAr: tExReason,
        effectiveFrom: tEffFrom,
        appliesTo: tAppliesTo,
        roundingMode: tRounding,
        outputTaxGlAccountId: tOutGl || null,
        inputTaxGlAccountId: tInGl || null,
      });
      setFeedback({ type: res.status, text: res.message });
      if (res.status === "success") {
        setTCode("");
        setTNameAr("");
      }
    });
  };

  const handleValidateInvoice = () => {
    if (!selectedInvId) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await validateSalesInvoiceForEtaAction(selectedInvId, env);
      setFeedback({ type: res.status, text: res.message });
      if (res.data) {
        setValidationResult(res.data);
        setPreviewPayload(res.data.document_preview);
      }
    });
  };

  const handlePrepareSubmission = () => {
    if (!selectedInvId) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await prepareEtaSubmissionAction(selectedInvId, env);
      setFeedback({ type: res.status, text: res.message });
    });
  };

  const handleExportVatCsv = () => {
    const header = "Direction,TaxRate,Documents,TaxableBase,TaxAmount,GrossTotal";
    const body = vatReportRows
      .map(
        (r) =>
          `${r.direction},${r.tax_rate},${r.document_count},${r.taxable_base},${r.tax_amount},${r.gross_total}`
      )
      .join("\n");
    const blob = new Blob([`\uFEFF${header}\n${body}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vat-return-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const outputVatTotal = vatReportRows
    .filter((r) => r.direction === "output_sales")
    .reduce((s, r) => s + r.tax_amount, 0);
  const inputVatTotal = vatReportRows
    .filter((r) => r.direction === "input_purchases")
    .reduce((s, r) => s + r.tax_amount, 0);
  const netVatPayable = outputVatTotal - inputVatTotal;

  return (
    <div className="space-y-6">
      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-card dark:border-slate-800 dark:bg-slate-900">
        {[
          { key: "eta_config", label: "1. إعدادات الفاتورة الإلكترونية (ETA)" },
          { key: "tax_rates", label: "2. قواعد ومعدلات الضرائب المؤرّخة" },
          { key: "submissions", label: `3. سجل مستندات ETA (${submissions.length})` },
          { key: "vat_report", label: "4. إقرار ضريبة القيمة المضافة" },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              setActiveTab(tab.key as TabKey);
              setFeedback(null);
            }}
            className={
              activeTab === tab.key
                ? "rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm"
                : "rounded-lg px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            }
          >
            {tab.label}
          </button>
        ))}
      </div>

      {feedback ? (
        <div
          role="status"
          className={
            feedback.type === "success"
              ? "rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
              : "rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
          }
        >
          {feedback.text}
        </div>
      ) : null}

      {/* TAB 1: ETA Configuration & Encrypted Vault */}
      {activeTab === "eta_config" ? (
        <Card>
          <CardHeader
            title="ملف المُصدِر وخزنة مفاتيح منظومة الضرائب المصرية (ETA v1.0)"
            subtitle="تُحفظ الأسرار مشفّرة (AES-256-GCM) في الخزنة ولا تُكشف للواجهة أو السجلات مطلقًا"
            action={
              <div className="flex items-center gap-2">
                <Badge
                  variant={
                    currentCfg?.last_connection_status === "connected"
                      ? "emerald"
                      : currentCfg?.last_connection_status === "failed"
                        ? "rose"
                        : "amber"
                  }
                >
                  {currentCfg?.last_connection_status === "connected"
                    ? "متصل"
                    : currentCfg?.last_connection_status === "failed"
                      ? "فشل آخر اختبار"
                      : currentCfg?.last_connection_status === "needs_setup"
                        ? "مهيّأ / يحتاج اختبار"
                        : "غير مُعد"}
                </Badge>
                <FileBadge2 className="h-4 w-4 text-brand-600" />
              </div>
            }
          />

          <form onSubmit={handleSaveEtaConfig} className="space-y-5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold">بيئة الربط:</span>
                {(["preprod", "production"] as const).map((eOption) => (
                  <button
                    key={eOption}
                    type="button"
                    onClick={() => switchEnvironment(eOption)}
                    className={
                      env === eOption
                        ? "rounded-md bg-brand-700 px-3 py-1 text-xs font-semibold text-white"
                        : "rounded-md border border-slate-300 bg-white px-3 py-1 text-xs text-slate-700"
                    }
                  >
                    {eOption === "preprod"
                      ? "الاختبار (Pre-Production)"
                      : "الإنتاج الفعلي (Production)"}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  disabled={!canManageEta}
                  checked={isEnabled}
                  onChange={(e) => setIsEnabled(e.target.checked)}
                />
                <span>تفعيل التجهيز لهذه البيئة</span>
              </label>
            </div>

            {currentCfg?.last_error_message ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                آخر حالة اختبار: {currentCfg.last_error_message}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  الكيان القانوني المرتبط
                </label>
                <select
                  disabled={!canManageEta}
                  value={legalEntityId}
                  onChange={(e) => setLegalEntityId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">الكيان الرئيسي للشركة</option>
                  {legalEntities.map((le) => (
                    <option key={le.id} value={le.id}>
                      {le.legal_name_ar}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  رقم التسجيل الضريبي (9 أرقام)
                </label>
                <input
                  disabled={!canManageEta}
                  dir="ltr"
                  maxLength={9}
                  value={trn}
                  onChange={(e) => setTrn(e.target.value)}
                  placeholder="100200300"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  كود النشاط الضريبي (ETA)
                </label>
                <input
                  disabled={!canManageEta}
                  dir="ltr"
                  value={actCode}
                  onChange={(e) => setActCode(e.target.value)}
                  placeholder="4641"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  كود الفرع بمصلحة الضرائب
                </label>
                <input
                  disabled={!canManageEta}
                  dir="ltr"
                  value={branchCode}
                  onChange={(e) => setBranchCode(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-semibold">
                  الاسم القانوني للمُصدِر (كما في البطاقة الضريبية)
                </label>
                <input
                  disabled={!canManageEta}
                  value={issuerName}
                  onChange={(e) => setIssuerName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  السجل التجاري
                </label>
                <input
                  disabled={!canManageEta}
                  dir="ltr"
                  value={commReg}
                  onChange={(e) => setCommReg(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  المحافظة
                </label>
                <input
                  disabled={!canManageEta}
                  value={gov}
                  onChange={(e) => setGov(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="md:col-span-3">
                <label className="mb-1 block text-xs font-semibold">
                  الشارع والمنطقة
                </label>
                <input
                  disabled={!canManageEta}
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  رقم العقار / المبنى
                </label>
                <input
                  disabled={!canManageEta}
                  dir="ltr"
                  value={bldg}
                  onChange={(e) => setBldg(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            {/* Encrypted Credentials Vault Inputs */}
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="mb-3 flex items-center justify-between">
                <p className="flex items-center gap-1.5 text-xs font-bold">
                  <KeyRound className="h-3.5 w-3.5 text-brand-600" />
                  <span>بيانات اعتماد API (Write-Only Vault)</span>
                </p>
                {currentCfg?.client_id_masked ? (
                  <span className="font-mono text-[11px] text-emerald-700">
                    محفوظ حاليًا: {currentCfg.client_id_masked}
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <input
                  type="password"
                  disabled={!canManageEta}
                  dir="ltr"
                  value={clientIdPlain}
                  onChange={(e) => setClientIdPlain(e.target.value)}
                  placeholder="ETA Client ID (اتركه فارغًا للإبقاء على المحفوظ)"
                  className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="password"
                  disabled={!canManageEta}
                  dir="ltr"
                  value={clientSecretPlain}
                  onChange={(e) => setClientSecretPlain(e.target.value)}
                  placeholder="ETA Client Secret (اتركه فارغًا للإبقاء على المحفوظ)"
                  className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="password"
                  disabled={!canManageEta}
                  dir="ltr"
                  value={tokenPinPlain}
                  onChange={(e) => setTokenPinPlain(e.target.value)}
                  placeholder="USB Token PIN (اختياري)"
                  className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <label className="mt-3 flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  disabled={!canManageEta}
                  checked={hasSigningCert}
                  onChange={(e) => setHasSigningCert(e.target.checked)}
                />
                <span>تم تجهيز شهادة التوقيع الإلكتروني (CAdES-BES Signing Agent)</span>
              </label>
            </div>

            {canManageEta ? (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  حفظ الإعدادات في الخزنة
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleTestConnection}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>اختبار الاتصال الفعلي بـ ETA</span>
                </button>
              </div>
            ) : null}
          </form>
        </Card>
      ) : null}

      {/* TAB 2: Dated Tax Rates */}
      {activeTab === "tax_rates" ? (
        <Card>
          <CardHeader
            title="قواعد ومعدلات الضرائب المصرية المؤرّخة (VAT / WHT / Exempt)"
            subtitle="لا تسمح بتفعيل ضريبة خاضعة بدون ربط حساب أستاذ عام، مع دعم التقريب على مستوى السطر أو الفاتورة"
            action={<Percent className="h-4 w-4 text-brand-600" />}
          />

          {canManageTaxes ? (
            <form
              onSubmit={handleCreateTaxRate}
              className="grid grid-cols-1 gap-3 border-b border-slate-100 p-5 md:grid-cols-4 dark:border-slate-800"
            >
              <input
                required
                dir="ltr"
                value={tCode}
                onChange={(e) => setTCode(e.target.value.toUpperCase())}
                placeholder="الكود: VAT14-2026"
                className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                required
                value={tNameAr}
                onChange={(e) => setTNameAr(e.target.value)}
                placeholder="الاسم بالعربية (مثل: ضريبة القيمة المضافة 14%)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                max="100"
                disabled={tExempt}
                dir="ltr"
                value={tExempt ? "0" : tRate}
                onChange={(e) => setTRate(e.target.value)}
                placeholder="النسبة %"
                className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <div className="flex items-center gap-2">
                <input
                  dir="ltr"
                  value={tType}
                  onChange={(e) => setTType(e.target.value)}
                  placeholder="T1"
                  className="w-1/2 rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  dir="ltr"
                  value={tSubType}
                  onChange={(e) => setTSubType(e.target.value)}
                  placeholder="V009"
                  className="w-1/2 rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <select
                value={tOutGl}
                onChange={(e) => setTOutGl(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">حساب ضريبة المخرجات (مبيعات)...</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} - {a.account_name_ar}
                  </option>
                ))}
              </select>

              <select
                value={tInGl}
                onChange={(e) => setTInGl(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">حساب ضريبة المدخلات (مشتريات)...</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} - {a.account_name_ar}
                  </option>
                ))}
              </select>

              <select
                value={tAppliesTo}
                onChange={(e) =>
                  setTAppliesTo(e.target.value as "both" | "sales" | "purchases")
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="both">مبيعات ومشتريات</option>
                <option value="sales">مبيعات فقط</option>
                <option value="purchases">مشتريات فقط</option>
              </select>

              <select
                value={tRounding}
                onChange={(e) =>
                  setTRounding(e.target.value as "line" | "invoice")
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="line">تقريب على مستوى السطر</option>
                <option value="invoice">تقريب على إجمالي الفاتورة</option>
              </select>

              <input
                type="date"
                value={tEffFrom}
                onChange={(e) => setTEffFrom(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />

              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={tExempt}
                  onChange={(e) => setTExempt(e.target.checked)}
                />
                <span>معفاة من الضريبة (Exempt)</span>
              </label>

              {tExempt ? (
                <input
                  value={tExReason}
                  onChange={(e) => setTExReason(e.target.value)}
                  placeholder="سبب الإعفاء (مثل: V001 تصدير)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              ) : (
                <div />
              )}

              <button
                type="submit"
                disabled={isPending}
                className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                إضافة القاعدة الضريبية
              </button>
            </form>
          ) : null}

          <div className="overflow-x-auto p-4">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 text-start">الكود</th>
                  <th className="py-2 text-start">الاسم</th>
                  <th className="py-2 text-start">ETA Type/Sub</th>
                  <th className="py-2 text-end">النسبة</th>
                  <th className="py-2 text-start">النطاق والتقريب</th>
                  <th className="py-2 text-start">السريان</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {taxRates.map((tr) => (
                  <tr key={tr.id}>
                    <td className="py-2 font-mono font-bold">{tr.code}</td>
                    <td className="py-2">
                      {tr.name_ar}
                      {tr.is_exempt && tr.exemption_reason_ar ? (
                        <span className="block text-[10px] text-amber-700">
                          إعفاء: {tr.exemption_reason_ar}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 font-mono">
                      {tr.tax_type_code ?? "T1"} / {tr.tax_subtype_code ?? "V009"}
                    </td>
                    <td className="py-2 text-end font-mono font-bold">
                      {tr.rate_percent}%
                    </td>
                    <td className="py-2">
                      {tr.applies_to ?? "both"} ({tr.rounding_mode ?? "line"})
                    </td>
                    <td className="py-2 font-mono text-slate-500">
                      {tr.effective_from ?? "2020-01-01"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {/* TAB 3: Tax Submissions Workbench */}
      {activeTab === "submissions" ? (
        <div className="space-y-6">
          {canSubmitEta ? (
            <Card>
              <CardHeader
                title="فحص وتجهيز فاتورة مبيعات لمصلحة الضرائب (ETA v1.0)"
                subtitle="يفحص جميع الحقول الإلزامية قبل التجهيز ويمنع الإرسال المكرر بمفتاح Idempotency"
              />
              <div className="space-y-4 p-5">
                <div className="flex flex-wrap items-center gap-3">
                  <select
                    value={selectedInvId}
                    onChange={(e) => setSelectedInvId(e.target.value)}
                    className="min-w-[260px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">اختر فاتورة مبيعات مرحّلة...</option>
                    {postedInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoice_number} — {inv.customer_name_ar} (
                        {formatMoney(inv.grand_total, inv.currency_code)}) [
                        {inv.e_invoice_status}]
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={isPending || !selectedInvId}
                    onClick={handleValidateInvoice}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    <span>فحص الحقول (Validate)</span>
                  </button>

                  <button
                    type="button"
                    disabled={isPending || !selectedInvId}
                    onClick={handlePrepareSubmission}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>تجهيز مستند ETA (Idempotent)</span>
                  </button>
                </div>

                {validationResult ? (
                  <div className="space-y-2 rounded-xl border border-slate-200 p-4 text-xs">
                    {validationResult.errors.length > 0 ? (
                      <ul className="space-y-1 text-rose-700">
                        {validationResult.errors.map((err, idx) => (
                          <li key={idx}>
                            <code className="font-mono text-[11px]">{err.field}</code>:{" "}
                            {err.message_ar}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="font-semibold text-emerald-700">
                        المستند مستوفٍ لجميع حقول مخطط ETA v1.0 وجاهز للإرسال.
                      </p>
                    )}
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="سجل مستندات الفاتورة الإلكترونية (Tax Submissions)" />
            <div className="overflow-x-auto p-4">
              {submissions.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  لا توجد مستندات مُجهّزة في سجل ETA بعد.
                </p>
              ) : (
                <table className="w-full text-start text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 text-start">الفاتورة</th>
                      <th className="py-2 text-start">البيئة / النوع</th>
                      <th className="py-2 text-start">الحالة</th>
                      <th className="py-2 text-start">UUID / المرجع</th>
                      <th className="py-2 text-start">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {submissions.map((sub) => (
                      <tr key={sub.id}>
                        <td className="py-2.5">
                          <Link
                            href={`/sales/${sub.sales_invoice_id}`}
                            className="font-mono font-bold text-brand-700 hover:underline"
                          >
                            {sub.invoice_number ?? sub.sales_invoice_id}
                          </Link>
                          <p className="text-[11px] text-slate-500">
                            {sub.customer_name_ar}
                          </p>
                        </td>
                        <td className="py-2.5 font-mono">
                          {sub.environment} / {sub.document_type}
                        </td>
                        <td className="py-2.5">
                          <Badge
                            variant={
                              sub.status === "accepted"
                                ? "emerald"
                                : sub.status === "rejected"
                                  ? "rose"
                                  : sub.status === "ready" || sub.status === "submitted"
                                    ? "amber"
                                    : "slate"
                            }
                          >
                            {sub.status}
                          </Badge>
                          {sub.rejection_reason ? (
                            <p className="mt-1 text-[10px] text-rose-700">
                              {sub.rejection_reason}
                            </p>
                          ) : null}
                        </td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-600">
                          {sub.eta_document_uuid ?? sub.idempotency_key}
                        </td>
                        <td className="py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewPayload(sub.payload_snapshot)}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] hover:bg-slate-50"
                            >
                              معاينة JSON
                            </button>
                            {canSubmitEta && sub.status !== "accepted" && sub.status !== "cancelled" ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() =>
                                  startTransition(async () => {
                                    const res = await recordEtaOutcomeAction({
                                      submissionId: sub.id,
                                      invoiceId: sub.sales_invoice_id,
                                      status: "cancelled",
                                    });
                                    setFeedback({ type: res.status, text: res.message });
                                  })
                                }
                                className="rounded border border-rose-200 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50"
                              >
                                إلغاء التجهيز
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </Card>

          {previewPayload ? (
            <Card>
              <CardHeader title="معاينة مستند ETA Document v1.0 JSON" />
              <pre
                dir="ltr"
                className="max-h-96 overflow-auto bg-slate-950 p-4 text-[11px] text-emerald-300"
              >
                {JSON.stringify(previewPayload, null, 2)}
              </pre>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* TAB 4: Auditable VAT Return Report */}
      {activeTab === "vat_report" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card>
              <p className="text-xs text-slate-500">ضريبة المخرجات (المبيعات)</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-rose-700">
                {formatMoney(outputVatTotal, currencyCode)}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">ضريبة المدخلات (المشتريات)</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700">
                {formatMoney(inputVatTotal, currencyCode)}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-slate-500">
                صافي الضريبة المستحقة / الدائنة
              </p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-brand-700">
                {formatMoney(netVatPayable, currencyCode)}
              </p>
            </Card>
          </div>

          <Card>
            <CardHeader
              title="تقرير إقرار ضريبة القيمة المضافة التفصيلي (مع التتبع للمستندات)"
              subtitle="محسوب من الفواتير والمرتجعات المرحّلة فقط بالعملة الوظيفية"
              action={
                <button
                  type="button"
                  onClick={handleExportVatCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>تصدير CSV</span>
                </button>
              }
            />
            <div className="overflow-x-auto p-4">
              {vatReportRows.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  لا توجد فواتير مبيعات أو مشتريات مرحّلة في النطاق الحالي.
                </p>
              ) : (
                <table className="w-full text-start text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 text-start">الاتجاه</th>
                      <th className="py-2 text-end">النسبة %</th>
                      <th className="py-2 text-end">المستندات</th>
                      <th className="py-2 text-end">الوعاء الضريبي</th>
                      <th className="py-2 text-end">قيمة الضريبة</th>
                      <th className="py-2 text-end">الإجمالي</th>
                      <th className="py-2 text-start">عينة المستندات المصدر</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vatReportRows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5">
                          <Badge
                            variant={
                              row.direction === "output_sales" ? "brand" : "emerald"
                            }
                          >
                            {row.direction === "output_sales"
                              ? "مخرجات (مبيعات)"
                              : "مدخلات (مشتريات)"}
                          </Badge>
                        </td>
                        <td className="py-2.5 text-end font-mono font-bold">
                          {row.tax_rate}%
                        </td>
                        <td className="py-2.5 text-end font-mono">
                          {row.document_count}
                        </td>
                        <td className="py-2.5 text-end font-mono tabular-nums">
                          {formatMoney(row.taxable_base, currencyCode)}
                        </td>
                        <td className="py-2.5 text-end font-mono font-bold tabular-nums">
                          {formatMoney(row.tax_amount, currencyCode)}
                        </td>
                        <td className="py-2.5 text-end font-mono tabular-nums">
                          {formatMoney(row.gross_total, currencyCode)}
                        </td>
                        <td className="py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {row.sample_documents.slice(0, 4).map((doc) => (
                              <Link
                                key={doc.id}
                                href={`/${doc.kind}/${doc.id}`}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 font-mono text-[10px] text-brand-700 hover:bg-brand-50"
                              >
                                <span>{doc.invoice_number}</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </Link>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
