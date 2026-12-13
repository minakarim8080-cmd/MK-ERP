"use client";

import { useState, useTransition } from "react";
import {
  CheckCircle2,
  CreditCard,
  Loader2,
  ShieldCheck,
  Smartphone,
  Wallet,
} from "lucide-react";
import { completeSandboxPaymentLinkAction } from "@/app/actions/integrations";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { formatMoney } from "@/lib/accounting/format";
import { cn } from "@/lib/utils";
import type { PublicInvoicePaymentCheckout } from "@/types";

export function PublicPaymentCheckoutClient({
  checkout: initialCheckout,
  token,
}: {
  checkout: PublicInvoicePaymentCheckout;
  token: string;
}) {
  const [checkout, setCheckout] = useState(initialCheckout);
  const [method, setMethod] = useState<"card" | "wallet" | "fawry">("card");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSandboxPay = () => {
    setErrorMsg(null);
    startTransition(async () => {
      const res = await completeSandboxPaymentLinkAction(token, method);
      if (res.status === "success") {
        setCheckout((prev) => ({
          ...prev,
          status: "paid",
          paid_at: new Date().toISOString(),
          payment_method: method,
          provider_reference: prev.provider_reference || "SBX-CONFIRMED",
        }));
      } else {
        setErrorMsg(res.message);
      }
    });
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-teal-50/40 px-4 py-10">
      <div className="mx-auto max-w-xl">
        <div className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-xl">
          {/* Header */}
          <div className="border-b border-slate-100 bg-slate-900 px-6 py-5 text-white">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <BrandLogo size="md" />
                <div>
                  <p className="text-sm font-bold">{checkout.company_name}</p>
                  <p className="text-xs text-slate-300">
                    بوابة السداد الإلكتروني الآمنة — MK ERP Pay
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-teal-200">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{checkout.provider.toUpperCase()} ({checkout.environment})</span>
              </span>
            </div>
          </div>

          <div className="space-y-6 p-6">
            {/* Invoice Summary */}
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-slate-500">رقم الفاتورة</p>
                  <p className="font-mono text-base font-bold text-slate-900">
                    {checkout.invoice_number}
                  </p>
                </div>
                <div className="text-end">
                  <p className="text-xs text-slate-500">المبلغ المطلوب سداده</p>
                  <p className="font-mono text-2xl font-extrabold text-brand-700 tabular-nums">
                    {formatMoney(checkout.amount_requested, checkout.currency_code)}
                  </p>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-200/70 pt-3 text-xs text-slate-600">
                <span>العميل: {checkout.customer_name_ar}</span>
                <span className="text-end">الاستحقاق: {checkout.due_date}</span>
              </div>
            </div>

            {checkout.status === "paid" ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
                <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
                <h2 className="mt-3 text-lg font-bold text-emerald-950">
                  تم سداد الفاتورة بنجاح
                </h2>
                <p className="mt-1 text-xs text-emerald-800">
                  تم إصدار سند القبض وترحيل القيد المحاسبي تلقائيًا في حسابات {checkout.company_name}.
                </p>
                {checkout.provider_reference ? (
                  <p className="mt-3 font-mono text-xs font-semibold text-emerald-700">
                    المرجع: {checkout.provider_reference}
                  </p>
                ) : null}
              </div>
            ) : checkout.status !== "active" ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-center text-sm font-medium text-amber-900">
                عذرًا، لم يعد رابط الدفع متاحًا حاليًا ({checkout.status}). يرجى التواصل مع الشركة لإصدار رابط جديد.
              </div>
            ) : (
              <>
                <div>
                  <p className="mb-2.5 text-xs font-bold text-slate-700">
                    اختر وسيلة الدفع الإلكتروني
                  </p>
                  <div className="grid grid-cols-3 gap-2.5">
                    {[
                      { id: "card" as const, label: "بطاقة بنكية", icon: CreditCard },
                      { id: "wallet" as const, label: "محفظة / InstaPay", icon: Smartphone },
                      { id: "fawry" as const, label: "مرجع فوري", icon: Wallet },
                    ].map((opt) => {
                      const Icon = opt.icon;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setMethod(opt.id)}
                          className={cn(
                            "flex flex-col items-center gap-2 rounded-2xl border p-3 text-xs font-semibold transition-all",
                            method === opt.id
                              ? "border-brand-600 bg-brand-50/70 text-brand-800 ring-2 ring-brand-500/20"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          )}
                        >
                          <Icon className="h-5 w-5" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {errorMsg ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
                    {errorMsg}
                  </div>
                ) : null}

                {checkout.environment === "sandbox" ? (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={handleSandboxPay}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-brand-700 to-teal-600 py-3.5 text-sm font-bold text-white shadow-md transition-all hover:brightness-105 disabled:opacity-50"
                  >
                    {isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4" />
                    )}
                    <span>
                      تأكيد وسداد الفاتورة الآن ({formatMoney(checkout.amount_requested, checkout.currency_code)})
                    </span>
                  </button>
                ) : (
                  <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-xs leading-relaxed text-indigo-900">
                    تم تهيئة جلسة الدفع في وضع <strong>Live ({checkout.provider})</strong>. يتم تأكيد السداد لحظيًا فور إتمام الدفع لدى مزوّد البوابة وإرسال إشعار Webhook الموقّع.
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
