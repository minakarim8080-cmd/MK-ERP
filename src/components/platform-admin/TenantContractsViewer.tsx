"use client";

import { useState } from "react";
import { FileText, Printer, X } from "lucide-react";
import {
  OfficialContractPrintDocument,
  type OfficialContractDocumentProps,
} from "@/components/platform-admin/OfficialContractPrintDocument";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { formatMoney } from "@/lib/accounting/format";
import type {
  PlatformProviderProfile,
  PlatformSubscriptionContractRecord,
  TenantRecord,
} from "@/types";

export function TenantContractsViewer({
  tenant,
  provider,
  contracts,
}: {
  tenant: TenantRecord;
  provider: PlatformProviderProfile;
  contracts: PlatformSubscriptionContractRecord[];
}) {
  const [selected, setSelected] = useState<PlatformSubscriptionContractRecord | null>(
    null
  );

  if (contracts.length === 0) return null;

  const toDocProps = (
    c: PlatformSubscriptionContractRecord
  ): OfficialContractDocumentProps => ({
    contractNumber: c.contract_number,
    verificationCode: c.verification_code,
    status: c.status,
    titleAr: c.title_ar,
    issueDate: c.issue_date,
    startDate: c.start_date,
    endDate: c.end_date,
    billingCycle: c.billing_cycle,
    currencyCode: c.currency_code,
    setupFee: c.setup_fee,
    recurringAmount: c.recurring_amount,
    discountAmount: c.discount_amount,
    taxRate: c.tax_rate,
    taxAmount: c.tax_amount,
    totalAmount: c.total_amount,
    provider: {
      company_name_ar:
        String(c.provider_snapshot?.company_name_ar ?? "") || provider.company_name_ar,
      company_name_en:
        String(c.provider_snapshot?.company_name_en ?? "") || provider.company_name_en,
      website_url: String(c.provider_snapshot?.website_url ?? "") || provider.website_url,
      designer_name_ar:
        String(c.provider_snapshot?.designer_name_ar ?? "") || provider.designer_name_ar,
      designer_title_ar:
        String(c.provider_snapshot?.designer_title_ar ?? "") || provider.designer_title_ar,
      support_email:
        String(c.provider_snapshot?.support_email ?? "") || provider.support_email,
      support_phone:
        String(c.provider_snapshot?.support_phone ?? "") || provider.support_phone,
      address_ar: String(c.provider_snapshot?.address_ar ?? "") || provider.address_ar,
      tax_registration_number:
        (c.provider_snapshot?.tax_registration_number as string | null) ??
        provider.tax_registration_number,
      commercial_register:
        (c.provider_snapshot?.commercial_register as string | null) ??
        provider.commercial_register,
      logo_url: (c.provider_snapshot?.logo_url as string | null) ?? provider.logo_url,
      stamp_label_ar:
        String(c.provider_snapshot?.stamp_label_ar ?? "") || provider.stamp_label_ar,
      bank_payment_details:
        (c.provider_snapshot?.bank_payment_details as string | null) ??
        provider.bank_payment_details,
    },
    client: {
      name: String(c.client_snapshot?.name ?? "") || tenant.name,
      legal_name:
        String(c.client_snapshot?.legal_name ?? "") || tenant.legal_name || tenant.name,
      logo_url:
        (c.client_snapshot?.logo_url as string | null) ?? tenant.settings?.logo_url,
      tax_registration_number:
        (c.client_snapshot?.tax_registration_number as string | null) ??
        tenant.settings?.tax_registration_number,
      commercial_register:
        (c.client_snapshot?.commercial_register as string | null) ??
        tenant.settings?.commercial_register,
      address:
        (c.client_snapshot?.address as string | null) ??
        tenant.settings?.company_address,
      email: (c.client_snapshot?.email as string | null) ?? tenant.billing_email,
      phone: (c.client_snapshot?.phone as string | null) ?? tenant.billing_phone,
      representative_name:
        (c.client_snapshot?.representative_name as string | null) ??
        tenant.settings?.representative_name,
      representative_title:
        (c.client_snapshot?.representative_title as string | null) ??
        tenant.settings?.representative_title,
    },
    scope: c.scope_snapshot ?? {},
    clauses: c.clauses ?? [],
    specialTerms: c.special_terms,
    providerSignatoryName: c.provider_signatory_name,
    providerSignatoryTitle: c.provider_signatory_title,
    clientSignatoryName: c.client_signatory_name,
    clientSignatoryTitle: c.client_signatory_title,
  });

  return (
    <div className="space-y-4">
      <Card className="no-print">
        <CardHeader
          title="العقود الرسمية المعتمدة مع MS.HUB Digital"
          subtitle="يمكنك استعراض وطباعة نسخة PDF رسمية من عقد اشتراك الشركة"
          action={<Badge variant="brand">{contracts.length} عقد</Badge>}
        />
        <div className="divide-y divide-slate-100 p-4 dark:divide-slate-800">
          {contracts.map((c) => (
            <div
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-brand-700">
                    {c.contract_number}
                  </span>
                  <Badge variant={c.status === "signed" ? "emerald" : "brand"}>
                    {c.status === "signed" ? "موقّع ومعتمد" : "صادر رسميًا"}
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                  {c.title_ar} — الإجمالي:{" "}
                  {formatMoney(c.total_amount, c.currency_code)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(selected?.id === c.id ? null : c)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-brand-800"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>{selected?.id === c.id ? "إخفاء المعاينة" : "عرض وطباعة العقد"}</span>
              </button>
            </div>
          ))}
        </div>
      </Card>

      {selected ? (
        <div className="space-y-3">
          <div className="no-print flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#163A9E] px-4 py-2 text-xs font-bold text-white"
            >
              <Printer className="h-4 w-4" />
              <span>طباعة / حفظ كـ PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
            >
              <X className="h-4 w-4" />
              <span>إغلاق</span>
            </button>
          </div>
          <OfficialContractPrintDocument doc={toDocProps(selected)} />
        </div>
      ) : null}
    </div>
  );
}
