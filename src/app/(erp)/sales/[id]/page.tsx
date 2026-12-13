import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, ExternalLink } from "lucide-react";
import { InvoiceDetailActions } from "@/components/commercial/InvoiceDetailActions";
import { InvoiceEtaPanel } from "@/components/commercial/InvoiceEtaPanel";
import { InvoiceIntegrationsAndAttachmentsPanel } from "@/components/commercial/InvoiceIntegrationsAndAttachmentsPanel";
import { InvoicePaymentSettlementPanel } from "@/components/commercial/InvoicePaymentSettlementPanel";
import {
  BrandedPrintFooter,
  BrandedPrintLetterhead,
} from "@/components/print/BrandedPrintLetterhead";
import { PrintDocumentButton } from "@/components/print/PrintDocumentButton";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import {
  formatAmountOnly,
  formatMoney,
  JOURNAL_STATUS_LABELS,
} from "@/lib/accounting/format";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getSalesInvoiceDetail } from "@/lib/commercial/queries";
import { getInvoiceEtaSubmissions } from "@/lib/finance/phase3-queries";
import { getInvoiceIntegrationsData } from "@/lib/integrations/queries";
import { getTreasuryAccounts } from "@/lib/treasury/queries";
import { getInvoiceSettlementSummary } from "@/lib/wave5/queries";

export default async function SalesInvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return (
      <Card>
        <p className="text-sm text-slate-600">يرجى تسجيل الدخول أولًا.</p>
      </Card>
    );
  }

  const [detail, etaSubmissions, treasuryAccounts, integData] = await Promise.all([
    getSalesInvoiceDetail(ctx.activeTenant.id, id),
    getInvoiceEtaSubmissions(ctx.activeTenant.id, id),
    getTreasuryAccounts(ctx.activeTenant.id),
    getInvoiceIntegrationsData(ctx.activeTenant.id, "sales_invoice", id),
  ]);
  if (!detail) notFound();

  const { invoice, lines } = detail;
  const fallbackPaid =
    invoice.status === "posted" && invoice.payment_mode === "cash"
      ? invoice.grand_total
      : 0;
  const settlement = await getInvoiceSettlementSummary(
    ctx.activeTenant.id,
    "sales",
    invoice.id,
    fallbackPaid,
    invoice.grand_total
  );
  const statusMeta = JOURNAL_STATUS_LABELS[invoice.status] ?? {
    label: invoice.status,
    variant: "slate" as const,
  };

  return (
    <div className="space-y-6">
      <BrandedPrintLetterhead
        companyName={ctx.activeTenant.name}
        legalName={ctx.activeTenant.legal_name}
        documentTitle={
          invoice.document_type === "return"
            ? "إشعار مرتجع مبيعات"
            : "فاتورة مبيعات ضريبية"
        }
        documentNumber={invoice.invoice_number}
        documentDate={invoice.invoice_date}
        statusLabel={statusMeta.label}
        partyLabel={invoice.customer_name_ar}
        branchLabel={invoice.branch_name}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-mono text-xl font-bold text-slate-900 dark:text-slate-100">
              {invoice.invoice_number ?? "فاتورة مبيعات (مسودة)"}
            </h1>
            <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
            <Badge variant="slate">
              {invoice.payment_mode === "credit" ? "آجل" : "نقدي"}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            العميل: {invoice.customer_name_ar} • تاريخ الفاتورة: {invoice.invoice_date} • الاستحقاق: {invoice.due_date}
          </p>
        </div>

        <div className="no-print flex items-center gap-2">
          <PrintDocumentButton />
          <Link
            href="/sales"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <ArrowRight className="h-4 w-4" />
            <span>العودة للمبيعات</span>
          </Link>
        </div>
      </div>

      <InvoiceDetailActions
        mode="sales"
        invoiceId={invoice.id}
        status={invoice.status}
        invoiceDate={invoice.invoice_date}
        canPost={hasTenantPermission(ctx, "sales.post")}
        canReverse={hasTenantPermission(ctx, "sales.reverse")}
      />

      <InvoiceEtaPanel
        invoiceId={invoice.id}
        invoiceStatus={invoice.status}
        eInvoiceStatus={invoice.e_invoice_status}
        eInvoiceUuid={invoice.e_invoice_uuid}
        submissions={etaSubmissions}
        canSubmitEta={hasTenantPermission(ctx, "eta.submit")}
      />

      <InvoicePaymentSettlementPanel
        invoiceKind="sales"
        invoiceId={invoice.id}
        invoiceStatus={invoice.status}
        documentType={invoice.document_type}
        grandTotal={invoice.grand_total}
        currencyCode={invoice.currency_code}
        settlement={settlement}
        treasuryAccounts={treasuryAccounts}
        canRegisterPayment={
          hasTenantPermission(ctx, "treasury.vouchers.create") &&
          hasTenantPermission(ctx, "treasury.vouchers.post")
        }
      />

      {integData.migrationReady ? (
        <InvoiceIntegrationsAndAttachmentsPanel
          mode="sales"
          invoiceId={invoice.id}
          invoiceNumber={invoice.invoice_number ?? invoice.id.slice(0, 8)}
          invoiceStatus={invoice.status}
          documentType={invoice.document_type}
          grandTotalFormatted={formatMoney(invoice.grand_total, invoice.currency_code)}
          balanceDue={settlement.balance_due}
          integrations={integData.integrations}
          paymentLinks={integData.paymentLinks}
          attachments={integData.attachments}
          treasuryAccounts={treasuryAccounts}
          canDispatch={
            hasTenantPermission(ctx, "integrations.dispatch") ||
            hasTenantPermission(ctx, "sales.create")
          }
        />
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Card className="p-5">
          <p className="text-xs text-slate-500">الإجمالي النهائي</p>
          <p className="mt-1 font-mono text-lg font-bold tabular-nums text-brand-700 dark:text-brand-300">
            {formatMoney(invoice.grand_total, invoice.currency_code)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">تكلفة البضاعة (COGS)</p>
          <p className="mt-1 font-mono text-lg font-bold tabular-nums">
            {formatMoney(invoice.total_cogs, invoice.currency_code)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">الربح الإجمالي للفاتورة</p>
          <p className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMoney(invoice.subtotal - invoice.total_cogs, invoice.currency_code)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">الربط المحاسبي (GL)</p>
          <div className="mt-1.5 flex flex-wrap gap-2 text-xs">
            {invoice.journal_entry_id ? (
              <Link
                href={`/accounting/journals/${invoice.journal_entry_id}`}
                className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline dark:text-brand-300"
              >
                <span>قيد الترحيل</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <span className="text-slate-400">لم يُرحل بعد</span>
            )}
            {invoice.reversal_journal_entry_id ? (
              <Link
                href={`/accounting/journals/${invoice.reversal_journal_entry_id}`}
                className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:underline"
              >
                <span>القيد العكسي</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            ) : null}
          </div>
        </Card>
      </div>

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
          بنود الفاتورة
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <th className="py-2 text-start">#</th>
                <th className="py-2 text-start">الصنف</th>
                <th className="py-2 text-end">الكمية</th>
                <th className="py-2 text-end">سعر الوحدة</th>
                <th className="py-2 text-end">الخصم</th>
                <th className="py-2 text-end">الضريبة</th>
                <th className="py-2 text-end">الإجمالي</th>
                <th className="py-2 text-end">تكلفة COGS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {lines.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 font-mono text-slate-400">{l.line_number}</td>
                  <td className="py-2.5">
                    <p className="font-medium text-slate-900 dark:text-slate-100">
                      {l.item_name_ar}
                    </p>
                    <p className="font-mono text-[10px] text-slate-500">{l.item_sku}</p>
                  </td>
                  <td className="py-2.5 text-end font-mono tabular-nums">
                    {formatAmountOnly(l.qty)}
                  </td>
                  <td className="py-2.5 text-end font-mono tabular-nums">
                    {formatMoney(l.unit_price, invoice.currency_code)}
                  </td>
                  <td className="py-2.5 text-end font-mono tabular-nums">
                    {formatMoney(l.discount_amount, invoice.currency_code)}
                  </td>
                  <td className="py-2.5 text-end font-mono tabular-nums">
                    {formatMoney(l.line_tax, invoice.currency_code)} ({l.tax_rate}%)
                  </td>
                  <td className="py-2.5 text-end font-mono font-bold tabular-nums">
                    {formatMoney(l.line_total, invoice.currency_code)}
                  </td>
                  <td className="py-2.5 text-end font-mono tabular-nums text-slate-500">
                    {formatMoney(l.cogs_total, invoice.currency_code)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <BrandedPrintFooter companyName={ctx.activeTenant.name} />
    </div>
  );
}
