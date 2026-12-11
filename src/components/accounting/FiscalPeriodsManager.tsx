"use client";

import { useActionState, useState, useTransition } from "react";
import { CalendarRange, ClipboardCheck, Lock, LockOpen, Plus, ShieldOff } from "lucide-react";
import {
  closeFiscalPeriodAction,
  createFiscalYearAction,
  lockFiscalPeriodAction,
  reopenFiscalPeriodAction,
  type AccountingActionState,
} from "@/app/actions/accounting";
import { fetchPeriodCloseChecklistAction } from "@/app/actions/phase3-finance";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { FISCAL_STATUS_LABELS } from "@/lib/accounting/format";
import type {
  FiscalPeriodRecord,
  FiscalYearRecord,
  PeriodCloseChecklistResult,
} from "@/types";

const INITIAL_STATE: AccountingActionState = { status: "idle", message: null };

interface FiscalPeriodsManagerProps {
  fiscalYears: FiscalYearRecord[];
  fiscalPeriods: FiscalPeriodRecord[];
  canManage: boolean;
  canReopen: boolean;
}

export function FiscalPeriodsManager({
  fiscalYears,
  fiscalPeriods,
  canManage,
  canReopen,
}: FiscalPeriodsManagerProps) {
  const [state, formAction, isCreating] = useActionState(
    createFiscalYearAction,
    INITIAL_STATE
  );
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [reopeningPeriodId, setReopeningPeriodId] = useState<string | null>(
    null
  );
  const [reopenReason, setReopenReason] = useState("");
  const [checklist, setChecklist] = useState<PeriodCloseChecklistResult | null>(
    null
  );
  const [isPending, startTransition] = useTransition();

  const handleInspectChecklist = (periodId: string) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await fetchPeriodCloseChecklistAction(periodId);
      if (res.status === "success" && res.data) {
        setChecklist(res.data);
      } else {
        setFeedback({ type: "error", text: res.message });
      }
    });
  };

  const runAction = (fn: () => Promise<AccountingActionState>) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await fn();
      if (res.message) {
        setFeedback({
          type: res.status === "success" ? "success" : "error",
          text: res.message,
        });
      }
      if (res.status === "success") {
        setReopeningPeriodId(null);
        setReopenReason("");
      }
    });
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      <div className="space-y-6 xl:col-span-8">
        {feedback ? (
          <div
            role="status"
            className={
              feedback.type === "success"
                ? "rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
                : "rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
            }
          >
            {feedback.text}
          </div>
        ) : null}

        {fiscalYears.length === 0 ? (
          <Card className="p-8 text-center text-sm text-slate-500">
            لا توجد سنوات مالية مسجلة بعد. أنشئ أول سنة مالية من النموذج الجانبي
            لتوليد الـ 12 فترة شهرية تلقائيًا.
          </Card>
        ) : (
          fiscalYears.map((fy) => {
            const periods = fiscalPeriods.filter(
              (p) => p.fiscal_year_id === fy.id
            );
            return (
              <Card key={fy.id} className="overflow-hidden">
                <CardHeader
                  title={`${fy.name_ar} (${fy.code})`}
                  subtitle={`من ${fy.start_date} إلى ${fy.end_date}`}
                  action={
                    <Badge
                      variant={
                        FISCAL_STATUS_LABELS[fy.status]?.variant ?? "emerald"
                      }
                    >
                      {FISCAL_STATUS_LABELS[fy.status]?.label ?? fy.status}
                    </Badge>
                  }
                />

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] border-collapse text-right text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="px-5 py-2.5">الفترة</th>
                        <th className="px-4 py-2.5">من</th>
                        <th className="px-4 py-2.5">إلى</th>
                        <th className="px-4 py-2.5">الحالة</th>
                        <th className="px-5 py-2.5">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {periods.map((period) => {
                        const st = FISCAL_STATUS_LABELS[period.status] ?? {
                          label: period.status,
                          variant: "emerald" as const,
                        };
                        return (
                          <tr key={period.id} className="hover:bg-slate-50/70">
                            <td className="px-5 py-3 text-xs font-semibold text-slate-900">
                              {period.name_ar}
                            </td>
                            <td className="px-4 py-3 text-xs tabular-nums text-slate-600">
                              {period.start_date}
                            </td>
                            <td className="px-4 py-3 text-xs tabular-nums text-slate-600">
                              {period.end_date}
                            </td>
                            <td className="px-4 py-3">
                              <Badge variant={st.variant}>{st.label}</Badge>
                            </td>
                            <td className="px-5 py-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                {period.status === "open" ? (
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      handleInspectChecklist(period.id)
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    <ClipboardCheck className="h-3.5 w-3.5" />
                                    <span>فحص الجاهزية</span>
                                  </button>
                                ) : null}

                                {period.status === "open" && canManage ? (
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      runAction(() =>
                                        closeFiscalPeriodAction(period.id)
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
                                  >
                                    <ShieldOff className="h-3.5 w-3.5" />
                                    <span>إغلاق</span>
                                  </button>
                                ) : null}

                                {period.status === "closed" && canReopen ? (
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      setReopeningPeriodId(period.id)
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-800 hover:bg-brand-100"
                                  >
                                    <LockOpen className="h-3.5 w-3.5" />
                                    <span>إعادة فتح</span>
                                  </button>
                                ) : null}

                                {period.status !== "locked" && canManage ? (
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      runAction(() =>
                                        lockFiscalPeriodAction(period.id)
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                                  >
                                    <Lock className="h-3.5 w-3.5" />
                                    <span>قفل نهائي</span>
                                  </button>
                                ) : null}
                              </div>

                              {reopeningPeriodId === period.id ? (
                                <div className="mt-2 flex items-center gap-2">
                                  <input
                                    type="text"
                                    value={reopenReason}
                                    onChange={(e) =>
                                      setReopenReason(e.target.value)
                                    }
                                    placeholder="سبب إعادة الفتح (إلزامي لسجل التدقيق)..."
                                    className="flex-1 rounded-md border border-slate-300 px-2.5 py-1 text-xs"
                                  />
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      runAction(() =>
                                        reopenFiscalPeriodAction(
                                          period.id,
                                          reopenReason
                                        )
                                      )
                                    }
                                    className="rounded-md bg-brand-700 px-3 py-1 text-xs font-semibold text-white"
                                  >
                                    تأكيد
                                  </button>
                                </div>
                              ) : null}

                              {checklist?.out_period_id === period.id ? (
                                <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                                  <div className="mb-2 flex items-center justify-between">
                                    <span className="font-bold text-slate-800">
                                      قائمة فحص الإقفال ({checklist.period_name_ar})
                                    </span>
                                    <Badge
                                      variant={
                                        checklist.is_ready_to_close
                                          ? "emerald"
                                          : "amber"
                                      }
                                    >
                                      {checklist.is_ready_to_close
                                        ? "جاهزة للإقفال"
                                        : "توجد بنود معلّقة"}
                                    </Badge>
                                  </div>
                                  <div className="grid grid-cols-2 gap-1.5 text-[11px] sm:grid-cols-3">
                                    <div>
                                      قيود مسودة:{" "}
                                      <strong>{checklist.draft_journals_count}</strong>
                                    </div>
                                    <div>
                                      مبيعات مسودة:{" "}
                                      <strong>{checklist.draft_sales_count}</strong>
                                    </div>
                                    <div>
                                      مشتريات مسودة:{" "}
                                      <strong>{checklist.draft_purchases_count}</strong>
                                    </div>
                                    <div>
                                      سندات مسودة:{" "}
                                      <strong>{checklist.draft_vouchers_count}</strong>
                                    </div>
                                    <div>
                                      سطور بنك غير مطابقة:{" "}
                                      <strong>{checklist.unreconciled_bank_lines_count}</strong>
                                    </div>
                                    <div>
                                      توازن الميزان:{" "}
                                      <strong>
                                        {checklist.is_balanced ? "متوازن" : "غير متوازن"}
                                      </strong>
                                    </div>
                                  </div>
                                </div>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            );
          })
        )}
      </div>

      <Card className="h-fit xl:col-span-4">
        <CardHeader
          title="إنشاء سنة مالية جديدة"
          subtitle="يولّد تلقائيًا الفترات الشهرية مع منع التداخل"
          action={<CalendarRange className="h-4 w-4 text-brand-600" />}
        />

        {canManage ? (
          <form action={formAction} className="space-y-4 p-5">
            {state.message ? (
              <div
                role="status"
                className={
                  state.status === "success"
                    ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
                    : "rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                }
              >
                {state.message}
              </div>
            ) : null}

            <div>
              <label
                htmlFor="fy-code"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                كود السنة المالية
              </label>
              <input
                id="fy-code"
                name="code"
                type="text"
                required
                dir="ltr"
                defaultValue="2026"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-sm text-slate-900 focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="fy-name"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                اسم السنة المالية
              </label>
              <input
                id="fy-name"
                name="name_ar"
                type="text"
                required
                defaultValue="السنة المالية 2026"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="fy-start"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  تاريخ البداية
                </label>
                <input
                  id="fy-start"
                  name="start_date"
                  type="date"
                  required
                  defaultValue="2026-01-01"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
                />
              </div>
              <div>
                <label
                  htmlFor="fy-end"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  تاريخ النهاية
                </label>
                <input
                  id="fy-end"
                  name="end_date"
                  type="date"
                  required
                  defaultValue="2026-12-31"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isCreating}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>{isCreating ? "جاري الإنشاء..." : "إنشاء السنة والفترات"}</span>
            </button>
          </form>
        ) : (
          <div className="p-5 text-xs text-slate-500">
            تتطلب إدارة السنوات المالية صلاحية{" "}
            <code className="font-mono">accounting.fiscal.manage</code>.
          </div>
        )}
      </Card>
    </div>
  );
}
