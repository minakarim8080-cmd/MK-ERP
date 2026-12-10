"use client";

import { useState, useTransition } from "react";
import { RotateCcw, Send } from "lucide-react";
import {
  postPurchaseInvoiceAction,
  postSalesInvoiceAction,
  reversePurchaseInvoiceAction,
  reverseSalesInvoiceAction,
} from "@/app/actions/commercial";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type { InvoiceStatus } from "@/types";

interface InvoiceDetailActionsProps {
  mode: "sales" | "purchases";
  invoiceId: string;
  status: InvoiceStatus;
  invoiceDate: string;
  canPost: boolean;
  canReverse: boolean;
}

export function InvoiceDetailActions({
  mode,
  invoiceId,
  status,
  invoiceDate,
  canPost,
  canReverse,
}: InvoiceDetailActionsProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [showReverseInputs, setShowReverseInputs] = useState(false);
  const [showReverseDialog, setShowReverseDialog] = useState(false);
  const [reversalDate, setReversalDate] = useState(invoiceDate);
  const [reversalReason, setReversalReason] = useState("");

  const handlePost = () => {
    startTransition(async () => {
      const res =
        mode === "sales"
          ? await postSalesInvoiceAction(invoiceId)
          : await postPurchaseInvoiceAction(invoiceId);
      pushToast({
        title: res.status === "success" ? "تم الترحيل بنجاح" : "تعذّر الترحيل",
        description: res.message ?? undefined,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleConfirmReverse = () => {
    startTransition(async () => {
      const res =
        mode === "sales"
          ? await reverseSalesInvoiceAction(invoiceId, reversalDate, reversalReason)
          : await reversePurchaseInvoiceAction(invoiceId, reversalDate, reversalReason);
      setShowReverseDialog(false);
      if (res.status === "success") setShowReverseInputs(false);
      pushToast({
        title: res.status === "success" ? "تم العكس بنجاح" : "تعذّر العكس",
        description: res.message ?? undefined,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  return (
    <div className="no-print space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {status === "draft" && canPost ? (
          <button
            type="button"
            disabled={isPending}
            onClick={handlePost}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span>
              {isPending
                ? "جاري الترحيل..."
                : "ترحيل الفاتورة وتحديث المخزون والأستاذ العام"}
            </span>
          </button>
        ) : null}

        {status === "posted" && canReverse ? (
          <button
            type="button"
            onClick={() => setShowReverseInputs((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            <RotateCcw className="h-4 w-4" />
            <span>
              {mode === "sales"
                ? "عكس الفاتورة (إشعار دائن + إرجاع مخزون)"
                : "عكس الفاتورة (إشعار مدين + إخراج مرتجع)"}
            </span>
          </button>
        ) : null}
      </div>

      {showReverseInputs && status === "posted" ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="date"
              min={invoiceDate}
              value={reversalDate}
              onChange={(e) => setReversalDate(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <div className="flex gap-2 sm:col-span-2">
              <input
                type="text"
                value={reversalReason}
                onChange={(e) => setReversalReason(e.target.value)}
                placeholder="سبب العكس / الإشعار (إلزامي لسجل التدقيق)..."
                className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <button
                type="button"
                disabled={reversalReason.trim().length < 3 || isPending}
                onClick={() => setShowReverseDialog(true)}
                className="rounded-md bg-amber-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                متابعة
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={showReverseDialog}
        title="تأكيد عكس الفاتورة المرحّلة"
        description="سيتم عكس القيد المحاسبي وإرجاع/تسوية حركات المخزون وتحديث كشف الحساب بشكل ذري لا يمكن التراجع عنه."
        confirmLabel="تأكيد العكس النهائي"
        isLoading={isPending}
        onConfirm={handleConfirmReverse}
        onCancel={() => setShowReverseDialog(false)}
      />
    </div>
  );
}
