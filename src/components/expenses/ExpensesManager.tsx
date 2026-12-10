"use client";

import Link from "next/link";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Check, Plus, RotateCcw, Send } from "lucide-react";
import {
  approveExpenseVoucherAction,
  createExpenseCategoryAction,
  createExpenseVoucherAction,
  postExpenseVoucherAction,
  reverseExpenseVoucherAction,
  type OperationsActionState,
} from "@/app/actions/expenses";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  BranchRecord,
  CostCenterRecord,
  ExpenseCategoryRecord,
  ExpenseVoucherRecord,
  TreasuryAccountRecord,
} from "@/types";

const INITIAL_STATE: OperationsActionState = { status: "idle", message: null };

const EXPENSE_STATUS_META: Record<
  string,
  { label: string; variant: "slate" | "brand" | "emerald" | "amber" }
> = {
  draft: { label: "مسودة", variant: "slate" },
  approved: { label: "معتمد", variant: "brand" },
  posted: { label: "مرحّل", variant: "emerald" },
  reversed: { label: "معكوس", variant: "amber" },
};

interface ExpensesManagerProps {
  currencyCode: string;
  categories: ExpenseCategoryRecord[];
  vouchers: ExpenseVoucherRecord[];
  expenseAccounts: AccountRecord[];
  treasuryAccounts: TreasuryAccountRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
  canCreate: boolean;
  canApprove: boolean;
  canPost: boolean;
  canReverse: boolean;
}

export function ExpensesManager({
  currencyCode,
  categories,
  vouchers,
  expenseAccounts,
  treasuryAccounts,
  branches,
  costCenters,
  canCreate,
  canApprove,
  canPost,
  canReverse,
}: ExpensesManagerProps) {
  const { pushToast } = useUiPreferences();
  const [panel, setPanel] = useState<"voucher" | "category" | null>(null);
  const [isPending, startTransition] = useTransition();
  const [reverseTarget, setReverseTarget] = useState<ExpenseVoucherRecord | null>(
    null
  );
  const [reverseReason, setReverseReason] = useState("");
  const today = new Date().toISOString().slice(0, 10);

  const [vState, vAction, vPending] = useActionState(
    createExpenseVoucherAction,
    INITIAL_STATE
  );
  const [cState, cAction, cPending] = useActionState(
    createExpenseCategoryAction,
    INITIAL_STATE
  );

  useEffect(() => {
    if (vState.status !== "idle" && vState.message) {
      pushToast({
        title: vState.status === "success" ? "تم الحفظ" : "تعذّر الحفظ",
        description: vState.message,
        variant: vState.status === "success" ? "success" : "error",
      });
      if (vState.status === "success") setPanel(null);
    }
  }, [vState, pushToast]);

  useEffect(() => {
    if (cState.status !== "idle" && cState.message) {
      pushToast({
        title: cState.status === "success" ? "تم الحفظ" : "تعذّر الحفظ",
        description: cState.message,
        variant: cState.status === "success" ? "success" : "error",
      });
      if (cState.status === "success") setPanel(null);
    }
  }, [cState, pushToast]);

  const handleApprove = (id: string) => {
    startTransition(async () => {
      const res = await approveExpenseVoucherAction(id);
      pushToast({
        title: res.status === "success" ? "تم الاعتماد" : "خطأ",
        description: res.message ?? undefined,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handlePost = (id: string) => {
    startTransition(async () => {
      const res = await postExpenseVoucherAction(id);
      pushToast({
        title: res.status === "success" ? "تم الترحيل" : "تعذّر الترحيل",
        description: res.message ?? undefined,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleConfirmReverse = () => {
    if (!reverseTarget) return;
    startTransition(async () => {
      const res = await reverseExpenseVoucherAction(
        reverseTarget.id,
        today,
        reverseReason || "تصحيح مصروف"
      );
      setReverseTarget(null);
      setReverseReason("");
      pushToast({
        title: res.status === "success" ? "تم العكس" : "تعذّر العكس",
        description: res.message ?? undefined,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const columns: DataTableColumn<ExpenseVoucherRecord>[] = [
    {
      id: "number",
      header: "السند / التاريخ",
      accessor: (r) => `${r.voucher_number ?? "مسودة"} ${r.voucher_date}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
            {r.voucher_number ?? "مسودة (DRAFT)"}
          </p>
          <p className="font-mono text-[10px] text-slate-500">{r.voucher_date}</p>
        </div>
      ),
    },
    {
      id: "desc",
      header: "البيان / الفئة",
      accessor: (r) => `${r.description} ${r.category_name_ar ?? ""}`,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">
            {r.description}
          </p>
          <p className="text-[11px] text-slate-500">
            {r.category_name_ar ?? "مصروف عام"}
            {r.cost_center_name_ar ? ` • ${r.cost_center_name_ar}` : ""}
            {r.is_recurring ? ` • متكرر (${r.recurrence_interval})` : ""}
          </p>
        </div>
      ),
    },
    {
      id: "branch",
      header: "الفرع / الخزينة",
      accessor: (r) => `${r.branch_name ?? ""} ${r.treasury_name_ar ?? ""}`,
      render: (r) => (
        <span className="text-xs text-slate-600 dark:text-slate-300">
          {r.branch_name ?? "مركزي"} • {r.treasury_name_ar ?? "—"}
        </span>
      ),
    },
    {
      id: "amount",
      header: "المبلغ",
      accessor: (r) => r.amount,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-bold tabular-nums">
          {formatMoney(r.amount, currencyCode)}
        </span>
      ),
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => EXPENSE_STATUS_META[r.status]?.label ?? r.status,
      render: (r) => {
        const meta = EXPENSE_STATUS_META[r.status] ?? {
          label: r.status,
          variant: "slate" as const,
        };
        return <Badge variant={meta.variant}>{meta.label}</Badge>;
      },
    },
    {
      id: "actions",
      header: "الإجراءات",
      accessor: (r) => r.id,
      render: (r) => (
        <div className="flex items-center gap-1.5">
          {r.status === "draft" && canApprove ? (
            <button
              type="button"
              disabled={isPending}
              onClick={() => handleApprove(r.id)}
              className="inline-flex items-center gap-1 rounded bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <Check className="h-3 w-3" />
              <span>اعتماد</span>
            </button>
          ) : null}
          {(r.status === "draft" || r.status === "approved") && canPost ? (
            <button
              type="button"
              disabled={isPending}
              onClick={() => handlePost(r.id)}
              className="inline-flex items-center gap-1 rounded bg-brand-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-brand-800"
            >
              <Send className="h-3 w-3" />
              <span>ترحيل</span>
            </button>
          ) : null}
          {r.status === "posted" && canReverse ? (
            <button
              type="button"
              disabled={isPending}
              onClick={() => setReverseTarget(r)}
              className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
            >
              <RotateCcw className="h-3 w-3" />
              <span>عكس</span>
            </button>
          ) : null}
          {r.journal_entry_id ? (
            <Link
              href={`/accounting/journals/${r.journal_entry_id}`}
              className="text-[11px] font-semibold text-brand-700 hover:underline dark:text-brand-300"
            >
              القيد
            </Link>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {canCreate ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPanel(panel === "voucher" ? null : "voucher")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" />
            <span>سند مصروف جديد</span>
          </button>
          <button
            type="button"
            onClick={() => setPanel(panel === "category" ? null : "category")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Plus className="h-4 w-4" />
            <span>فئة مصروفات جديدة ({categories.length})</span>
          </button>
        </div>
      ) : null}

      {panel === "category" ? (
        <Card>
          <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
            إضافة فئة مصروفات
          </h3>
          <form action={cAction} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <input
              name="code"
              required
              placeholder="الكود (RENT / UTIL)"
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="name_ar"
              required
              placeholder="الاسم بالعربية"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="name_en"
              required
              placeholder="Name (English)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <button
              type="submit"
              disabled={cPending}
              className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
            >
              {cPending ? "جاري الحفظ..." : "حفظ الفئة"}
            </button>
          </form>
        </Card>
      ) : null}

      {panel === "voucher" ? (
        <Card>
          <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-slate-100">
            إنشاء سند مصروف (مع التوجيه للفرع ومركز التكلفة)
          </h3>
          <form action={vAction} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              name="voucher_date"
              type="date"
              defaultValue={today}
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <select
              name="category_id"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">فئة المصروف (اختياري)</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name_ar}
                </option>
              ))}
            </select>
            <input
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              required
              placeholder={`المبلغ (${currencyCode}) *`}
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />

            <select
              name="expense_gl_account_id"
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">حساب المصروف في شجرة الحسابات *</option>
              {expenseAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.account_code} — {a.account_name_ar}
                </option>
              ))}
            </select>
            <select
              name="treasury_account_id"
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">الخزينة / البنك الدافع *</option>
              {treasuryAccounts
                .filter((t) => t.is_active)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} — {t.name_ar}
                  </option>
                ))}
            </select>
            <select
              name="branch_id"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">بدون فرع / مركزي</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name_ar || b.name}
                </option>
              ))}
            </select>

            <select
              name="cost_center_id"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">مركز التكلفة (اختياري)</option>
              {costCenters
                .filter((cc) => cc.is_active)
                .map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {cc.name_ar}
                  </option>
                ))}
            </select>
            <input
              name="payee_name"
              placeholder="المستفيد (اختياري)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="description"
              required
              placeholder="البيان التفصيلي للمصروف *"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />

            <div className="flex items-center gap-3 sm:col-span-2">
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input type="checkbox" name="is_recurring" />
                <span>مصروف دوري متكرر</span>
              </label>
              <select
                name="recurrence_interval"
                defaultValue="monthly"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="monthly">شهريًا</option>
                <option value="quarterly">ربع سنوي</option>
                <option value="yearly">سنويًا</option>
              </select>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={vPending}
                className="rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
              >
                {vPending ? "جاري الحفظ..." : "حفظ مسودة المصروف"}
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card>
        <DataTable
          rows={vouchers}
          columns={columns}
          getRowId={(r) => r.id}
          exportFilename="mk-erp-expense-vouchers"
          emptyMessage="لا توجد سندات مصروفات مسجلة بعد."
        />
      </Card>

      {reverseTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              عكس سند المصروف {reverseTarget.voucher_number}
            </h3>
            <input
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="سبب العكس (إلزامي 3 أحرف على الأقل)..."
              className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <ConfirmDialog
              open={true}
              title="تأكيد عكس سند المصروف"
              description="سيتم عكس سند المصروف وإنشاء قيد محاسبي عكسي تلقائيًا."
              confirmLabel="عكس نهائي"
              isLoading={isPending}
              onConfirm={handleConfirmReverse}
              onCancel={() => setReverseTarget(null)}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
