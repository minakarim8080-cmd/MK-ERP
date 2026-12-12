import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Lock } from "lucide-react";
import { AccountingSubNav } from "@/components/accounting/AccountingSubNav";
import { JournalDetailActions } from "@/components/accounting/JournalDetailActions";
import {
  BrandedPrintFooter,
  BrandedPrintLetterhead,
} from "@/components/print/BrandedPrintLetterhead";
import { PrintDocumentButton } from "@/components/print/PrintDocumentButton";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  formatMoney,
  JOURNAL_STATUS_LABELS,
} from "@/lib/accounting/format";
import { getJournalEntryDetail } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "تفاصيل قيد اليومية",
};

interface JournalDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function JournalDetailPage({
  params,
}: JournalDetailPageProps) {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">تفاصيل القيد</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const { id } = await params;
  const tenant = session.activeTenant;
  const { entry, lines } = await getJournalEntryDetail(tenant.id, id);

  if (!entry) {
    notFound();
  }

  const statusMeta = JOURNAL_STATUS_LABELS[entry.status] ?? {
    label: entry.status,
    variant: "slate" as const,
  };

  const sumBaseDebit = lines.reduce((sum, l) => sum + l.base_debit, 0);
  const sumBaseCredit = lines.reduce((sum, l) => sum + l.base_credit, 0);

  return (
    <div className="space-y-6">
      <BrandedPrintLetterhead
        companyName={tenant.name}
        legalName={tenant.legal_name}
        documentTitle="قيد يومية محاسبي"
        documentNumber={entry.entry_number}
        documentDate={entry.entry_date}
        statusLabel={statusMeta.label}
        partyLabel={entry.description}
      />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-2xl font-bold tracking-tight text-slate-900">
              {entry.entry_number ?? "مسودة قيد"}
            </h1>
            <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
            {entry.approved_at ? (
              <Badge variant="brand">معتمد</Badge>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-600">{entry.description}</p>
        </div>

        <div className="no-print flex items-center gap-2">
          <PrintDocumentButton />
          <Link
            href="/accounting/journals"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowRight className="h-4 w-4" />
            <span>العودة لسجل القيود</span>
          </Link>
        </div>
      </div>

      <AccountingSubNav />

      {entry.status !== "draft" ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-100/80 px-4 py-3 text-xs text-slate-700">
          <Lock className="h-4 w-4 shrink-0 text-slate-600" />
          <span>
            هذا القيد <strong>غير قابل للتعديل أو الحذف</strong> على مستوى قاعدة
            البيانات حفاظًا على سلامة دفتر الأستاذ وسجل التدقيق.
          </span>
        </div>
      ) : null}

      <JournalDetailActions
        journalId={entry.id}
        status={entry.status}
        entryDate={entry.entry_date}
        isApproved={Boolean(entry.approved_at)}
        canApprove={hasTenantPermission(session, "accounting.journals.approve")}
        canPost={hasTenantPermission(session, "accounting.journals.post")}
        canReverse={hasTenantPermission(session, "accounting.journals.reverse")}
        canDeleteDraft={hasTenantPermission(
          session,
          "accounting.journals.create"
        )}
      />

      {/* Metadata Card */}
      <Card>
        <CardHeader title="بيانات القيد والربط المرجعي" />
        <dl className="grid grid-cols-1 gap-4 p-5 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-slate-500">تاريخ القيد</dt>
            <dd className="mt-1 font-semibold tabular-nums text-slate-900">
              {entry.entry_date}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">الرقم المرجعي</dt>
            <dd className="mt-1 font-mono font-semibold text-slate-900">
              {entry.reference_number ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">المصدر</dt>
            <dd className="mt-1 font-semibold text-slate-900">
              {entry.source_module}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">تاريخ الترحيل</dt>
            <dd className="mt-1 tabular-nums text-slate-900">
              {entry.posted_at
                ? new Intl.DateTimeFormat("ar-EG", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(entry.posted_at))
                : "لم يُرحّل بعد"}
            </dd>
          </div>

          {entry.reversal_of_entry_id ? (
            <div className="sm:col-span-2">
              <dt className="text-slate-500">قيد عكسي للقيد الأصلي</dt>
              <dd className="mt-1">
                <Link
                  href={`/accounting/journals/${entry.reversal_of_entry_id}`}
                  className="font-semibold text-brand-700 underline"
                >
                  عرض القيد الأصلي ←
                </Link>
              </dd>
            </div>
          ) : null}

          {entry.reversed_by_entry_id ? (
            <div className="sm:col-span-2">
              <dt className="text-slate-500">تم عكسه بالقيد</dt>
              <dd className="mt-1">
                <Link
                  href={`/accounting/journals/${entry.reversed_by_entry_id}`}
                  className="font-semibold text-amber-800 underline"
                >
                  عرض القيد العكسي ←
                </Link>
                {entry.reversal_reason ? (
                  <span className="mr-2 text-slate-600">
                    ({entry.reversal_reason})
                  </span>
                ) : null}
              </dd>
            </div>
          ) : null}
        </dl>
      </Card>

      {/* Lines Table */}
      <Card className="overflow-hidden">
        <CardHeader
          title="سطور القيد المحاسبي"
          action={<Badge variant="slate">{lines.length} سطور</Badge>}
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">الحساب</th>
                <th className="px-4 py-3">الفرع</th>
                <th className="px-4 py-3">مركز التكلفة</th>
                <th className="px-4 py-3">البيان</th>
                <th className="px-4 py-3">العملة / الصرف</th>
                <th className="px-4 py-3">مدين (أساس)</th>
                <th className="px-4 py-3">دائن (أساس)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lines.map((line) => (
                <tr key={line.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono text-slate-500">
                    {line.line_number}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">
                      {line.account?.account_code} —{" "}
                      {line.account?.account_name_ar}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {line.branch
                      ? line.branch.name_ar || line.branch.name
                      : "—"}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {line.cost_center
                      ? `${line.cost_center.code} — ${line.cost_center.name_ar}`
                      : "—"}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {line.description ?? "—"}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-600 tabular-nums">
                    {line.currency_code} × {line.exchange_rate}
                  </td>
                  <td className="px-4 py-3 font-bold tabular-nums text-slate-900">
                    {line.base_debit > 0
                      ? formatMoney(line.base_debit, tenant.currency_code)
                      : "—"}
                  </td>
                  <td className="px-4 py-3 font-bold tabular-nums text-slate-900">
                    {line.base_credit > 0
                      ? formatMoney(line.base_credit, tenant.currency_code)
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                <td colSpan={6} className="px-4 py-3 text-left">
                  الإجمالي (عملة الأساس)
                </td>
                <td className="px-4 py-3 tabular-nums">
                  {formatMoney(sumBaseDebit, tenant.currency_code)}
                </td>
                <td className="px-4 py-3 tabular-nums">
                  {formatMoney(sumBaseCredit, tenant.currency_code)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      <BrandedPrintFooter companyName={tenant.name} />
    </div>
  );
}
