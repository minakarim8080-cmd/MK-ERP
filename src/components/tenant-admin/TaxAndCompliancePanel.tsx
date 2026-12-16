"use client";

import { useActionState } from "react";
import Link from "next/link";
import { CreditCard, ExternalLink, FileBadge2, Percent, Plus, Save } from "lucide-react";
import {
  createTaxRateAction,
  type CommercialActionState,
} from "@/app/actions/commercial";
import {
  updateTenantComplianceSettingsAction,
  type TenantActionState,
} from "@/app/actions/tenant-admin";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import type { AccountRecord, TaxRateRecord, TenantSettingsRecord } from "@/types";

const INITIAL_TAX_STATE: CommercialActionState = {
  status: "idle",
  message: null,
};
const INITIAL_COMPLIANCE_STATE: TenantActionState = {
  status: "idle",
  message: null,
};

interface TaxAndCompliancePanelProps {
  settings: TenantSettingsRecord;
  taxRates: TaxRateRecord[];
  postableAccounts: AccountRecord[];
  canManageSettings: boolean;
  canManageTaxes: boolean;
  isEtaActive?: boolean;
  isPaymentGatewayActive?: boolean;
}

export function TaxAndCompliancePanel({
  settings,
  taxRates,
  postableAccounts,
  canManageSettings,
  canManageTaxes,
  isEtaActive = false,
  isPaymentGatewayActive = false,
}: TaxAndCompliancePanelProps) {
  const [complianceState, complianceAction, isSavingCompliance] = useActionState(
    updateTenantComplianceSettingsAction,
    INITIAL_COMPLIANCE_STATE
  );
  const [taxState, taxAction, isCreatingTax] = useActionState(
    createTaxRateAction,
    INITIAL_TAX_STATE
  );
  const defaultOutGl =
    postableAccounts.find((a) => a.account_code === "223100")?.id ?? "";
  const defaultInGl =
    postableAccounts.find((a) => a.account_code === "124100")?.id ?? "";
  const accountMap = new Map(postableAccounts.map((a) => [a.id, a]));

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Egyptian Tax Registration, ETA Readiness & Payment Gateway Readiness */}
      <Card className="lg:col-span-7">
        <CardHeader
          title="الضرائب، جاهزية الفاتورة الإلكترونية (ETA)، وبوابات الدفع"
          subtitle="إعدادات تهيئة الامتثال الضريبي وترقيم المستندات (للتجهيز ولا تُرسل بيانات حية بعد)"
          action={
            <FileBadge2 className="h-4 w-4 text-brand-600" aria-hidden="true" />
          }
        />

        <form action={complianceAction} className="space-y-5 p-5">
          {complianceState.message ? (
            <div
              role="status"
              className={
                complianceState.status === "success"
                  ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
                  : "rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
              }
            >
              {complianceState.message}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="tax_registration_number"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                رقم التسجيل الضريبي (9 أرقام)
              </label>
              <input
                id="tax_registration_number"
                name="tax_registration_number"
                type="text"
                dir="ltr"
                maxLength={9}
                disabled={!canManageSettings}
                defaultValue={settings.tax_registration_number ?? ""}
                placeholder="100200300"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left font-mono text-xs text-slate-900 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="commercial_register"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                رقم السجل التجاري
              </label>
              <input
                id="commercial_register"
                name="commercial_register"
                type="text"
                dir="ltr"
                disabled={!canManageSettings}
                defaultValue={settings.commercial_register ?? ""}
                placeholder="CR-98765"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left font-mono text-xs text-slate-900 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="tax_activity_code"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                كود النشاط الضريبي (ETA)
              </label>
              <input
                id="tax_activity_code"
                name="tax_activity_code"
                type="text"
                dir="ltr"
                disabled={!canManageSettings}
                defaultValue={settings.tax_activity_code ?? ""}
                placeholder="4641"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left font-mono text-xs text-slate-900 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                جاهزية الربط مع منظومة الفاتورة الإلكترونية (ETA Readiness)
              </p>
              <div className="flex items-center gap-2">
                <Link
                  href="/settings/tax-eta"
                  className="inline-flex items-center gap-1 rounded-md border border-brand-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-50"
                >
                  <span>مركز الضرائب وETA الكامل</span>
                  <ExternalLink className="h-3 w-3" />
                </Link>
                <Badge
                  variant={
                    isEtaActive || settings.eta_environment === "production"
                      ? "emerald"
                      : settings.eta_environment === "preprod"
                        ? "amber"
                        : "slate"
                  }
                >
                  {isEtaActive || settings.eta_environment === "production"
                    ? "مفعّل"
                    : settings.eta_environment === "preprod"
                      ? "اختبار — قيد التفعيل"
                      : "قيد التفعيل"}
                </Badge>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="eta_environment"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  بيئة منظومة الضرائب
                </label>
                <select
                  id="eta_environment"
                  name="eta_environment"
                  disabled={!canManageSettings}
                  defaultValue={settings.eta_environment ?? "disabled"}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="disabled">غير مفعّل حاليًا (Disabled)</option>
                  <option value="preprod">بيئة الاختبار (Pre-Production)</option>
                  <option value="production">البيئة الإنتاجية (Production)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="eta_client_id_masked"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  معرّف العميل المرجعي (Client ID — غير سري)
                </label>
                <input
                  id="eta_client_id_masked"
                  name="eta_client_id_masked"
                  type="text"
                  dir="ltr"
                  disabled={!canManageSettings}
                  defaultValue={settings.eta_client_id_masked ?? ""}
                  placeholder="eta-client-xxxx"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left font-mono text-xs text-slate-900 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label
                htmlFor="prefix_sales"
                className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
              >
                بادئة المبيعات
              </label>
              <input
                id="prefix_sales"
                name="prefix_sales"
                type="text"
                dir="ltr"
                disabled={!canManageSettings}
                defaultValue={settings.document_prefixes?.sales ?? "INV-"}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label
                htmlFor="prefix_purchases"
                className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
              >
                بادئة المشتريات
              </label>
              <input
                id="prefix_purchases"
                name="prefix_purchases"
                type="text"
                dir="ltr"
                disabled={!canManageSettings}
                defaultValue={settings.document_prefixes?.purchases ?? "PINV-"}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label
                htmlFor="prefix_journal"
                className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
              >
                بادئة القيود
              </label>
              <input
                id="prefix_journal"
                name="prefix_journal"
                type="text"
                dir="ltr"
                disabled={!canManageSettings}
                defaultValue={settings.document_prefixes?.journal ?? "JE-"}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label
                htmlFor="prefix_voucher"
                className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
              >
                بادئة السندات
              </label>
              <input
                id="prefix_voucher"
                name="prefix_voucher"
                type="text"
                dir="ltr"
                disabled={!canManageSettings}
                defaultValue={settings.document_prefixes?.voucher ?? "TRV-"}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="mb-3 flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
                <CreditCard className="h-3.5 w-3.5 text-brand-600" />
                <span>تهيئة بوابة الدفع المستقبلية (Payment Hook)</span>
              </p>
              <Badge
                variant={
                  isPaymentGatewayActive ||
                  (settings.payment_gateway_provider &&
                    settings.payment_gateway_provider !== "none" &&
                    settings.payment_gateway_mode === "live")
                    ? "emerald"
                    : "slate"
                }
              >
                {isPaymentGatewayActive ||
                (settings.payment_gateway_provider &&
                  settings.payment_gateway_provider !== "none" &&
                  settings.payment_gateway_mode === "live")
                  ? "مفعّل"
                  : "قيد التفعيل"}
              </Badge>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="payment_gateway_provider"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  مزوّد الدفع المفضّل
                </label>
                <select
                  id="payment_gateway_provider"
                  name="payment_gateway_provider"
                  disabled={!canManageSettings}
                  defaultValue={settings.payment_gateway_provider ?? "none"}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="none">بدون بوابة دفع إلكتروني</option>
                  <option value="paymob">Paymob (مصر)</option>
                  <option value="fawry">Fawry (مصر)</option>
                  <option value="stripe">Stripe (دولي)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="payment_gateway_mode"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  وضع التشغيل
                </label>
                <select
                  id="payment_gateway_mode"
                  name="payment_gateway_mode"
                  disabled={!canManageSettings}
                  defaultValue={settings.payment_gateway_mode ?? "sandbox"}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="sandbox">اختباري (Sandbox)</option>
                  <option value="live">فعلي (Live — لاحقًا)</option>
                </select>
              </div>
            </div>
          </div>

          {canManageSettings ? (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSavingCompliance}
                className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>
                  {isSavingCompliance
                    ? "جاري الحفظ..."
                    : "حفظ إعدادات الضرائب والامتثال"}
                </span>
              </button>
            </div>
          ) : null}
        </form>
      </Card>

      {/* Configurable Tax Rates (tax_rates) */}
      <Card className="lg:col-span-5">
        <CardHeader
          title="معدلات الضرائب المعتمدة (Tax Rates)"
          subtitle="تُربط تلقائيًا بحسابات ضريبة المخرجات والمدخلات في الفواتير"
          action={<Percent className="h-4 w-4 text-brand-600" />}
        />

        <div className="space-y-4 p-5">
          {taxRates.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
              لا توجد معدلات ضريبية مسجلة لهذه الشركة بعد.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {taxRates.map((rate) => {
                const outAcc = rate.output_tax_gl_account_id
                  ? accountMap.get(rate.output_tax_gl_account_id)
                  : undefined;
                const inAcc = rate.input_tax_gl_account_id
                  ? accountMap.get(rate.input_tax_gl_account_id)
                  : undefined;
                return (
                  <div
                    key={rate.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {rate.name_ar}
                        </p>
                        {rate.is_default ? (
                          <Badge variant="brand">افتراضي</Badge>
                        ) : null}
                      </div>
                      <p className="font-mono text-[11px] text-slate-500">
                        {rate.code} • {rate.name_en}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-slate-500">
                        مخرجات:{" "}
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                          {outAcc ? `${outAcc.account_code} — ${outAcc.account_name_ar}` : "غير مربوط"}
                        </span>{" "}
                        • مدخلات:{" "}
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                          {inAcc ? `${inAcc.account_code} — ${inAcc.account_name_ar}` : "غير مربوط"}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-brand-700 dark:text-brand-300">
                        {rate.rate_percent.toFixed(2)}%
                      </span>
                      <Badge variant={rate.is_active ? "emerald" : "slate"}>
                        {rate.is_active ? "نشط" : "معطّل"}
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {canManageTaxes ? (
            <form
              action={taxAction}
              className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800"
            >
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                إضافة معدل ضريبي جديد
              </p>

              {taxState.message ? (
                <div
                  role="status"
                  className={
                    taxState.status === "success"
                      ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
                      : "rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                  }
                >
                  {taxState.message}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="tax-code"
                    className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                  >
                    الكود
                  </label>
                  <input
                    id="tax-code"
                    name="code"
                    type="text"
                    required
                    dir="ltr"
                    placeholder="VAT14"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-left font-mono text-xs uppercase dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tax-rate"
                    className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                  >
                    النسبة %
                  </label>
                  <input
                    id="tax-rate"
                    name="rate_percent"
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    required
                    dir="ltr"
                    defaultValue="14"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="tax-name-ar"
                    className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                  >
                    الاسم بالعربية
                  </label>
                  <input
                    id="tax-name-ar"
                    name="name_ar"
                    type="text"
                    required
                    placeholder="قيمة مضافة 14%"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tax-name-en"
                    className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                  >
                    الاسم بالإنجليزية
                  </label>
                  <input
                    id="tax-name-en"
                    name="name_en"
                    type="text"
                    required
                    dir="ltr"
                    placeholder="VAT 14%"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-left text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="tax-out-gl"
                    className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
                  >
                    حساب ضريبة المخرجات (مبيعات)
                  </label>
                  <select
                    id="tax-out-gl"
                    name="output_tax_gl_account_id"
                    defaultValue={defaultOutGl}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">اختر حساب ضريبة المخرجات...</option>
                    {postableAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.account_code} - {a.account_name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="tax-in-gl"
                    className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
                  >
                    حساب ضريبة المدخلات (مشتريات)
                  </label>
                  <select
                    id="tax-in-gl"
                    name="input_tax_gl_account_id"
                    defaultValue={defaultInGl}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">اختر حساب ضريبة المدخلات...</option>
                    {postableAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.account_code} - {a.account_name_ar}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={isCreatingTax}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-brand-700 dark:hover:bg-brand-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>
                  {isCreatingTax ? "جاري الإضافة..." : "إضافة معدل الضريبة"}
                </span>
              </button>
            </form>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
