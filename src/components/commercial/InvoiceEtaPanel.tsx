"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, FileBadge2, ShieldAlert } from "lucide-react";
import {
  prepareEtaSubmissionAction,
  validateSalesInvoiceForEtaAction,
} from "@/app/actions/phase3-finance";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import type {
  EInvoiceStatus,
  EtaSubmissionRecord,
  EtaValidationResult,
} from "@/types";

interface InvoiceEtaPanelProps {
  invoiceId: string;
  invoiceStatus: string;
  eInvoiceStatus: EInvoiceStatus;
  eInvoiceUuid: string | null;
  submissions: EtaSubmissionRecord[];
  canSubmitEta: boolean;
}

const E_INVOICE_STATUS_LABELS: Record<string, string> = {
  not_configured: "غير مفعّل",
  not_submitted: "لم يُرسل",
  draft: "مسودة",
  pending: "قيد الانتظار",
  ready: "جاهز للإرسال",
  submitted: "تم الإرسال",
  accepted: "مقبول",
  rejected: "مرفوض",
  retry_pending: "بانتظار إعادة الإرسال",
  cancelled: "ملغي",
};

function getEtaStatusLabel(status: string): string {
  return E_INVOICE_STATUS_LABELS[status] ?? status;
}

export function InvoiceEtaPanel({
  invoiceId,
  invoiceStatus,
  eInvoiceStatus,
  eInvoiceUuid,
  submissions,
  canSubmitEta,
}: InvoiceEtaPanelProps) {
  const [validation, setValidation] = useState<EtaValidationResult | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleValidate = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await validateSalesInvoiceForEtaAction(invoiceId, "preprod");
      setFeedback({ type: res.status, text: res.message });
      if (res.data) setValidation(res.data);
    });
  };

  const handlePrepare = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await prepareEtaSubmissionAction(invoiceId, "preprod");
      setFeedback({ type: res.status, text: res.message });
    });
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FileBadge2 className="h-4 w-4 text-brand-600" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            حالة الفاتورة الإلكترونية (ETA e-Invoicing)
          </h2>
          <Badge
            variant={
              eInvoiceStatus === "accepted"
                ? "emerald"
                : eInvoiceStatus === "rejected"
                  ? "rose"
                  : eInvoiceStatus === "ready" || eInvoiceStatus === "submitted"
                    ? "amber"
                    : "slate"
            }
          >
            {getEtaStatusLabel(eInvoiceStatus)}
          </Badge>
          {eInvoiceUuid ? (
            <span className="font-mono text-[11px] text-slate-500">
              UUID: {eInvoiceUuid}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isPending}
            onClick={handleValidate}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>فحص حقول ETA</span>
          </button>

          {canSubmitEta && invoiceStatus === "posted" ? (
            <button
              type="button"
              disabled={isPending}
              onClick={handlePrepare}
              className="inline-flex items-center gap-1 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>تجهيز للإرسال</span>
            </button>
          ) : null}

          <Link
            href="/settings/tax-eta"
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
          >
            مركز الضرائب وETA
          </Link>
        </div>
      </div>

      {feedback ? (
        <div
          className={
            feedback.type === "success"
              ? "mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
              : "mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700"
          }
        >
          {feedback.text}
        </div>
      ) : null}

      {validation && validation.errors.length > 0 ? (
        <ul className="mt-3 list-inside list-disc space-y-1 text-xs text-rose-700">
          {validation.errors.map((err, i) => (
            <li key={i}>
              <code className="font-mono text-[11px]">{err.field}</code>:{" "}
              {err.message_ar}
            </li>
          ))}
        </ul>
      ) : null}

      {submissions.length > 0 ? (
        <div className="mt-3 divide-y divide-slate-100 text-xs">
          {submissions.map((s) => (
            <div key={s.id} className="flex items-center justify-between py-2">
              <div className="font-mono text-[11px]">
                {s.environment} • {s.idempotency_key}
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="slate">{getEtaStatusLabel(s.status)}</Badge>
                {s.rejection_reason ? (
                  <span className="text-rose-700">{s.rejection_reason}</span>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  );
}
