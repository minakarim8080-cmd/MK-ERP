"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CheckCircle2, RotateCcw, Send, Trash2 } from "lucide-react";
import {
  approveJournalEntryAction,
  deleteDraftJournalEntryAction,
  postJournalEntryAction,
  reverseJournalEntryAction,
} from "@/app/actions/accounting";
import type { JournalStatus } from "@/types";

interface JournalDetailActionsProps {
  journalId: string;
  status: JournalStatus;
  entryDate: string;
  isApproved: boolean;
  canApprove: boolean;
  canPost: boolean;
  canReverse: boolean;
  canDeleteDraft: boolean;
}

export function JournalDetailActions({
  journalId,
  status,
  entryDate,
  isApproved,
  canApprove,
  canPost,
  canReverse,
  canDeleteDraft,
}: JournalDetailActionsProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [showReverseForm, setShowReverseForm] = useState(false);
  const [reversalDate, setReversalDate] = useState(entryDate);
  const [reversalReason, setReversalReason] = useState("");

  const handleApprove = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await approveJournalEntryAction(journalId);
      setFeedback({
        type: res.status === "success" ? "success" : "error",
        text: res.message ?? "",
      });
    });
  };

  const handlePost = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await postJournalEntryAction(journalId);
      setFeedback({
        type: res.status === "success" ? "success" : "error",
        text: res.message ?? "",
      });
    });
  };

  const handleReverse = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await reverseJournalEntryAction(
        journalId,
        reversalDate,
        reversalReason
      );
      setFeedback({
        type: res.status,
        text: res.message,
      });
      if (res.status === "success") {
        setShowReverseForm(false);
        if (res.reversalId) {
          router.push(`/accounting/journals/${res.reversalId}`);
        }
      }
    });
  };

  return (
    <div className="space-y-3">
      {feedback ? (
        <div
          role="status"
          className={
            feedback.type === "success"
              ? "rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800"
              : "rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700"
          }
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {status === "draft" && canApprove && !isApproved ? (
          <button
            type="button"
            disabled={isPending}
            onClick={handleApprove}
            className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3.5 py-2 text-xs font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>اعتماد القيد</span>
          </button>
        ) : null}

        {status === "draft" && canPost ? (
          <button
            type="button"
            disabled={isPending}
            onClick={handlePost}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span>{isPending ? "جاري الترحيل..." : "ترحيل القيد الآن"}</span>
          </button>
        ) : null}

        {status === "draft" && canDeleteDraft ? (
          <form action={deleteDraftJournalEntryAction.bind(null, journalId)}>
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-4 w-4" />
              <span>حذف المسودة</span>
            </button>
          </form>
        ) : null}

        {status === "posted" && canReverse ? (
          <button
            type="button"
            disabled={isPending}
            onClick={() => setShowReverseForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            <RotateCcw className="h-4 w-4" />
            <span>إنشاء قيد عكسي (Reversal)</span>
          </button>
        ) : null}
      </div>

      {showReverseForm && status === "posted" ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
          <p className="text-xs font-bold text-amber-950">
            عكس القيد المرحّل (لا يُحذف القيد الأصلي — يُنشأ قيد عكسي مرتبط به)
          </p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="rev-date"
                className="mb-1 block text-[11px] font-semibold text-slate-700"
              >
                تاريخ القيد العكسي
              </label>
              <input
                id="rev-date"
                type="date"
                value={reversalDate}
                min={entryDate}
                onChange={(e) => setReversalDate(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label
                htmlFor="rev-reason"
                className="mb-1 block text-[11px] font-semibold text-slate-700"
              >
                سبب العكس (إلزامي لسجل التدقيق)
              </label>
              <div className="flex gap-2">
                <input
                  id="rev-reason"
                  type="text"
                  value={reversalReason}
                  onChange={(e) => setReversalReason(e.target.value)}
                  placeholder="مثال: تصحيح خطأ في توجيه الحساب..."
                  className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={isPending || reversalReason.trim().length < 3}
                  onClick={handleReverse}
                  className="rounded-md bg-amber-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  تأكيد العكس
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
