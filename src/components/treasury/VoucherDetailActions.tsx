"use client";

import { useState, useTransition } from "react";
import { RotateCcw, Send } from "lucide-react";
import {
  postTreasuryVoucherAction,
  reverseTreasuryVoucherAction,
} from "@/app/actions/treasury";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type { TreasuryVoucherStatus } from "@/types";

interface VoucherDetailActionsProps {
  voucherId: string;
  status: TreasuryVoucherStatus;
  voucherDate: string;
  canPost: boolean;
  canReverse: boolean;
}

export function VoucherDetailActions({
  voucherId,
  status,
  voucherDate,
  canPost,
  canReverse,
}: VoucherDetailActionsProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [showReverseDialog, setShowReverseDialog] = useState(false);
  const [reversalDate, setReversalDate] = useState(voucherDate);
  const [reversalReason, setReversalReason] = useState("");
  const [showReverseInputs, setShowReverseInputs] = useState(false);

  const handlePost = () => {
    startTransition(async () => {
      const res = await postTreasuryVoucherAction(voucherId);
      pushToast({
        title: res.status === "success" ? "تم الترحيل بنجاح" : "تعذّر الترحيل",
        description: res.message ?? undefined,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleConfirmReverse = () => {
    startTransition(async () => {
      const res = await reverseTreasuryVoucherAction(
        voucherId,
        reversalDate,
        reversalReason
      );
      setShowReverseDialog(false);
      if (res.status === "success") {
        setShowReverseInputs(false);
      }
      pushToast({
        title: res.status === "success" ? "تم عكس السند والقيد" : "تعذّر العكس",
        description: res.message ?? undefined,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {status === "draft" && canPost ? (
          <button
            type="button"
            disabled={isPending}
            onClick={handlePost}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span>{isPending ? "جاري الترحيل..." : "ترحيل السند وإنشاء القيد"}</span>
          </button>
        ) : null}

        {status === "posted" && canReverse ? (
          <button
            type="button"
            onClick={() => setShowReverseInputs((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            <RotateCcw className="h-4 w-4" />
            <span>عكس السند والقيد المرتبط</span>
          </button>
        ) : null}
      </div>

      {showReverseInputs && status === "posted" ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="date"
              min={voucherDate}
              value={reversalDate}
              onChange={(e) => setReversalDate(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <div className="flex gap-2 sm:col-span-2">
              <input
                type="text"
                value={reversalReason}
                onChange={(e) => setReversalReason(e.target.value)}
                placeholder="سبب العكس (إلزامي لسجل التدقيق)..."
                className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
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
        title="تأكيد عكس السند المالي"
        description="سيتم عكس هذا السند وإنشاء قيد محاسبي عكسي مرحّل في الأستاذ العام بشكل ذري لا يمكن التراجع عنه."
        confirmLabel="تأكيد العكس النهائي"
        isLoading={isPending}
        onConfirm={handleConfirmReverse}
        onCancel={() => setShowReverseDialog(false)}
      />
    </div>
  );
}
