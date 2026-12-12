import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, FileSpreadsheet } from "lucide-react";
import {
  BrandedPrintFooter,
  BrandedPrintLetterhead,
} from "@/components/print/BrandedPrintLetterhead";
import { PrintDocumentButton } from "@/components/print/PrintDocumentButton";
import { TreasurySubNav } from "@/components/treasury/TreasurySubNav";
import { VoucherDetailActions } from "@/components/treasury/VoucherDetailActions";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { formatMoney, JOURNAL_STATUS_LABELS } from "@/lib/accounting/format";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getTreasuryVoucherById } from "@/lib/treasury/queries";
import { VOUCHER_TYPE_LABELS } from "@/types";

export const metadata: Metadata = {
  title: "تفاصيل السند المالي",
};

interface VoucherDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function VoucherDetailPage({
  params,
}: VoucherDetailPageProps) {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">تفاصيل السند المالي</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const { id } = await params;
  const tenant = session.activeTenant;
  const voucher = await getTreasuryVoucherById(tenant.id, id);
  if (!voucher) notFound();

  const statusMeta = JOURNAL_STATUS_LABELS[voucher.status] ?? {
    label: voucher.status,
    variant: "slate" as const,
  };

  return (
    <div className="space-y-6">
      <BrandedPrintLetterhead
        companyName={tenant.name}
        legalName={tenant.legal_name}
        documentTitle={VOUCHER_TYPE_LABELS[voucher.voucher_type].ar}
        documentNumber={voucher.voucher_number}
        documentDate={voucher.voucher_date}
        statusLabel={statusMeta.label}
        partyLabel={voucher.party_name || voucher.description}
      />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100">
              {voucher.voucher_number ?? "مسودة سند مالي"}
            </h1>
            <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
            <Badge variant="brand">
              {VOUCHER_TYPE_LABELS[voucher.voucher_type].ar}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {voucher.description}
          </p>
        </div>

        <div className="no-print flex items-center gap-2">
          <PrintDocumentButton />
          <Link
            href="/treasury/vouchers"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <ArrowRight className="h-4 w-4" />
            <span>العودة لسجل السندات</span>
          </Link>
        </div>
      </div>

      <TreasurySubNav />

      <VoucherDetailActions
        voucherId={voucher.id}
        status={voucher.status}
        voucherDate={voucher.voucher_date}
        canPost={hasTenantPermission(session, "treasury.vouchers.post")}
        canReverse={hasTenantPermission(session, "treasury.vouchers.reverse")}
      />

      <Card>
        <CardHeader title="بيانات السند والربط المحاسبي" />
        <dl className="grid grid-cols-1 gap-4 p-5 text-xs sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-slate-500">التاريخ</dt>
            <dd className="mt-1 font-semibold tabular-nums">{voucher.voucher_date}</dd>
          </div>
          <div>
            <dt className="text-slate-500">المبلغ (عملة الأساس)</dt>
            <dd className="mt-1 text-base font-bold tabular-nums text-brand-800 dark:text-brand-300">
              {formatMoney(voucher.base_amount, tenant.currency_code)}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">الخزينة / البنك المصدر</dt>
            <dd className="mt-1 font-semibold">
              {voucher.source_account
                ? `${voucher.source_account.code} — ${voucher.source_account.name_ar}`
                : "—"}
            </dd>
          </div>

          {voucher.destination_account ? (
            <div>
              <dt className="text-slate-500">الخزينة / البنك المستلم</dt>
              <dd className="mt-1 font-semibold">
                {voucher.destination_account.code} —{" "}
                {voucher.destination_account.name_ar}
              </dd>
            </div>
          ) : null}

          {voucher.counterparty_account ? (
            <div>
              <dt className="text-slate-500">الحساب المقابل (GL)</dt>
              <dd className="mt-1 font-semibold">
                {voucher.counterparty_account.account_code} —{" "}
                {voucher.counterparty_account.account_name_ar}
              </dd>
            </div>
          ) : null}

          <div>
            <dt className="text-slate-500">الطرف / المرجع</dt>
            <dd className="mt-1">
              {voucher.party_name ?? "—"}
              {voucher.reference_number ? ` (${voucher.reference_number})` : ""}
            </dd>
          </div>

          {voucher.journal_entry_id ? (
            <div>
              <dt className="text-slate-500">القيد المحاسبي المرتبط</dt>
              <dd className="mt-1">
                <Link
                  href={`/accounting/journals/${voucher.journal_entry_id}`}
                  className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline dark:text-brand-300"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>فتح قيد الأستاذ العام ←</span>
                </Link>
              </dd>
            </div>
          ) : null}

          {voucher.reversal_journal_entry_id ? (
            <div>
              <dt className="text-slate-500">القيد العكسي</dt>
              <dd className="mt-1">
                <Link
                  href={`/accounting/journals/${voucher.reversal_journal_entry_id}`}
                  className="font-semibold text-amber-800 hover:underline"
                >
                  فتح القيد العكسي ←
                </Link>
              </dd>
            </div>
          ) : null}
        </dl>
      </Card>

      <BrandedPrintFooter companyName={tenant.name} />
    </div>
  );
}
