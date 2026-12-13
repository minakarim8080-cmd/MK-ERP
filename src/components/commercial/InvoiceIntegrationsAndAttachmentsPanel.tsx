"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  Copy,
  CreditCard,
  ExternalLink,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  Paperclip,
  Plug,
  Send,
  Trash2,
  Upload,
} from "lucide-react";
import {
  createInvoicePaymentLinkAction,
  deleteAttachmentAction,
  sendInvoiceNotificationAction,
  uploadOrLinkAttachmentAction,
} from "@/app/actions/integrations";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type {
  DocumentAttachmentRecord,
  InvoicePaymentLinkRecord,
  TenantIntegrationRecord,
  TreasuryAccountRecord,
} from "@/types";

interface InvoiceIntegrationsAndAttachmentsPanelProps {
  mode: "sales" | "purchase";
  invoiceId: string;
  invoiceNumber: string;
  invoiceStatus: string;
  documentType: string;
  grandTotalFormatted: string;
  balanceDue: number;
  integrations: TenantIntegrationRecord[];
  paymentLinks: InvoicePaymentLinkRecord[];
  attachments: DocumentAttachmentRecord[];
  treasuryAccounts: TreasuryAccountRecord[];
  canDispatch: boolean;
}

export function InvoiceIntegrationsAndAttachmentsPanel({
  mode,
  invoiceId,
  invoiceNumber,
  invoiceStatus,
  documentType,
  grandTotalFormatted,
  balanceDue,
  integrations,
  paymentLinks,
  attachments,
  treasuryAccounts,
  canDispatch,
}: InvoiceIntegrationsAndAttachmentsPanelProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();

  const paymentGate = integrations.find((i) => i.category === "payment_gateway");
  const emailGate = integrations.find((i) => i.category === "email_service");
  const waGate = integrations.find((i) => i.category === "whatsapp_business");

  const [treasuryId, setTreasuryId] = useState(
    String(paymentGate?.public_config?.default_treasury_account_id ?? "") ||
      (treasuryAccounts.find((t) => t.is_active)?.id ?? "")
  );
  const [recipientEmail, setRecipientEmail] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [extUrl, setExtUrl] = useState("");
  const [extName, setExtName] = useState("");

  const activeLink = paymentLinks.find((l) => l.status === "active");
  const originUrl = typeof window !== "undefined" ? window.location.origin : "";
  const activePayUrl = activeLink ? `${originUrl}/pay/${activeLink.public_token}` : null;

  const canPayOnline =
    mode === "sales" &&
    invoiceStatus === "posted" &&
    documentType === "invoice" &&
    balanceDue > 0.005;

  const handleGeneratePaymentLink = () => {
    startTransition(async () => {
      const res = await createInvoicePaymentLinkAction({
        salesInvoiceId: invoiceId,
        treasuryAccountId: treasuryId || null,
        expiresInDays: 7,
      });
      if (res.status === "success") {
        pushToast({ title: "تم إنشاء رابط الدفع", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "تنبيه الربط", description: res.message, variant: "error" });
      }
    });
  };

  const handleCopyPayLink = async (token: string) => {
    const url = `${window.location.origin}/pay/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      pushToast({ title: "تم نسخ رابط الدفع", description: url, variant: "info" });
    } catch {
      pushToast({ title: "رابط الدفع", description: url, variant: "info" });
    }
  };

  const handleSendNotification = (channel: "email" | "whatsapp") => {
    const recipient = channel === "email" ? recipientEmail : recipientPhone;
    startTransition(async () => {
      const res = await sendInvoiceNotificationAction({
        salesInvoiceId: invoiceId,
        invoiceNumber,
        grandTotalFormatted,
        channel,
        recipient,
        paymentLinkUrl: activePayUrl,
      });
      if (res.status === "success") {
        pushToast({ title: "تم الإرسال", description: res.message, variant: "success" });
        if (channel === "whatsapp" && res.data?.whatsappDirectUrl) {
          window.open(res.data.whatsappDirectUrl, "_blank", "noopener,noreferrer");
        }
      } else {
        pushToast({ title: "تعذر الإرسال", description: res.message, variant: "error" });
      }
    });
  };

  const handleUploadAttachment = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    fd.set("entity_type", mode === "sales" ? "sales_invoice" : "purchase_invoice");
    fd.set("entity_id", invoiceId);

    startTransition(async () => {
      const res = await uploadOrLinkAttachmentAction(fd);
      if (res.status === "success") {
        form.reset();
        setExtUrl("");
        setExtName("");
        pushToast({ title: "تم الحفظ", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "تعذر الإرفاق", description: res.message, variant: "error" });
      }
    });
  };

  const handleDeleteAttachment = (id: string) => {
    startTransition(async () => {
      const target = mode === "sales" ? `/sales/${invoiceId}` : `/purchases/${invoiceId}`;
      const res = await deleteAttachmentAction(id, target);
      if (res.status === "success") {
        pushToast({ title: "تم الحذف", description: res.message, variant: "info" });
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  return (
    <Card className="no-print p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-brand-600 text-white shadow-sm">
            <Plug className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {mode === "sales"
                ? "بوابات الدفع الإلكتروني، الإرسال متعدد القنوات، والمرفقات السحابية"
                : "المرفقات والأرشفة السحابية لمستندات الفاتورة"}
            </h2>
            <p className="text-[11px] text-slate-500">
              خيارات اختيارية بالكامل — يمكن التحكم بتفعيل أو إيقاف كل قناة من إعدادات الشركة
            </p>
          </div>
        </div>

        <Link
          href="/settings/integrations"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <span>إدارة خيارات الربط الخارجي</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {mode === "sales" ? (
          <div className="space-y-4 rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-800/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                <CreditCard className="h-4 w-4 text-emerald-600" />
                <span>رابط التحصيل الإلكتروني للعميل</span>
              </div>
              <Badge variant={paymentGate?.is_enabled ? "emerald" : "slate"}>
                {paymentGate?.is_enabled
                  ? `${paymentGate.provider} (${paymentGate.environment})`
                  : "غير مفعّل (اختياري)"}
              </Badge>
            </div>

            {paymentGate?.is_enabled ? (
              canPayOnline ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={treasuryId}
                      onChange={(e) => setTreasuryId(e.target.value)}
                      className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      {treasuryAccounts
                        .filter((t) => t.is_active)
                        .map((ta) => (
                          <option key={ta.id} value={ta.id}>
                            تسوية على: {ta.name_ar} ({ta.currency_code})
                          </option>
                        ))}
                    </select>
                    {canDispatch ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={handleGeneratePaymentLink}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                        <span>توليد رابط دفع</span>
                      </button>
                    ) : null}
                  </div>

                  {activeLink ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs dark:border-emerald-900 dark:bg-emerald-950/40">
                      <span className="truncate font-mono text-[11px] text-emerald-800 dark:text-emerald-200">
                        /pay/{activeLink.public_token.slice(0, 16)}...
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyPayLink(activeLink.public_token)}
                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200"
                        >
                          <Copy className="h-3 w-3" />
                          <span>نسخ</span>
                        </button>
                        <Link
                          href={`/pay/${activeLink.public_token}`}
                          target="_blank"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                        >
                          <span>معاينة صفحة الدفع</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  {balanceDue <= 0.005
                    ? "الفاتورة مسددة بالكامل — لا يلزم رابط دفع."
                    : "يجب ترحيل الفاتورة أولاً لتوليد رابط التحصيل الإلكتروني."}
                </p>
              )
            ) : (
              <p className="text-xs text-slate-500">
                يمكنك تفعيل بوابة الدفع (Paymob / Fawry / Stripe) من{" "}
                <Link href="/settings/integrations" className="font-semibold text-brand-700 underline">
                  إعدادات الربط الخارجي
                </Link>{" "}
                لتحصيل فواتير العملاء أونلاين وترحيلها تلقائيًا.
              </p>
            )}

            {/* Email & WhatsApp Dispatch */}
            <div className="space-y-2.5 border-t border-slate-200/80 pt-3 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-1 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900">
                  <Mail className="h-3.5 w-3.5 text-sky-600" />
                  <input
                    type="email"
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    placeholder="بريد العميل لإرسال الفاتورة..."
                    className="w-full bg-transparent text-xs outline-none"
                  />
                </div>
                <button
                  type="button"
                  disabled={isPending || !emailGate?.is_enabled}
                  onClick={() => handleSendNotification("email")}
                  className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-45 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{emailGate?.is_enabled ? "إرسال بريد" : "البريد متوقف"}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-1 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900">
                  <MessageCircle className="h-3.5 w-3.5 text-green-600" />
                  <input
                    type="text"
                    value={recipientPhone}
                    onChange={(e) => setRecipientPhone(e.target.value)}
                    placeholder="رقم واتساب العميل (مثال 2010...)"
                    className="w-full bg-transparent font-mono text-xs outline-none"
                  />
                </div>
                <button
                  type="button"
                  disabled={isPending || !waGate?.is_enabled}
                  onClick={() => handleSendNotification("whatsapp")}
                  className="inline-flex items-center gap-1 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-xs font-semibold text-green-700 hover:bg-green-100 disabled:opacity-45 dark:border-green-900 dark:bg-green-950/40 dark:text-green-300"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>{waGate?.is_enabled ? "إرسال واتساب" : "واتساب متوقف"}</span>
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Attachments Section */}
        <div
          className={`space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-800/30 ${
            mode === "purchase" ? "lg:col-span-2" : ""
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
              <Paperclip className="h-4 w-4 text-violet-600" />
              <span>مرفقات المستند والأرشفة ({attachments.length})</span>
            </div>
          </div>

          <form onSubmit={handleUploadAttachment} className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="file"
                name="file"
                className="flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs file:me-2 file:rounded-lg file:border-0 file:bg-brand-50 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-brand-700 dark:border-slate-700 dark:bg-slate-900"
              />
              <button
                type="submit"
                disabled={isPending}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-brand-700"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>إرفاق</span>
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                name="file_name"
                value={extName}
                onChange={(e) => setExtName(e.target.value)}
                placeholder="اسم المرفق (اختياري)"
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <input
                type="url"
                name="external_url"
                value={extUrl}
                onChange={(e) => setExtUrl(e.target.value)}
                placeholder="أو رابط مستند خارجي (Drive / S3)"
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </form>

          {attachments.length > 0 ? (
            <ul className="divide-y divide-slate-200/80 rounded-xl border border-slate-200/80 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {attachments.map((att) => {
                const href = att.signed_url || att.external_url;
                return (
                  <li key={att.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline dark:text-brand-300"
                        >
                          <span className="truncate">{att.file_name}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="font-semibold">{att.file_name}</span>
                      )}
                      <p className="text-[10px] text-slate-400">
                        {att.storage_provider} • {new Date(att.created_at).toLocaleDateString("ar-EG")}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleDeleteAttachment(att.id)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label="حذف المرفق"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
