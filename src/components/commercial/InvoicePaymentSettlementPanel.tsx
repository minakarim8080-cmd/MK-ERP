"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CheckCircle2, ExternalLink, Landmark, PlusCircle, Wallet } from "lucide-react";
import { registerInvoicePaymentAction } from "@/app/actions/wave5";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  InvoiceDocumentType,
  InvoiceSettlementSummary,
  InvoiceStatus,
  TreasuryAccountRecord,
} from "@/types";

interface InvoicePaymentSettlementPanelProps {
  invoiceKind: "sales" | "purchase";
  invoiceId: string;
  invoiceStatus: InvoiceStatus;
  documentType: InvoiceDocumentType;
  grandTotal: number;
  currencyCode: string;
  settlement: InvoiceSettlementSummary;
  treasuryAccounts: TreasuryAccountRecord[];
  canRegisterPayment: boolean;
}

const PAYMENT_STATUS_META = {
  unpaid: { label: "غير مسددة", variant: "rose" as const },
  partial: { label: "مدفوعة جزئيًا", variant: "amber" as const },
  paid: { label: "مدفوعة بالكامل", variant: "emerald" as const },
};

export function InvoicePaymentSettlementPanel({
  invoiceKind,
  invoiceId,
  invoiceStatus,
  documentType,
  grandTotal,
  currencyCode,
  settlement,
  treasuryAccounts,
  canRegisterPayment,
}: InvoicePaymentSettlementPanelProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [showForm, setShowForm] = useState(false);

  const activeAccounts = treasuryAccounts.filter((t) => t.is_active);
  const [treasuryAccountId, setTreasuryAccountId] = useState(
    activeAccounts[0]?.id ?? ""
  );
  const [paymentDate, setPaymentDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [amount, setAmount] = useState(
    settlement.balance_due > 0 ? settlement.balance_due.toFixed(2) : "0"
  );
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");

  if (invoiceStatus !== "posted" || documentType !== "invoice") {
    return null;
  }

  const meta = PAYMENT_STATUS_META[settlement.payment_status];
  const canPayNow =
    canRegisterPayment &&
    settlement.balance_due > 0.005 &&
    activeAccounts.length > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!treasuryAccountId || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      pushToast({
        title: "بيانات غير مكتملة",
        description: "يرجى اختيار الخزينة/البنك وإدخال مبلغ أكبر من صفر.",
        variant: "error",
      });
      return;
    }

    startTransition(async () => {
      const res = await registerInvoicePaymentAction({
        invoiceKind,
        invoiceId,
        treasuryAccountId,
        paymentDate,
        amount: numericAmount,
        referenceNumber: referenceNumber || null,
        notes: notes || null,
      });

      if (res.status === "success") {
        setShowForm(false);
        setReferenceNumber("");
        setNotes("");
        if (res.data) {
          setAmount(
            res.data.balanceDue > 0 ? res.data.balanceDue.toFixed(2) : "0"
          );
        }
        pushToast({
          title: invoiceKind === "sales" ? "تم تسجيل التحصيل" : "تم تسجيل السداد",
          description: res.message,
          variant: "success",
        });
      } else {
        pushToast({
          title: "تعذّر تسجيل الدفعة",
          description: res.message,
          variant: "error",
        });
      }
    });
  };

  return (
    <Card className="no-print overflow-hidden">
      <CardHeader
        title={
          invoiceKind === "sales"
            ? "متابعة التحصيل وسداد الفاتورة (Register Payment)"
            : "متابعة السداد للمورد (Register Payment)"
        }
        subtitle="ربط مباشر بسندات الخزينة والبنوك والأستاذ العام مع دعم الدفعات الجزئية والكلية"
        action={
          <div className="flex items-center gap-2">
            <Badge variant={meta.variant}>{meta.label}</Badge>
            {canPayNow ? (
              <button
                type="button"
                onClick={() => setShowForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span>
                  {invoiceKind === "sales"
                    ? "تسجيل دفعة تحصيل"
                    : "تسجيل دفعة سداد"}
                </span>
              </button>
            ) : null}
          </div>
        }
      />

      <div className="space-y-4 p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
            <p className="text-[11px] text-slate-500">إجمالي الفاتورة</p>
            <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatMoney(grandTotal, currencyCode)}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
            <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
              المبلغ المحصّل / المسدّد
            </p>
            <p className="mt-1 font-mono text-base font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
              {formatMoney(settlement.paid_amount, currencyCode)}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
            <p className="text-[11px] text-amber-800 dark:text-amber-300">
              الرصيد المتبقي المستحق
            </p>
            <p className="mt-1 font-mono text-base font-bold tabular-nums text-amber-900 dark:text-amber-200">
              {formatMoney(settlement.balance_due, currencyCode)}
            </p>
          </div>
        </div>

        {showForm && canPayNow ? (
          <form
            onSubmit={handleSubmit}
            className="space-y-3 rounded-xl border border-brand-200 bg-brand-50/40 p-4 dark:border-brand-900/60 dark:bg-brand-950/20"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-brand-900 dark:text-brand-200">
              <Wallet className="h-4 w-4" />
              <span>
                {invoiceKind === "sales"
                  ? "إنشاء وترحيل سند قبض مرتبط مباشرة بهذه الفاتورة"
                  : "إنشاء وترحيل سند صرف مرتبط مباشرة بهذه الفاتورة"}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  الخزينة / الحساب البنكي
                </label>
                <select
                  required
                  value={treasuryAccountId}
                  onChange={(e) => setTreasuryAccountId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {activeAccounts.map((ta) => (
                    <option key={ta.id} value={ta.id}>
                      {ta.account_kind === "bank" ? "بنك" : "خزينة"}: {ta.name_ar} (
                      {ta.currency_code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  المبلغ ({currencyCode})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={settlement.balance_due.toFixed(2)}
                  required
                  dir="ltr"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-left font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  تاريخ الدفعة
                </label>
                <input
                  type="date"
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  مرجع الإيصال / التحويل
                </label>
                <input
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="اختياري..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ملاحظات التسوية (اختياري)..."
                className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{isPending ? "جاري الترحيل..." : "ترحيل السند وتسوية الرصيد"}</span>
              </button>
            </div>
          </form>
        ) : null}

        {settlement.allocations.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2 text-start">التاريخ</th>
                  <th className="py-2 text-start">السند المالي</th>
                  <th className="py-2 text-start">الخزينة / البنك</th>
                  <th className="py-2 text-start">حالة السند</th>
                  <th className="py-2 text-end">المبلغ المخصص</th>
                  <th className="py-2 text-end">القيد المحاسبي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {settlement.allocations.map((alloc) => (
                  <tr key={alloc.id}>
                    <td className="py-2 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {alloc.allocation_date}
                    </td>
                    <td className="py-2">
                      <Link
                        href={`/treasury/vouchers/${alloc.treasury_voucher_id}`}
                        className="inline-flex items-center gap-1 font-mono font-semibold text-brand-700 hover:underline dark:text-brand-300"
                      >
                        <span>{alloc.voucher_number ?? "سند"}</span>
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    </td>
                    <td className="py-2 text-slate-700 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1">
                        <Landmark className="h-3 w-3 text-slate-400" />
                        <span>{alloc.treasury_account_name ?? "—"}</span>
                      </span>
                    </td>
                    <td className="py-2">
                      <Badge
                        variant={
                          alloc.voucher_status === "reversed"
                            ? "amber"
                            : "emerald"
                        }
                      >
                        {alloc.voucher_status === "reversed" ? "معكوس" : "مرحّل"}
                      </Badge>
                    </td>
                    <td className="py-2 text-end font-mono font-bold tabular-nums">
                      {formatMoney(alloc.allocated_amount, currencyCode)}
                    </td>
                    <td className="py-2 text-end">
                      {alloc.journal_entry_id ? (
                        <Link
                          href={`/accounting/journals/${alloc.journal_entry_id}`}
                          className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline dark:text-brand-300"
                        >
                          <span>عرض القيد</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            لا توجد سندات تسوية مرتبطة بهذه الفاتورة حتى الآن.
          </p>
        )}
      </div>
    </Card>
  );
}
