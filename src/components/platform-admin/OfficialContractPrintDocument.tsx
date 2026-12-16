import { MsHubLogo } from "@/components/ui/MsHubLogo";
import { formatMoney } from "@/lib/accounting/format";
import type { ContractClauseItem, ContractModuleScopeItem } from "@/types";

export interface OfficialContractDocumentProps {
  contractNumber: string;
  verificationCode: string;
  status: string;
  titleAr: string;
  issueDate: string;
  startDate: string;
  endDate: string | null;
  billingCycle: "monthly" | "annual";
  currencyCode: string;
  setupFee: number;
  recurringAmount: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  totalAmount: number;
  provider: {
    company_name_ar: string;
    company_name_en: string;
    website_url: string;
    designer_name_ar: string;
    designer_title_ar: string;
    support_email: string;
    support_phone: string | null;
    address_ar: string;
    tax_registration_number?: string | null;
    commercial_register?: string | null;
    logo_url?: string | null;
    stamp_label_ar?: string;
    bank_payment_details?: string | null;
  };
  client: {
    name: string;
    legal_name: string;
    logo_url?: string | null;
    tax_registration_number?: string | null;
    commercial_register?: string | null;
    address?: string | null;
    email?: string | null;
    phone?: string | null;
    representative_name?: string | null;
    representative_title?: string | null;
  };
  scope: {
    plan_name_ar?: string;
    max_branches?: number;
    max_users?: number;
    branches?: Array<{ code: string; name_ar: string; location?: string | null }>;
    modules?: ContractModuleScopeItem[];
  };
  clauses: ContractClauseItem[];
  specialTerms?: string | null;
  providerSignatoryName?: string | null;
  providerSignatoryTitle?: string | null;
  clientSignatoryName?: string | null;
  clientSignatoryTitle?: string | null;
}

export function OfficialContractPrintDocument({
  doc,
}: {
  doc: OfficialContractDocumentProps;
}) {
  const netSubtotal = Math.max(
    0,
    Number(doc.setupFee) + Number(doc.recurringAmount) - Number(doc.discountAmount)
  );

  return (
    <div
      dir="rtl"
      className="mx-auto w-full max-w-[210mm] rounded-2xl border border-slate-300 bg-white p-6 text-slate-900 shadow-lg print:max-w-none print:rounded-none print:border-0 print:p-2 print:shadow-none sm:p-10"
    >
      {/* Official Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b-2 border-[#163A9E] pb-5">
        <div className="space-y-1">
          <MsHubLogo
            size="md"
            theme="light"
            customLogoUrl={doc.provider.logo_url}
            subtitle={doc.provider.website_url}
          />
          <p className="text-[11px] font-bold text-slate-600">
            {doc.provider.company_name_ar}
          </p>
        </div>

        <div className="text-center">
          <p className="inline-block rounded-full bg-[#FCE2DC] px-3 py-0.5 text-[10px] font-extrabold text-[#C84326]">
            وثيقة تعاقدية رسمية — MK ERP SaaS
          </p>
          <h2 className="mt-1.5 text-lg font-black text-[#163A9E] sm:text-xl">
            {doc.titleAr}
          </h2>
          <p className="mt-1 font-mono text-[11px] text-slate-600" dir="ltr">
            Contract No: <strong>{doc.contractNumber || "MSHUB-CTR-NEW"}</strong> •
            Verify: <strong>{doc.verificationCode || "VERIFIED"}</strong>
          </p>
        </div>

        <div className="flex flex-col items-end gap-1.5">
          {doc.client.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={doc.client.logo_url}
              alt={doc.client.name}
              className="h-14 w-24 rounded-xl border border-slate-200 bg-white object-contain p-1"
            />
          ) : (
            <div className="flex h-14 w-24 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-2 text-center text-[10px] font-bold text-slate-500">
              {doc.client.name}
            </div>
          )}
          <p className="font-mono text-[10.5px] text-slate-500">
            تاريخ التحرير: {doc.issueDate}
          </p>
        </div>
      </div>

      {/* Contracting Parties Grid */}
      <div className="mt-6 grid grid-cols-1 gap-4 print:grid-cols-2 sm:grid-cols-2">
        {/* Party 1 */}
        <div className="print-break-avoid rounded-xl border border-[#185ADB]/25 bg-[#F8FAFF] p-4">
          <div className="mb-2 flex items-center justify-between border-b border-[#185ADB]/15 pb-1.5">
            <h3 className="text-xs font-black text-[#163A9E]">
              الطرف الأول (الشركة المصممة والمرخِّصة)
            </h3>
            <span className="font-mono text-[10px] font-bold text-[#F06A4E]" dir="ltr">
              {doc.provider.company_name_en}
            </span>
          </div>
          <dl className="space-y-1 text-[11.5px] text-slate-700">
            <div>
              <dt className="inline font-bold">الكيان: </dt>
              <dd className="inline">{doc.provider.company_name_ar}</dd>
            </div>
            <div>
              <dt className="inline font-bold">المصمم ومهندس النظام: </dt>
              <dd className="inline">{doc.provider.designer_name_ar}</dd>
            </div>
            <div>
              <dt className="inline font-bold">الصفة: </dt>
              <dd className="inline">{doc.provider.designer_title_ar}</dd>
            </div>
            <div>
              <dt className="inline font-bold">الموقع الرسمي: </dt>
              <dd className="inline font-mono text-[#163A9E]" dir="ltr">
                {doc.provider.website_url}
              </dd>
            </div>
            <div>
              <dt className="inline font-bold">التواصل: </dt>
              <dd className="inline font-mono" dir="ltr">
                {doc.provider.support_email}
                {doc.provider.support_phone ? ` • ${doc.provider.support_phone}` : ""}
              </dd>
            </div>
            <div>
              <dt className="inline font-bold">العنوان: </dt>
              <dd className="inline">{doc.provider.address_ar}</dd>
            </div>
            {doc.provider.tax_registration_number || doc.provider.commercial_register ? (
              <div>
                <dt className="inline font-bold">التسجيل الضريبي / السجل: </dt>
                <dd className="inline font-mono">
                  {doc.provider.tax_registration_number || "—"} /{" "}
                  {doc.provider.commercial_register || "—"}
                </dd>
              </div>
            ) : null}
          </dl>
        </div>

        {/* Party 2 */}
        <div className="print-break-avoid rounded-xl border border-slate-300 bg-slate-50/70 p-4">
          <div className="mb-2 flex items-center justify-between border-b border-slate-200 pb-1.5">
            <h3 className="text-xs font-black text-slate-900">
              الطرف الثاني (الشركة المشتركة والمرخَّص لها)
            </h3>
            <span className="text-[10px] font-bold text-emerald-700">العميل المستفيد</span>
          </div>
          <dl className="space-y-1 text-[11.5px] text-slate-700">
            <div>
              <dt className="inline font-bold">الاسم القانوني: </dt>
              <dd className="inline font-bold text-slate-900">
                {doc.client.legal_name || doc.client.name}
              </dd>
            </div>
            <div>
              <dt className="inline font-bold">الاسم التجاري: </dt>
              <dd className="inline">{doc.client.name}</dd>
            </div>
            <div>
              <dt className="inline font-bold">رقم التسجيل الضريبي: </dt>
              <dd className="inline font-mono">
                {doc.client.tax_registration_number || "قيد التحديث"}
              </dd>
            </div>
            <div>
              <dt className="inline font-bold">السجل التجاري: </dt>
              <dd className="inline font-mono">
                {doc.client.commercial_register || "قيد التحديث"}
              </dd>
            </div>
            <div>
              <dt className="inline font-bold">المفوض بالتوقيع: </dt>
              <dd className="inline">
                {doc.client.representative_name || doc.clientSignatoryName || "—"} (
                {doc.client.representative_title || doc.clientSignatoryTitle || "المدير العام"})
              </dd>
            </div>
            <div>
              <dt className="inline font-bold">التواصل: </dt>
              <dd className="inline font-mono" dir="ltr">
                {doc.client.email || "—"} {doc.client.phone ? `• ${doc.client.phone}` : ""}
              </dd>
            </div>
            <div>
              <dt className="inline font-bold">العنوان: </dt>
              <dd className="inline">{doc.client.address || "—"}</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Subscription Quotas & Dates Summary */}
      <div className="print-break-avoid mt-5 grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-center sm:grid-cols-5">
        <div>
          <p className="text-[10px] text-slate-500">الباقة المتعاقد عليها</p>
          <p className="mt-0.5 text-xs font-extrabold text-[#163A9E]">
            {doc.scope.plan_name_ar || "مخصصة (Enterprise)"}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-slate-500">دورة الاشتراك</p>
          <p className="mt-0.5 text-xs font-bold">
            {doc.billingCycle === "annual" ? "سنوي (Annual)" : "شهري (Monthly)"}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-slate-500">الحد الأقصى للفروع</p>
          <p className="mt-0.5 font-mono text-xs font-bold">
            {doc.scope.max_branches ?? 1} فرع
          </p>
        </div>
        <div>
          <p className="text-[10px] text-slate-500">الحد الأقصى للمستخدمين</p>
          <p className="mt-0.5 font-mono text-xs font-bold">
            {doc.scope.max_users ?? 5} مستخدم
          </p>
        </div>
        <div>
          <p className="text-[10px] text-slate-500">مدة التعاقد</p>
          <p className="mt-0.5 font-mono text-[11px] font-bold">
            {doc.startDate} → {doc.endDate || "مفتوح"}
          </p>
        </div>
      </div>

      {/* Authorized Branches & Enabled Modules Scope */}
      <div className="print-break-avoid mt-5 space-y-3">
        <h3 className="border-r-4 border-[#F06A4E] pr-2.5 text-xs font-black text-slate-900">
          أولاً: النطاق التشغيلي — الفروع والموديولات المفعّلة للطرف الثاني
        </h3>

        {doc.scope.branches && doc.scope.branches.length > 0 ? (
          <div className="rounded-xl border border-slate-200 p-3">
            <p className="mb-1.5 text-[11px] font-bold text-slate-700">
              الفروع المشمولة بالترخيص ({doc.scope.branches.length}):
            </p>
            <div className="flex flex-wrap gap-2">
              {doc.scope.branches.map((br) => (
                <span
                  key={br.code}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px]"
                >
                  <strong className="font-mono text-[#163A9E]">{br.code}</strong>
                  <span>{br.name_ar}</span>
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {doc.scope.modules && doc.scope.modules.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <table className="w-full text-right text-[11px]">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th className="px-3 py-2 font-bold">#</th>
                  <th className="px-3 py-2 font-bold">الوحدة / الموديول</th>
                  <th className="px-3 py-2 font-bold">نطاق الفروع المصرح بها</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {doc.scope.modules.map((mod, idx) => (
                  <tr key={mod.module_key}>
                    <td className="px-3 py-1.5 font-mono text-slate-500">{idx + 1}</td>
                    <td className="px-3 py-1.5 font-bold text-slate-900">{mod.title_ar}</td>
                    <td className="px-3 py-1.5 text-slate-600">
                      {mod.all_branches || mod.branch_names.length === 0
                        ? "مفعّل في جميع فروع الشركة"
                        : mod.branch_names.join("، ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {/* Financial Table */}
      <div className="print-break-avoid mt-5 space-y-2.5">
        <h3 className="border-r-4 border-[#185ADB] pr-2.5 text-xs font-black text-slate-900">
          ثانياً: المقابل المالي وجدول السداد
        </h3>
        <div className="overflow-hidden rounded-xl border border-slate-200">
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-100 text-slate-700">
              <tr>
                <th className="px-3 py-2 font-bold">البند المالي</th>
                <th className="px-3 py-2 text-left font-bold">القيمة ({doc.currencyCode})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="px-3 py-2">رسوم التأسيس والإعداد والتدريب (لمرة واحدة)</td>
                <td className="px-3 py-2 text-left font-mono font-semibold">
                  {formatMoney(doc.setupFee, doc.currencyCode)}
                </td>
              </tr>
              <tr>
                <td className="px-3 py-2">
                  قيمة الاشتراك الدوري (
                  {doc.billingCycle === "annual" ? "سنوي" : "شهري"})
                </td>
                <td className="px-3 py-2 text-left font-mono font-semibold">
                  {formatMoney(doc.recurringAmount, doc.currencyCode)}
                </td>
              </tr>
              {doc.discountAmount > 0 ? (
                <tr>
                  <td className="px-3 py-2 text-emerald-700">خصم تعاقدي خاص</td>
                  <td className="px-3 py-2 text-left font-mono font-semibold text-emerald-700">
                    - {formatMoney(doc.discountAmount, doc.currencyCode)}
                  </td>
                </tr>
              ) : null}
              <tr>
                <td className="px-3 py-2">صافي قيمة التعاقد قبل الضريبة</td>
                <td className="px-3 py-2 text-left font-mono font-semibold">
                  {formatMoney(netSubtotal, doc.currencyCode)}
                </td>
              </tr>
              <tr>
                <td className="px-3 py-2">
                  ضريبة القيمة المضافة ({Math.round(doc.taxRate * 100)}%)
                </td>
                <td className="px-3 py-2 text-left font-mono font-semibold">
                  {formatMoney(doc.taxAmount, doc.currencyCode)}
                </td>
              </tr>
              <tr className="bg-[#F5F8FF] font-black text-[#163A9E]">
                <td className="px-3 py-2.5 text-sm">الإجمالي النهائي المستحق بموجب العقد</td>
                <td className="px-3 py-2.5 text-left font-mono text-sm">
                  {formatMoney(doc.totalAmount, doc.currencyCode)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        {doc.provider.bank_payment_details ? (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            <strong>بيانات السداد والتحويل البنكي:</strong> {doc.provider.bank_payment_details}
          </p>
        ) : null}
      </div>

      {/* Legal Clauses */}
      <div className="mt-5 space-y-2.5">
        <h3 className="border-r-4 border-[#F06A4E] pr-2.5 text-xs font-black text-slate-900">
          ثالثاً: البنود والأحكام القانونية التعاقدية
        </h3>
        <div className="space-y-2">
          {doc.clauses.map((clause, idx) => (
            <div
              key={clause.id || idx}
              className="print-break-avoid rounded-lg border border-slate-200/80 px-3.5 py-2.5 text-[11.5px]"
            >
              <p className="font-extrabold text-slate-900">
                البند ({idx + 1}): {clause.title_ar}
              </p>
              <p className="mt-0.5 leading-relaxed text-slate-700">{clause.body_ar}</p>
            </div>
          ))}
        </div>
        {doc.specialTerms ? (
          <div className="print-break-avoid rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-[11.5px]">
            <p className="font-extrabold text-amber-900">شروط وملاحظات إضافية خاصة:</p>
            <p className="mt-1 leading-relaxed text-slate-800 whitespace-pre-line">
              {doc.specialTerms}
            </p>
          </div>
        ) : null}
      </div>

      {/* Dual Signatures & Official Stamp Section */}
      <div className="print-break-avoid mt-7 grid grid-cols-2 gap-6 border-t-2 border-slate-200 pt-5">
        <div className="rounded-xl border border-[#185ADB]/25 p-4">
          <p className="text-xs font-black text-[#163A9E]">
            عن الطرف الأول — {doc.provider.company_name_en}
          </p>
          <p className="mt-1 text-[11px] font-bold text-slate-800">
            الاسم: {doc.providerSignatoryName || doc.provider.designer_name_ar}
          </p>
          <p className="text-[11px] text-slate-600">
            الصفة: {doc.providerSignatoryTitle || doc.provider.designer_title_ar}
          </p>
          <div className="mt-5 flex items-end justify-between border-t border-dashed border-slate-300 pt-3 text-[10px] text-slate-500">
            <span>التوقيع والختم الرسمي</span>
            <span className="rounded-md border border-[#185ADB]/30 bg-[#F4F7FF] px-2 py-0.5 font-bold text-[#163A9E]">
              {doc.provider.stamp_label_ar || "MS.HUB Official Stamp"}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-300 p-4">
          <p className="text-xs font-black text-slate-900">
            عن الطرف الثاني — {doc.client.legal_name || doc.client.name}
          </p>
          <p className="mt-1 text-[11px] font-bold text-slate-800">
            الاسم: {doc.clientSignatoryName || doc.client.representative_name || "...................."}
          </p>
          <p className="text-[11px] text-slate-600">
            الصفة: {doc.clientSignatoryTitle || doc.client.representative_title || "المفوض بالتوقيع"}
          </p>
          <div className="mt-5 flex items-end justify-between border-t border-dashed border-slate-300 pt-3 text-[10px] text-slate-500">
            <span>التوقيع وختم الشركة</span>
            <span>التاريخ: ____ / ____ / 202__</span>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="mt-6 flex flex-wrap items-center justify-between border-t border-slate-200 pt-3 text-[10px] text-slate-500">
        <span>
          تم تصميم وهندسة منظومة MK ERP وإصدار هذا العقد بواسطة {doc.provider.company_name_en}
        </span>
        <span className="font-mono text-[#163A9E]" dir="ltr">
          {doc.provider.website_url} • {doc.contractNumber}
        </span>
      </div>
    </div>
  );
}
